import { captionMatch } from "./retrieve";
import { classroomLesson } from "./classroom";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  BookOpen,
  Check,
  ChevronRight,
  Headphones,
  Play,
  Search,
  Sparkles,
  Star,
  X,
} from "lucide-react";
import { api, review, wrong, type Item, type StudioProgress } from "./core";
import { readTime, replayLink, stamp } from "./replay";
import { useStudy } from "./main";
import "./studio.css";
import { StudioSlides } from "./StudioSlides";
import { StudioTranscript } from "./StudioTranscript";
import type { SlideBrowse } from "./slideTimeline";

export const STUDIO = 81;
export type StudioTarget = {
  tab?: string;
  track?: number;
  time?: number;
  query?: string;
  key?: string;
  back?: string;
  tag?: string;
  resume?: { browse: SlideBrowse; filter: number; playing: boolean };
};
type Row = [number, number, string, string[]];
export type Lesson = {
  docId?: string;
  pageKeys?: string[];
  n: number;
  num: number;
  sn: string;
  name: string;
  variant: string;
  date: string;
  total: number;
  count: number;
  rows: Row[];
  sections: [number, number, string, string[], number | null, string][];
  notes: string[];
  slides: [number, string, number | null, string][];
  gaps: unknown[];
};
type Topic = {
  label: string;
  q: string;
  idea: string;
  evidence: [number, number, string, string][];
  hits: [number, number][];
};
type Concept = {
  label: string;
  desc: string;
  en: string;
  links: [string, string, string][];
  times: [number, number][];
  pages: [number, number][];
  code: string[];
};
type Exercise = {
  name: string;
  prompt: string;
  track: number;
  start: number;
  question: string;
  related: string;
  rounds: [number, number, number, number, number, number, number, string][];
};
type Data = {
  automatic?: boolean;
  title: string;
  notice: string;
  lessons: Lesson[];
  topics: Topic[];
  exercise?: Exercise;
  graph: Record<string, Concept>;
};
type Play = (id: number, t: number) => void;
const clock = (t: number) => stamp(Math.max(0, t)).slice(0, 8);
const pad = (n: number) => String(n).padStart(2, "0");
const asset = (id: string, key: string) =>
  "/api/studio/asset?space=" + id + "&key=" + encodeURIComponent(key);
function useProgress() {
  const { state, update } = useStudy();
  function edit(fn: (p: StudioProgress) => StudioProgress) {
    update((s) => ({ ...s, studio: fn(s.studio || {}) }));
  }
  return [state.studio || {}, edit] as const;
}
function source(x: Item) {
  return {
    track: x.track || x.d.track,
    time: x.m.listenAt ?? x.atMs ?? readTime(x.stamp || "0"),
  };
}
export function ListenHere({ x }: { x: Item }) {
  const a = useStudy();
  const back = a.view === 6 ? x.key : undefined;
  const hit =
    x.track || x.d.track
      ? x
      : a.all.find((t) => t.sourceKey === x.key && t.d.track);
  const target = hit ? source(hit) : null;
  const moment = x.moments?.[0];
  const point = moment || target;
  if (a.hasClassroom && point?.track)
    return (
      <button
        className="btn soft"
        title={
          moment?.kind === "slide" ? "按课堂画面自动匹配" : "按课堂段落定位"
        }
        onClick={() =>
          a.studio({ track: point.track, time: point.time, tab: "原声", back })
        }
      >
        <Headphones size={15} />
        回听 {clock(point.time)}
      </button>
    );
  const lecture =
    x.d.lecture && a.docs.find((d) => d.lecture === x.d.lecture && d.track);
  if (a.space?.studio && lecture)
    return (
      <button
        className="btn soft"
        title="本页没有匹配时间，可在本讲查找"
        onClick={() =>
          a.studio({ track: lecture.track, tab: "逐讲笔记", back })
        }
      >
        <Headphones size={15} />第 {x.d.lecture} 讲
      </button>
    );
  const from =
    a.state.trail?.[0] === x.key &&
    x.stamp &&
    a.all.find((r) => r.key === a.state.trail?.[1] && !r.stamp);
  if (from)
    return (
      <button className="btn soft" onClick={() => a.jump(from)}>
        返回第 {from.i + 1} 页
      </button>
    );
  const linked = a.all.find(
    (r) =>
      r.stamp &&
      (r.sourceKey === x.key ||
        a.state.links.some(
          (pair) =>
            pair.includes(x.key) && pair.includes(r.key) && x.key !== r.key,
        )),
  );
  if (linked)
    return (
      <button className="btn soft" onClick={() => a.jump(linked)}>
        <Headphones size={15} />
        {linked.d.recording ? "回听" : "相关字幕"} {linked.stamp?.slice(0, 8)}
      </button>
    );
  const candidate = captionMatch(a.all, x);
  if (candidate)
    return (
      <button
        className="btn soft"
        title={candidate.text.slice(0, 150)}
        onClick={() => a.jump(candidate)}
      >
        <Headphones size={15} />
        相似字幕 {candidate.stamp?.slice(0, 8)}
      </button>
    );
  return null;
}
export function Studio() {
  const a = useStudy();
  const [data, set] = useState<Data | null>(),
    [error, fail] = useState("");
  useEffect(() => {
    let live = true;
    async function collect(): Promise<Data | null> {
      const prepared: Data | null = a.space?.studio
        ? await api("studio?space=" + a.id)
        : null;
      const extra = a.docs.filter(
        (d) =>
          d.ext === "lesson" &&
          d.track &&
          d.recording &&
          d.base &&
          !prepared?.lessons.some((l) => l.n === d.track),
      );
      if (!extra.length) return prepared;
      const results = await Promise.allSettled(
        extra.map(async (d, i) => {
          const { details } = await api(
            "lesson?space=" + a.id + "&base=" + encodeURIComponent(d.base!),
          );
          return classroomLesson(
            d,
            details,
            a.docs,
            (prepared?.lessons.length || 0) + i + 1,
          );
        }),
      );
      const lessons = results.flatMap((r) =>
        r.status === "fulfilled" ? [r.value] : [],
      );
      const missing = extra.filter((_, i) => results[i].status === "rejected");
      if (live)
        fail(
          missing.length
            ? "以下回放暂时无法加载字幕：" +
                missing.map((d) => d.name).join("、")
            : "",
        );
      if (prepared)
        return { ...prepared, lessons: [...prepared.lessons, ...lessons] };
      if (!lessons.length) return null;
      return {
        automatic: true,
        title: a.space?.name || "",
        notice: "",
        lessons,
        topics: [],
        graph: {},
      };
    }
    collect()
      .then((d) => {
        if (live) set(d);
      })
      .catch((e) => {
        if (live) fail(e.message);
      });
    return () => {
      live = false;
    };
  }, [a.id, a.docs, a.space?.studio]);
  if (error && !data) return <p className="alert">{error}</p>;
  if (data === undefined) return <p>正在整理你的课堂资料…</p>;
  if (!data)
    return (
      <button className="btn" onClick={() => a.go(5)}>
        导入课堂回放
      </button>
    );
  return (
    <>
      {error && <p className="alert">{error}</p>}
      <Desk data={data} />
    </>
  );
}

function CaseStudy({
  ex,
  play,
  zoom,
}: {
  ex: Exercise;
  play: Play;
  zoom: (k: string) => void;
}) {
  const [p, edit] = useProgress(),
    solved = p.solved || [];
  const [step, stepTo] = useState(() =>
    Math.max(
      0,
      ex.rounds.findIndex((_, i) => !solved.includes(i)),
    ),
  );
  const [answers, set] = useState(["", "", ""]),
    [result, grade] = useState<boolean | null>(null);
  const r = ex.rounds[step];
  function choose(n: number) {
    stepTo(n);
    set(["", "", ""]);
    grade(null);
  }
  return (
    <article className="work-case">
      <div className="row between wrap">
        <span className="studio-overline">
          综合练习　/　已通过 {solved.length} 步
        </span>
        <button
          className="listen-chip"
          onClick={() => play(ex.track, ex.start)}
        >
          <Play size={12} />
          老师的提醒 {clock(ex.start)}
        </button>
      </div>
      <h2>{ex.name}</h2>
      <p>{ex.prompt}</p>
      <div className="row wrap">
        <button className="link-soft" onClick={() => zoom(ex.question)}>
          看原题
        </button>
        <button className="link-soft" onClick={() => zoom(ex.related)}>
          读文件调用图
        </button>
      </div>
      <div className="case-steps">
        {ex.rounds.map((_, i) => (
          <button
            key={i}
            className={step === i ? "selected" : ""}
            onClick={() => choose(i)}
          >
            {solved.includes(i) && <Check size={13} />}
            {i < 3 ? "读" : "写"} {i + 1}
          </button>
        ))}
      </div>
      <b>
        第 {step + 1} 步　从 {r[0]} 开始，还需{step < 3 ? "读取" : "写入"}{" "}
        {r[1]} 字节
      </b>
      <form
        className="case-fields"
        onSubmit={(e) => {
          e.preventDefault();
          const ok = answers.every((v, i) => !!v && Number(v) === r[i + 2]);
          grade(ok);
          if (ok)
            edit((s) => ({
              ...s,
              solved: [...new Set([...(s.solved || []), step])],
            }));
        }}
      >
        {["逻辑块号", "块内偏移", "本轮字节"].map((v, i) => (
          <label key={v}>
            {v}
            <input
              type="number"
              min={0}
              required
              value={answers[i]}
              onChange={(e) => {
                set(answers.map((a, j) => (j === i ? e.target.value : a)));
                grade(null);
              }}
            />
          </label>
        ))}
        <button className="btn primary">核对答案</button>
      </form>
      {result !== null && (
        <div className="case-result">
          <b>
            {result ? "答对了" : "再检查一下"}　{r.slice(2, 5).join(" / ")}
          </b>
          <p>{r[7]}</p>
          <div className="row wrap">
            <button
              className="link-soft"
              onClick={() => zoom(pad(ex.track) + "-" + r[5] + ".jpg")}
            >
              对照第 {r[5]} 页
            </button>
            <button
              className="listen-chip"
              onClick={() => play(ex.track, r[6] * 1000)}
            >
              ▶ {clock(r[6] * 1000)}
            </button>
            <button
              className="btn soft"
              onClick={() => choose((step + 1) % ex.rounds.length)}
            >
              {step === ex.rounds.length - 1 ? "回到第一步" : "下一步"}
            </button>
          </div>
        </div>
      )}
    </article>
  );
}

function Desk({ data }: { data: Data }) {
  const a = useStudy(),
    target = a.studioTarget;
  const [p, edit] = useProgress();
  const by = useMemo(() => new Map(data.lessons.map((l) => [l.n, l])), [data]);
  const cards = a.all.filter((x) => x.d.ext === "quiz");
  const weak = cards.filter(wrong);
  const defaultTab = data.automatic ? "原声" : "我的复习";
  const [tab, show] = useState(target.tab || defaultTab),
    [q, search] = useState(target.query || ""),
    [filter, choose] = useState(0),
    [tag, category] = useState(""),
    [limit, more] = useState(40),
    [node, selectNode] = useState(""),
    [image, zoom] = useState(""),
    [onlyWrong, toggleWrong] = useState(false);
  const recent =
    data.automatic &&
    a.recent.find(
      (d) =>
        d.track && by.has(d.track) && a.state.progress[d.id]?.cueMs != null,
    );
  const resume =
    recent && a.state.progress[recent.id].at > (p.last?.at || 0)
      ? { track: recent.track!, time: a.state.progress[recent.id].cueMs! }
      : p.last && by.has(p.last.track)
        ? p.last
        : undefined;
  const [track, change] = useState(
    target.track || resume?.track || data.exercise?.track || data.lessons[0].n,
  );
  const lesson = by.get(track) || data.lessons[0];
  const captions = useMemo(
    () => lesson.rows.map(([time, , text]) => ({ time, text })),
    [lesson],
  );
  const [browse, setBrowse] = useState<SlideBrowse>({ source: "frames" });
  const [split, setSplit] = useState(() => {
    const saved = Number(localStorage.getItem("studio-slide-width"));
    return saved >= 45 && saved <= 80 ? saved : 68;
  });
  const layout = useRef<HTMLDivElement>(null);
  const listening = tab === "原声";
  function resize(value: number) {
    const v = Math.round(Math.min(80, Math.max(45, value)));
    setSplit(v);
    localStorage.setItem("studio-slide-width", String(v));
  }
  const [time, seek] = useState(
    target.time ?? resume?.time ?? data.exercise?.start ?? 0,
  );
  const audio = useRef<HTMLAudioElement>(null),
    player = useRef<HTMLDivElement>(null);
  const [playing, playingNow] = useState(false),
    [message, tell] = useState("");
  const [answerKey, reveal] = useState(""),
    [single, focus] = useState(target.key || "");
  const lastSave = useRef(0),
    loaded = useRef(0),
    lastPoint = useRef({ track, time }),
    touched = useRef(false);
  const draftKey = "studio-draft-" + a.id;
  const [initialDraft] = useState(() => {
    try {
      return JSON.parse(sessionStorage.getItem(draftKey) || "null");
    } catch {
      return null;
    }
  });
  const [draft, note] = useState<string>(initialDraft?.text || ""),
    [anchor, attach] = useState<{ key: string; t: number } | null>(
      initialDraft?.anchor || null,
    );
  useEffect(() => {
    if (draft)
      sessionStorage.setItem(draftKey, JSON.stringify({ text: draft, anchor }));
    else sessionStorage.removeItem(draftKey);
  }, [draft, anchor, draftKey]);
  const [lg, setLarge] = useState(false);
  const nextSection = lesson.sections.findIndex(([t]) => t > time);
  const section = Math.max(
    0,
    (nextSection < 0 ? lesson.sections.length : nextSection) - 1,
  );
  const current = a.all.find((x) => x.d.track === lesson.n && x.i === section);

  const linkedPage = current?.sourceKey
    ? a.all.find((x) => x.key === current.sourceKey)
    : undefined;
  const nextLine = lesson.rows.findIndex(([t]) => t > time);
  const idx = Math.max(0, (nextLine < 0 ? lesson.rows.length : nextLine) - 1);
  const line = lesson.rows[idx];
  const speaking =
    !lesson.docId || (line && time >= line[0] && time < line[1] + 1000);
  const room = current && replayLink(current.d.room, time);
  const cardAt = (n: number, t: number) =>
    cards.find((c) => c.track === n && c.atMs === t);
  const cardHits = (n: number, t: number) =>
    a.all.find(
      (x) =>
        x.d.track === n &&
        readTime(x.stamp || "0") <= t &&
        t < readTime(x.endStamp || "0"),
    );
  useLayoutEffect(() => {
    a.studioPoint.current = listening
      ? {
          ...target,
          tab,
          track: lesson.n,
          time,
          query: q,
          tag,
          resume: { browse, filter, playing },
        }
      : undefined;
    return () => {
      a.studioPoint.current = undefined;
    };
  });
  const noteTimes =
    (current?.m.note || "").match(/\[\d{2}:\d{2}:\d{2}\]/g) || [];
  const resumeKey = "studio-resume-" + a.id;
  function cachePoint() {
    if (touched.current)
      localStorage.setItem(
        resumeKey,
        JSON.stringify({ ...lastPoint.current, at: Date.now() }),
      );
  }
  function savePoint(n: number, t: number) {
    if (!Number.isFinite(t) || !by.has(n)) return;
    const pt = { track: n, time: Math.round(t), at: Date.now() };
    lastSave.current = pt.at;
    const place = cardHits(n, t);
    a.update((s) => {
      const progress = { ...s.progress };
      if (place)
        progress[place.d.id] = {
          p: place.i,
          cueMs: pt.time,
          at: pt.at,
          seen: [
            ...new Set([...(s.progress[place.d.id]?.seen || []), place.i]),
          ],
        };
      return { ...s, progress, studio: { ...s.studio, last: pt } };
    });
  }
  function load(n: number, t: number, start: boolean) {
    const el = audio.current,
      l = by.get(n);
    if (!el || !l) return;
    const point = Math.max(0, Math.min(l.total - 10, t));
    if (loaded.current !== n) {
      setBrowse({ source: "frames" });
      el.src = l.docId
        ? "/api/recording?space=" + a.id + "&id=" + l.docId
        : asset(a.id, l.sn + ".m4a");
      loaded.current = n;
    }
    el.playbackRate = p.speed || 1;
    el.currentTime = point / 1000;
    lastPoint.current = { track: n, time: point };
    change(n);
    seek(point);
    tell("");
    if (start) {
      touched.current = true;
      savePoint(n, point);
      void el.play().catch((e) => {
        if (e.name !== "AbortError") tell("请点击播放器继续播放");
      });
      if (window.innerWidth < 1000 && !listening)
        player.current?.scrollIntoView({ block: "start" });
    }
  }
  const play: Play = (n, t) => load(n, t, true);
  function scrub(ms: number) {
    const el = audio.current;
    if (!el) return;
    const t = Math.max(0, Math.min(ms, lesson.total));
    touched.current = true;
    el.currentTime = t / 1000;
    seek(t);
    lastPoint.current = { track: lesson.n, time: t };
  }
  useEffect(() => {
    const el = audio.current!;
    let local;
    try {
      local = JSON.parse(localStorage.getItem(resumeKey) || "null");
    } catch {}
    if (
      !target.track &&
      local?.at >
        Math.max(
          p.last?.at || 0,
          recent ? a.state.progress[recent.id].at : 0,
        ) &&
      by.has(local.track)
    )
      load(local.track, local.time, false);
    else load(lesson.n, time, false);
    window.addEventListener("pagehide", cachePoint);
    return () => {
      window.removeEventListener("pagehide", cachePoint);
      cachePoint();
      el.pause();
      if (touched.current && Date.now() - lastSave.current > 800)
        savePoint(lastPoint.current.track, lastPoint.current.time);
    };
  }, []);
  useEffect(() => {
    show(target.tab || defaultTab);
    toggleWrong(false);
    reveal("");

    search(target.query || "");
    focus(target.key || "");
    choose(0);
    category(target.tag || "");
    more(40);
    if (target.track) {
      load(
        target.track,
        target.time || 0,
        target.resume?.playing ?? (!target.key && target.time !== undefined),
      );
      choose(target.resume?.filter ?? target.track);
      setBrowse(target.resume?.browse ?? { source: "frames" });
    } else if (
      (target.tab || defaultTab) === "原声" &&
      !target.query &&
      !target.tag
    )
      choose(loaded.current || lesson.n);
  }, [target]);
  useEffect(() => {
    if (current) a.select(current.key);
  }, [current?.key]);
  useEffect(() => {
    if (image) {
      const close = (e: KeyboardEvent) => {
        if (e.key === "Escape") zoom("");
      };
      window.addEventListener("keydown", close);
      return () => window.removeEventListener("keydown", close);
    }
  }, [image]);
  const match = (s: string) => s.toLowerCase().includes(q.trim().toLowerCase());
  const list = data.lessons.filter((l) => !filter || l.n === filter);
  const synced = listening && filter === lesson.n && !tag && !q.trim();
  const lines = useMemo(() => {
    if (!listening || synced) return [];
    const out = list.flatMap((l) =>
      l.rows
        .filter(
          (r) =>
            (!tag || r[3].includes(tag)) &&
            match(r[2]) &&
            !(tag === "待核" && p.checked?.includes(l.n + "-" + r[0])),
        )
        .map((r) => ({ l, r })),
    );
    return out;
  }, [listening, synced, q, filter, tag, p.checked, data]);
  function navigate(v: string) {
    if (tab !== v) window.scrollTo(0, 0);
    show(v);
    search("");
    choose(v === "原声" ? lesson.n : 0);
    category("");
    more(40);
    focus("");
    toggleWrong(false);

    selectNode("");
    reveal("");
  }
  function sectionLink(n: number, t: number, label?: string) {
    return (
      <button
        className="listen-chip"
        key={n + "-" + t}
        onClick={() => play(n, t)}
      >
        <Play size={11} fill="currentColor" />
        {label || by.get(n)?.sn + " 讲 · " + clock(t)}
      </button>
    );
  }
  function chip(k: string) {
    return (
      data.graph[k] && (
        <button
          className="studio-chip"
          key={k}
          onClick={() => {
            navigate("概念关联");
            selectNode(k);
            window.scrollTo(0, 0);
          }}
        >
          {data.graph[k].label}
        </button>
      )
    );
  }
  function ask(x: Item) {
    audio.current?.pause();
    a.select(x.key);
    const prompt =
      x.d.ext === "quiz"
        ? x.question
        : "请解释「" + x.title + "」并用一个反例帮我辨析。";
    const t = x.atMs ?? time;
    const l = by.get(x.track || track) || lesson;
    const line = l.rows.find((r) => r[0] <= t && t < r[1]);
    a.ask(
      "第 " +
        l.sn +
        " 讲 " +
        clock(t) +
        "，" +
        prompt +
        (line?.[2] ? "\n课堂自动字幕（仅供参考）\n" + line[2] : ""),
    );
  }
  function grade(x: Item, pass: boolean) {
    a.update((s) => ({
      ...s,
      marks: { ...s.marks, [x.key]: review(s.marks[x.key] || {}, pass) },
      events: [
        ...s.events,
        { type: "review", at: Date.now(), fresh: !x.m.due && !x.m.wrong },
      ],
    }));
    reveal("");
  }
  function quiz(x: Item) {
    const open = answerKey === x.key;
    return (
      <article key={x.key} className="studio-card">
        <div className="row between wrap">
          {sectionLink(x.track!, x.atMs!)}
          <small>
            {wrong(x)
              ? "待纠正 · 已错 " + x.m.wrong + " 次"
              : x.m.level
                ? "已掌握 · 等级 " + x.m.level
                : "待自测"}
          </small>
        </div>
        <h3>{x.title}</h3>
        {open ? (
          <>
            <p>{x.answer}</p>
            <div className="row wrap">
              <button className="btn" onClick={() => grade(x, false)}>
                没记住 · 加入错题
              </button>
              <button className="btn primary" onClick={() => grade(x, true)}>
                记住了
              </button>
            </div>
          </>
        ) : (
          <button className="btn soft" onClick={() => reveal(x.key)}>
            查看答案
          </button>
        )}
        <button className="studio-ask" onClick={() => ask(x)}>
          <Sparkles size={14} />
          问助手
        </button>
      </article>
    );
  }
  const cardList = cards.filter(
    (x) =>
      (!filter || filter === x.track) &&
      (!onlyWrong || wrong(x)) &&
      (!single || single === x.key) &&
      match(x.title + " " + x.answer),
  );
  const keys = Object.keys(data.graph)
    .filter((k) => {
      const g = data.graph[k];
      return (
        match(g.label + " " + g.en + " " + g.desc) &&
        (!filter ||
          g.times.some(([n]) => n === filter) ||
          g.pages.some(([n]) => n === by.get(filter)?.num))
      );
    })
    .sort((a, b) => data.graph[b].times.length - data.graph[a].times.length);
  const concept = data.graph[node || keys[0]];
  const pins = p.pins || [],
    star = pins.find(
      (pt) => pt.track === lesson.n && Math.abs(pt.time - time) < 4000,
    );
  function pin() {
    const pt = { track: lesson.n, time: Math.round(time), at: Date.now() };
    edit((s) => ({
      ...s,
      pins: star
        ? (s.pins || []).filter((x) => x.at !== star.at)
        : [pt, ...(s.pins || [])],
    }));
  }
  const back = target.back && a.all.find((x) => x.key === target.back);
  const mainTabs = data.automatic
    ? ["原声", "逐讲笔记", "我的复习"]
    : ["我的复习", "跨讲重点", "逐讲笔记", "自测", "原声", "概念关联"];
  const pageLink = (n: number, i: number) => {
    const pdf = a.docs.find(
      (d) => d.ext === "pdf" && d.lecture === n && d.pages[i - 1],
    );
    return (
      <button
        key={n + "-" + i}
        className="studio-chip"
        onClick={() =>
          pdf
            ? a.open(pdf, i - 1)
            : zoom(asset(a.id, pad(n) + "-" + pad(i) + ".jpg"))
        }
      >
        第 {n} 讲 · P{i}
      </button>
    );
  };
  return (
    <div className="studio">
      <div className="row between wrap studio-head">
        <div>
          {back && (
            <button className="link-soft" onClick={() => a.jump(back)}>
              ‹ 返回 {back.d.name} · 第 {back.i + 1} 页
            </button>
          )}
          <h1>课堂复习库</h1>
        </div>
        <div className="studio-query">
          <Search size={16} />
          <input
            type="search"
            aria-label="搜索课堂"
            placeholder="搜索课堂原话、章节…"
            value={q}
            onChange={(e) => {
              if (["我的复习", "覆盖核验"].includes(tab)) navigate("原声");
              search(e.target.value);
              more(40);
              selectNode("");
              focus("");
            }}
          />
        </div>
      </div>
      <div className="studio-tabs" aria-label="课堂工具">
        {mainTabs.map((v) => (
          <button
            className={tab === v ? "on" : ""}
            key={v}
            onClick={() => navigate(v)}
          >
            {v}
          </button>
        ))}
        {!data.automatic && (
          <button
            className={tab === "覆盖核验" ? "on" : ""}
            onClick={() => navigate("覆盖核验")}
          >
            覆盖核验
          </button>
        )}
      </div>
      <div
        className={"studio-layout" + (listening ? " isListening" : "")}
        ref={layout}
        style={{ "--slide-width": split + "%" } as React.CSSProperties}
      >
        <div className="studio-list">
          {!["我的复习", "跨讲重点", "覆盖核验"].includes(tab) && (
            <div className="studio-filters">
              <select
                aria-label={listening ? "字幕搜索范围" : "选择录音"}
                value={filter}
                onChange={(e) => {
                  const n = +e.target.value;
                  choose(n);
                  if (listening && n && n !== lesson.n && !tag && !q.trim())
                    load(n, 0, playing);
                  focus("");
                  selectNode("");
                  more(40);
                }}
              >
                <option value={0}>全部录音</option>
                {data.lessons.map((l) => (
                  <option key={l.n} value={l.n}>
                    {listening && l.n === lesson.n
                      ? "本讲字幕"
                      : l.sn + " · " + l.name}
                  </option>
                ))}
              </select>
              {tab === "原声" && (
                <>
                  {!data.automatic && (
                    <select
                      aria-label="筛选片段"
                      value={tag}
                      onChange={(e) => {
                        category(e.target.value);
                        more(40);
                      }}
                    >
                      {[
                        "",
                        "强调",
                        "考核",
                        "辨析",
                        "举例",
                        "追问",
                        "口述候选",
                        "待核",
                      ].map((k) => (
                        <option value={k} key={k}>
                          {k || "所有片段"}
                        </option>
                      ))}
                    </select>
                  )}
                  {!synced && (
                    <button
                      className="link-soft"
                      onClick={() => {
                        choose(lesson.n);
                        search("");
                        category("");
                      }}
                    >
                      跟随本讲
                    </button>
                  )}
                </>
              )}
              {tab === "自测" && (
                <>
                  <button
                    className="btn soft"
                    onClick={() => {
                      toggleWrong(!onlyWrong);
                      focus("");
                    }}
                  >
                    {onlyWrong ? "显示全部" : "只看错题"}
                  </button>
                  {single && (
                    <button onClick={() => navigate("自测")}>取消定位</button>
                  )}
                  <small>{cardList.length} 道</small>
                </>
              )}
            </div>
          )}
          {tab === "我的复习" && (
            <>
              {!data.automatic && (
                <div className="row between wrap studioSummary">
                  <button
                    className="link-soft"
                    onClick={() => navigate("自测")}
                  >
                    已掌握 {cards.filter((x) => x.m.level).length} /{" "}
                    {cards.length} 道
                  </button>
                  {weak.length > 0 && (
                    <button
                      className="link-soft"
                      onClick={() => a.jump(weak[0])}
                    >
                      回顾错题 · {weak.length}
                    </button>
                  )}
                  <label>
                    每日新卡{" "}
                    <select
                      value={p.goal ?? 12}
                      onChange={(e) => {
                        const goal = +e.target.value;
                        edit((s) => ({ ...s, goal }));
                      }}
                    >
                      {[5, 8, 12, 20, 30].map((n) => (
                        <option key={n}>{n}</option>
                      ))}
                    </select>
                  </label>
                </div>
              )}
              {data.automatic && !pins.length && (
                <p>在播放器中点星标，即可收藏当前讲解。</p>
              )}
              {pins.length > 0 && (
                <article className="studio-card">
                  <h2>收藏的原声</h2>
                  {pins.map((pt) => (
                    <div className="studio-line" key={pt.at}>
                      {sectionLink(pt.track, pt.time)}
                      <span>{by.get(pt.track)?.name}</span>
                      <button
                        aria-label="取消收藏"
                        onClick={() =>
                          edit((s) => ({
                            ...s,
                            pins: s.pins?.filter((x) => x.at !== pt.at),
                          }))
                        }
                      >
                        <X size={15} />
                      </button>
                    </div>
                  ))}
                </article>
              )}
              {data.exercise && (
                <CaseStudy
                  ex={data.exercise}
                  play={play}
                  zoom={(k) => zoom(asset(a.id, k))}
                />
              )}
              {!data.automatic && (
                <article className="studio-card">
                  <div className="row between">
                    <h2>老师反复讲到的内容</h2>
                    <button
                      className="link-soft"
                      onClick={() => navigate("跨讲重点")}
                    >
                      全部 {data.topics.length} 个专题
                    </button>
                  </div>
                  {data.topics.slice(0, 4).map((t) => (
                    <button
                      key={t.label}
                      className="studio-line"
                      onClick={() => {
                        navigate("跨讲重点");
                        search(t.label);
                      }}
                    >
                      {t.label}
                      <ChevronRight size={14} />
                    </button>
                  ))}
                </article>
              )}
            </>
          )}
          {tab === "跨讲重点" &&
            data.topics
              .filter((t) =>
                match(t.label + t.q + t.idea + JSON.stringify(t.evidence)),
              )
              .map((t) => (
                <article key={t.label} className="studio-card">
                  <span className="studio-overline">{t.label}</span>
                  <h3>{t.q}</h3>
                  <p>{t.idea}</p>
                  <div className="source-chips">
                    {t.evidence.map(([n, u]) => sectionLink(n, u))}
                  </div>
                  <details>
                    <summary>看 {t.evidence.length} 处课堂解释</summary>
                    {t.evidence.map(([n, u, q, ans]) => (
                      <div className="studio-evidence" key={n + "-" + u}>
                        {sectionLink(n, u)}
                        <b>{q}</b>
                        <p>{ans}</p>
                        <button
                          className="link-soft"
                          onClick={() =>
                            a.studio({ tab: "自测", key: cardAt(n, u)?.key })
                          }
                        >
                          用这道题自测
                        </button>
                      </div>
                    ))}
                  </details>
                  {!!t.hits.length && (
                    <details>
                      <summary>更多相关原声 · {t.hits.length}</summary>
                      {t.hits.map(([n, u]) => (
                        <p key={n + "-" + u}>
                          {sectionLink(n, u)}{" "}
                          {by.get(n)?.rows.find((r) => r[0] === u)?.[2]}
                        </p>
                      ))}
                    </details>
                  )}
                </article>
              ))}
          {tab === "逐讲笔记" &&
            list
              .filter((l) =>
                match(
                  l.name + l.sn + JSON.stringify(l.sections) + l.notes.join(""),
                ),
              )
              .map((l) => (
                <details
                  key={l.n}
                  className="studio-card"
                  open={filter === l.n || undefined}
                >
                  <summary>
                    {l.sn}　{l.name}
                    <small>
                      {l.variant || l.date}　{clock(l.total)} · {l.count} 条字幕
                    </small>
                  </summary>
                  <div className="source-chips">
                    {sectionLink(l.n, 0, "从头听")}
                    {!l.docId &&
                      [
                        ["分段笔记", "-notes.md"],
                        ["全文", ".md"],
                        ["字幕", ".vtt"],
                      ].map(([label, key]) => (
                        <a
                          className="studio-chip"
                          key={key}
                          href={asset(a.id, l.sn + key)}
                          download
                        >
                          {label}
                        </a>
                      ))}
                  </div>
                  {l.sections.map(([t, , heading, ids, pg], i) => (
                    <details key={t}>
                      <summary>
                        {clock(t)}　{heading}
                      </summary>
                      <div className="source-chips">
                        {sectionLink(l.n, t)}
                        {pg && !l.docId && pageLink(l.num, pg)}
                        {ids.map(chip)}
                      </div>
                      <p>{l.notes[i]}</p>
                      <button
                        className="link-soft"
                        onClick={() => {
                          const x = cardHits(l.n, t);
                          if (x) a.jump(x);
                        }}
                      >
                        在阅读器中批注
                      </button>
                    </details>
                  ))}
                </details>
              ))}
          {tab === "自测" && cardList.map(quiz)}
          {synced && (
            <StudioTranscript
              key={lesson.n}
              rows={captions}
              index={idx}
              speaking={speaking}
              play={(t) => play(lesson.n, t)}
            />
          )}
          {listening && !synced && (
            <>
              <small>
                {lines.length} 段 ·{" "}
                {data.automatic
                  ? "请以课堂原声为准"
                  : "自动筛选可能包含否定句或识别错误。口述候选与课件用词重合较少，需听原声确认。"}
              </small>
              {q && !tag && (
                <div className="studio-search-more">
                  {keys.length > 0 && (
                    <div className="source-chips">
                      {keys.slice(0, 9).map(chip)}
                    </div>
                  )}
                  {list
                    .flatMap((l) =>
                      l.sections
                        .filter((s) => match(s[2]))
                        .map(([t, , h]) => (
                          <div className="studio-line" key={l.n + "-" + t}>
                            {sectionLink(l.n, t)}
                            <span>{h}</span>
                          </div>
                        )),
                    )
                    .slice(0, 10)}
                </div>
              )}
              {q &&
                !tag &&
                cards
                  .filter(
                    (x) =>
                      match(x.title + x.answer) &&
                      (!filter || x.track === filter),
                  )
                  .slice(0, 4)
                  .map(quiz)}
              {lines.slice(0, limit).map(({ l, r: [t, , s, tags] }) => {
                const key = l.n + "-" + t,
                  checked = p.checked?.includes(key);
                return (
                  <article className="studio-card" key={key}>
                    <div className="source-chips">
                      {sectionLink(l.n, t)}
                      {tags.map((k) => (
                        <button
                          className="studio-chip"
                          key={k}
                          onClick={() => {
                            category(k);
                            more(40);
                          }}
                        >
                          {k}
                        </button>
                      ))}
                    </div>
                    <p>{s || "无识别文本，可回听核对。"}</p>
                    {tags.includes("待核") && (
                      <button
                        className="link-soft"
                        onClick={() =>
                          edit((s) => ({
                            ...s,
                            checked: checked
                              ? s.checked?.filter((k) => k !== key)
                              : [...(s.checked || []), key],
                          }))
                        }
                      >
                        {checked ? "已核对 · 撤销" : "标为已核对"}
                      </button>
                    )}
                  </article>
                );
              })}
              {lines.length > limit && (
                <button className="btn soft" onClick={() => more(limit + 40)}>
                  再显示 40 段
                </button>
              )}
            </>
          )}
          {tab === "概念关联" && (
            <>
              {concept && (
                <article className="studio-card">
                  <span className="studio-overline">
                    {concept.en || "课程概念"}
                  </span>
                  <h2>{concept.label}</h2>
                  <p>{concept.desc}</p>
                  <div className="source-chips">
                    {concept.times.map(([n, t]) => sectionLink(n, t))}
                    {concept.pages.map(([n, i]) => pageLink(n, i))}
                  </div>
                  {concept.code.map((v) => (
                    <p key={v}>{v}</p>
                  ))}
                  {concept.links.map(([k, rel, desc], i) => (
                    <div className="studio-evidence" key={i}>
                      {rel}　{chip(k)}
                      <small>{desc}</small>
                    </div>
                  ))}
                </article>
              )}
              <article className="studio-card">
                <h2>课程图谱 · {keys.length} 个概念</h2>
                <div className="source-chips">{keys.map(chip)}</div>
              </article>
            </>
          )}
          {tab === "覆盖核验" && (
            <>
              <article className="studio-card">
                <h2>
                  {new Set(data.lessons.map((l) => l.num)).size} 讲 ·{" "}
                  {data.lessons.length} 份录音
                </h2>
                <p>{data.notice}</p>
                <div className="source-chips">
                  {["强调", "考核", "辨析", "口述候选", "待核"].map((k) => (
                    <button
                      key={k}
                      className="studio-chip"
                      onClick={() => {
                        navigate("原声");
                        category(k);
                      }}
                    >
                      {k} ·{" "}
                      {data.lessons.reduce(
                        (n, l) =>
                          n + l.rows.filter((r) => r[3].includes(k)).length,
                        0,
                      )}
                    </button>
                  ))}
                </div>
                <small>
                  已核对 {p.checked?.length || 0}{" "}
                  处。待核片段包括短语、静音和可能的识别失误。
                </small>
              </article>
              {list.map((l) => (
                <article className="studio-card" key={l.n}>
                  <b>
                    {l.sn} · {l.name}
                  </b>
                  <p>
                    {clock(l.total)}　·　{l.count} 条字幕　·　{l.slides.length}{" "}
                    张画面
                  </p>
                  <button
                    className="link-soft"
                    onClick={() => {
                      navigate("原声");
                      choose(l.n);
                      category("待核");
                    }}
                  >
                    回听待核片段 · {l.gaps.length}
                  </button>
                </article>
              ))}
            </>
          )}
          {listening && !synced && lines.length === 0 && (
            <small>没有匹配的字幕片段，可尝试相关概念或缩短关键词。</small>
          )}
          <div className="empty-studio">
            当前没有匹配的内容。试试缩短关键词或更换筛选条件。
          </div>
        </div>
        {listening && (
          <div
            className="studioSplitter"
            role="separator"
            aria-label="调整画面与字幕宽度"
            aria-orientation="vertical"
            title="拖动调整画面大小，双击恢复默认"
            tabIndex={0}
            aria-valuemin={45}
            aria-valuemax={80}
            aria-valuenow={split}
            onDoubleClick={() => resize(68)}
            onKeyDown={(e) => {
              if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
                e.preventDefault();
                resize(split + (e.key === "ArrowLeft" ? -2 : 2));
              }
            }}
            onPointerDown={(e) => {
              if (e.button === 0)
                e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onPointerMove={(e) => {
              if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
              const r = layout.current!.getBoundingClientRect();
              resize(
                ((e.clientX - r.left - e.currentTarget.offsetWidth / 2) /
                  r.width) *
                  100,
              );
            }}
          />
        )}
        <div
          className={"studio-player" + (lg || listening ? " expanded" : "")}
          ref={player}
        >
          <div className="row between">
            <span className="studio-overline">
              {listening ? (
                <select
                  aria-label="切换讲次"
                  value={lesson.n}
                  onChange={(e) => {
                    const n = +e.target.value;
                    load(n, 0, playing);
                    choose(n);
                    search("");
                    category("");
                  }}
                >
                  {data.lessons.map((l) => (
                    <option value={l.n} key={l.n}>
                      {l.sn} · {l.name}
                    </option>
                  ))}
                </select>
              ) : (
                <>
                  {playing ? "正在听" : "课堂原声"}　/　第 {lesson.sn} 讲
                </>
              )}
            </span>
            <button
              aria-label="展开或收起播放器"
              className="expand-mobile"
              onClick={() => setLarge(!lg)}
            >
              {lg ? "收起" : "展开"}
            </button>
            <button
              className={"studio-fav" + (star ? " gold" : "")}
              onClick={pin}
              title={star ? "取消收藏" : "收藏此刻"}
            >
              <Star fill={star ? "currentColor" : "none"} size={18} />
            </button>
          </div>
          {!listening && (
            <>
              <h2>{lesson.name}</h2>
              <small>
                {lesson.variant || lesson.date}　·　
                {lesson.sections[section]?.[2]}
              </small>
            </>
          )}
          <audio
            aria-label="课堂录音"
            ref={audio}
            controls
            preload="metadata"
            onPlay={() => {
              playingNow(true);
              touched.current = true;
            }}
            onPause={(e) => {
              playingNow(false);
              if (
                touched.current &&
                e.currentTarget.currentTime > 0 &&
                loaded.current === lesson.n
              )
                savePoint(lesson.n, e.currentTarget.currentTime * 1000);
            }}
            onSeeked={(e) => {
              if (loaded.current !== lesson.n) return;
              const t = Math.round(e.currentTarget.currentTime * 1000);
              seek(t);
              lastPoint.current = { track: lesson.n, time: t };
            }}
            onTimeUpdate={(e) => {
              const t = Math.round(e.currentTarget.currentTime * 1000);
              if (loaded.current !== lesson.n) return;
              seek(t);
              lastPoint.current = { track: lesson.n, time: t };
              if (
                !e.currentTarget.paused &&
                Date.now() - lastSave.current > 15000
              )
                savePoint(lesson.n, t);
            }}
            onError={() => tell("找不到对应的本地音轨，请检查课堂资料。")}
          />
          {message && <small>{message}</small>}
          <div className="player-body">
            <div className="row between">
              <button onClick={() => scrub(time - 10000)}>−10 秒</button>
              <button onClick={() => scrub(time + 10000)}>+10 秒</button>
              <select
                aria-label="播放速度"
                value={p.speed || 1}
                onChange={(e) => {
                  const speed = +e.target.value;
                  audio.current!.playbackRate = speed;
                  edit((s) => ({ ...s, speed }));
                }}
              >
                {[0.75, 1, 1.25, 1.5, 1.75, 2].map((v) => (
                  <option key={v} value={v}>
                    {v}×
                  </option>
                ))}
              </select>
            </div>
            <StudioSlides
              lesson={lesson}
              time={time}
              active={listening}
              playing={playing}
              caption={speaking ? line?.[2] : undefined}
              browse={browse}
              setBrowse={setBrowse}
              toggle={() => {
                if (playing) audio.current?.pause();
                else play(lesson.n, time);
              }}
              scrub={scrub}
              play={(t) => play(lesson.n, t)}
              open={() => navigate("原声")}
              cachedPage={(i) => pageLink(lesson.num, i)}
              preview={(url, i) => (
                <>
                  <button className="frame-open" onClick={() => zoom(url)}>
                    <img src={url} alt="当前课堂画面" />
                  </button>
                  {i && !lesson.docId
                    ? pageLink(lesson.num, i)
                    : linkedPage && (
                        <button
                          className="link-soft"
                          onClick={() => a.jump(linkedPage)}
                        >
                          关联课件
                        </button>
                      )}
                </>
              )}
            />
            {!listening && (
              <div className="studio-transcript">
                {lesson.rows.slice(Math.max(0, idx - 1), idx + 2).map((r) => (
                  <button
                    key={r[0]}
                    onClick={() => play(lesson.n, r[0])}
                    className={r === lesson.rows[idx] ? "spoken" : ""}
                  >
                    <time>{clock(r[0])}</time>
                    {r[2] || "无字幕"}
                  </button>
                ))}
              </div>
            )}
            {current && (
              <>
                <div className="row between">
                  <button className="link-soft" onClick={() => ask(current)}>
                    <Sparkles size={15} />
                    问这一段
                  </button>
                  {room && (
                    <a
                      className="link-soft"
                      href={room}
                      target="_blank"
                      rel="noreferrer"
                    >
                      打开完整回放
                    </a>
                  )}
                  <button
                    className="link-soft"
                    onClick={() => a.open(current.d, current.i, time)}
                  >
                    <BookOpen size={15} />
                    阅读与勾画
                  </button>
                </div>
                <textarea
                  rows={2}
                  value={draft}
                  placeholder="在这个时间点记笔记…"
                  onChange={(e) => {
                    note(e.target.value);
                    if (!e.target.value) attach(null);
                    else if (!anchor) attach({ key: current.key, t: time });
                  }}
                />
                <div className="row between">
                  <small>
                    {anchor ? "定位 " + clock(anchor.t) : "笔记自动关联章节"}
                  </small>
                  <button
                    className="btn soft"
                    disabled={!draft.trim() || !anchor}
                    onClick={() => {
                      if (!anchor) return;
                      const x = a.all.find((x) => x.key === anchor.key);
                      if (x) {
                        a.mark(x.key, {
                          note: [
                            x.m.note,
                            "[" + clock(anchor.t) + "] " + draft.trim(),
                          ]
                            .filter(Boolean)
                            .join("\n"),
                          listenAt: anchor.t,
                        });
                        note("");
                        attach(null);
                        tell("已保存到笔记与错题");
                      }
                    }}
                  >
                    保存笔记
                  </button>
                </div>
                {current.m.note && (
                  <>
                    <p className="studio-note">{current.m.note}</p>
                    <div className="source-chips">
                      {[...new Set(noteTimes)].map((v) =>
                        sectionLink(lesson.n, readTime(v.slice(1, -1))),
                      )}
                    </div>
                  </>
                )}
              </>
            )}
          </div>
        </div>
      </div>
      {image && (
        <div
          className="studio-lightbox"
          role="dialog"
          aria-label="放大课件"
          onClick={() => zoom("")}
        >
          <button aria-label="关闭">
            <X />
          </button>
          <img src={image} alt="课件原图" />
        </div>
      )}
    </div>
  );
}
