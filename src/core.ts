import { pdfTitle } from "./pdfOcr.ts";
import { connects, normalize } from "./retrieve.ts";
import type { AgentRun, AgentState } from "./agent/types.ts";
export { rank } from "./retrieve.ts";
import { role, isScope, omitted, type Exam } from "./exam.ts";
export type Moment = { track: number; time: number; kind: "slide" | "section" };
export type Page = {
  autoQuestion?: string;
  concepts?: string[];
  moments?: Moment[];
  bookmarks?: { title: string; depth: number }[];
  imageHeavy?: boolean;
  ocrDone?: boolean;
  ocrAt?: number;
  track?: number;
  atMs?: number;
  title: string;
  text: string;
  answer: string;
  question: string;
  formula: string[];
  stamp?: string;
  endStamp?: string;
  sourceKey?: string;
  image?: string;
  transcript?: string;
};
export type Doc = {
  recording?: boolean;
  studioAudio?: string;
  frames?: { time: number; image: string }[];
  subtitled?: boolean;
  mediaExt?: string;
  room?: string;
  compact?: boolean;
  preview?: boolean;
  lecture?: number;
  scanning?: boolean;
  scanError?: string;
  track?: number;
  id: string;
  course: string;
  name: string;
  ext: string;
  pages: Page[];
  created?: number;
  base?: string;
};
export type Space = {
  studio?: boolean;
  id: string;
  name: string;
  root: string;
};
export type Stroke = { color: string; width: number; points: number[][] };
export type Mark = {
  listenAt?: number;
  title?: string;
  note?: string;
  notePinned?: boolean;
  wrong?: number;
  level?: number;
  due?: number;
  strokes?: Stroke[];
  ocr?: string;
  ocrAt?: number;
  question?: string;
  answer?: string;
  formula?: string[];
  explanation?: string;
  keyPoints?: string[];
  cardModel?: string;
  cardAt?: number;
};
export type Message = {
  truncated?: boolean;
  quizTurn?: { sessionId: string; questionId: string };
  fullReplay?: boolean;
  follow?: boolean;
  replyTo?: number;
  retrieval?: string;
  outline?: import("./context.ts").Branch[];
  local?: boolean;
  user?: boolean;
  text: string;
  refs?: string[];
  times?: Record<string, number>;
  agent?: AgentRun;
};
export type Listening = { track: number; time: number; at: number };
export type StudioProgress = {
  last?: Listening;
  pins?: Listening[];
  goal?: number;
  solved?: number[];
  checked?: string[];
  speed?: number;
};
export type State = {
  agent?: AgentState;
  exam?: Exam;
  trail?: string[];
  studio?: StudioProgress;
  progress: Record<
    string,
    { p: number; at: number; seen: number[]; cueMs?: number }
  >;
  marks: Record<string, Mark>;
  events: { type: string; at: number; fresh?: boolean }[];
  chat: Message[];
  cardChats?: Record<string, (Message & { hint?: boolean })[]>;
  links: string[][];
};
export const empty: State = {
  progress: {},
  marks: {},
  events: [],
  chat: [],
  links: [],
};
export type Item = Page & {
  card?: import("./agent/facts.ts").Fact & { refs: string[] };
  context?: string;
  key: string;
  d: Doc;
  i: number;
  m: Mark;
  seen: boolean;
};
export function items(docs: Doc[], state: State): Item[] {
  const contexts = new Map<string, string>();
  for (const target of state.exam?.targets || []) {
    for (const k of [target.key, target.practice])
      if (k)
        contexts.set(
          k,
          [contexts.get(k), target.title, target.detail]
            .filter(Boolean)
            .join(" "),
        );
  }
  return docs.flatMap((d) => {
    const outline = state.exam?.outlines?.[d.id] || [];
    let n = 0;
    const path: string[] = [];
    return d.pages.map((p, i) => {
      while (outline[n]?.i <= i) {
        const row = outline[n++];
        path.length = row.depth;
        path.push(row.title);
      }
      const key = d.id + ":" + i,
        m = state.marks[key] || {};
      return {
        ...p,
        context: [...path, contexts.get(key)].filter(Boolean).join(" "),
        key,
        d,
        i,
        m,
        seen: !!state.progress[d.id]?.seen.includes(i),
        text: m.ocr || p.text,
        title: m.title || (m.ocr && pdfTitle(m.ocr)) || p.title,
        answer: m.answer || m.ocr || p.answer,
        question: m.question || p.question,
        formula: m.formula ?? p.formula,
      };
    });
  });
}
export const searchable = (x: Item) =>
  [x.title, x.d.course, x.d.name, x.text, x.question, x.answer, x.m.note]
    .join("\n")
    .toLowerCase();
export function linked(all: Item[], x: Item, links: string[][]) {
  const manual = new Set(links.filter((l) => l.includes(x.key)).flat());
  return all
    .filter(
      (y) =>
        x !== y &&
        x.key !== y.key &&
        (connects(x, y) ||
          manual.has(y.key) ||
          (x.d.id === y.d.id && Math.abs(x.i - y.i) === 1) ||
          (x.title.length >= 2 && y.text.includes(x.title)) ||
          (y.title.length >= 2 && x.text.includes(y.title))),
    )
    .sort((a, b) => {
      const priority = (t: Item) =>
        connects(x, t) || manual.has(t.key)
          ? 0
          : t.d === x.d
            ? Math.abs(t.i - x.i)
            : 2;
      return priority(a) - priority(b);
    });
}
export type ReadingState = "unread" | "reading" | "done";
export type ReadingProgress = {
  read: number;
  total: number;
  percent: number;
  state: ReadingState;
  lastPage?: number;
};

// Progress is stored as the pages a learner has actually opened. Count each
// valid page once so older or partially migrated workspaces cannot report over
// 100% or mark a document complete from stale page numbers.
export function readingProgress(s: State, d: Doc): ReadingProgress {
  const saved = s.progress[d.id];
  const read = new Set(
    (saved?.seen || []).filter(
      (i) => Number.isInteger(i) && i >= 0 && i < d.pages.length,
    ),
  ).size;
  const total = d.pages.length;
  return {
    read,
    total,
    percent: total ? Math.min(100, Math.round((100 * read) / total)) : 0,
    state: read === 0 ? "unread" : read >= total ? "done" : "reading",
    lastPage:
      saved?.p != null && saved.p >= 0 && saved.p < total ? saved.p : undefined,
  };
}

export type CollectionProgress = {
  materials: number;
  done: number;
  reading: number;
  unread: number;
  read: number;
  total: number;
  percent: number;
  state: ReadingState;
};

export function collectionProgress(s: State, docs: Doc[]): CollectionProgress {
  const result: CollectionProgress = {
    materials: docs.length,
    done: 0,
    reading: 0,
    unread: 0,
    read: 0,
    total: 0,
    percent: 0,
    state: "unread",
  };
  for (const d of docs) {
    const p = readingProgress(s, d);
    result[p.state]++;
    result.read += p.read;
    result.total += p.total;
  }
  result.percent = result.total
    ? Math.min(100, Math.round((100 * result.read) / result.total))
    : 0;
  result.state =
    result.read === 0
      ? "unread"
      : result.materials > 0 && result.done === result.materials
        ? "done"
        : "reading";
  return result;
}

export const percent = (s: State, d: Doc) => readingProgress(s, d).percent;
export const due = (x: Item) => (x.m.due || 0) <= Date.now() && !!x.answer;
export const wrong = (x: Item) => !!x.m.wrong && !x.m.level;
export const isGuideCard = (x: Item) =>
  !!x.card?.nodeId && x.key.startsWith("guide:");
// Transcript pages remain searchable and readable evidence, but do not become
// cards just because they were scanned. Preserve cards the learner explicitly
// edited, graded or got wrong.
export function reviewCard(x: Item) {
  if (isGuideCard(x)) return true;
  if (!["lesson", "vtt", "srt"].includes(x.d.ext)) return true;
  const m = x.m;
  return !!(m.question || m.answer || m.due || m.wrong || m.level);
}
export function review(m: Mark, good: boolean, now = Date.now()) {
  const level = good ? (m.level || 0) + 1 : 0;
  return {
    ...m,
    level,
    wrong: (m.wrong || 0) + Number(!good),
    due:
      now +
      (good ? [1, 3, 7, 14, 30][Math.min(4, level - 1)] * 86400000 : 600000),
  };
}
export async function api(route: string, data?: unknown, signal?: AbortSignal) {
  const r = await fetch(
    "/api/" + route,
    data === undefined
      ? {}
      : {
          signal,
          method: "POST",
          headers: {
            "X-Study": "1",
            "Content-Type":
              data instanceof Blob
                ? "application/octet-stream"
                : "application/json",
          },
          body: data instanceof Blob ? data : JSON.stringify(data),
        },
  );
  const v = await r.json();
  if (!r.ok) throw Error(v.error || "服务异常");
  return v;
}
export const day = (t: number) => new Date(t).toDateString();

export function plan(all: Item[], state: State, now: number) {
  const remaining =
    (state.studio?.goal ?? 12) -
    state.events.filter((e) => e.fresh && day(e.at) === day(now)).length;
  const eligible = all.filter(
    (x) =>
      reviewCard(x) &&
      due(x) &&
      !isScope(role(x.d, state)) &&
      role(x.d, state) !== "仅阅读" &&
      !omitted(state, x.d, x.i) &&
      (!x.ocrDone ||
        !!x.m.question ||
        !!x.m.answer ||
        !!x.card?.setId ||
        isGuideCard(x)),
  );
  const repeat = eligible.filter((x) => x.m.due || x.m.wrong);
  const fresh = eligible.filter(
    (x) =>
      !x.m.due &&
      !x.m.wrong &&
      (isGuideCard(x) ||
        x.card?.setId ||
        x.seen ||
        x.m.note ||
        x.m.answer ||
        x.d.ext === "quiz" ||
        x.d.ext === "md" ||
        (!x.stamp && x.text.length > 24 && !(x.d.ext === "pdf" && x.i === 0))),
  );
  const signalWords = [
    ...new Set(
      (state.agent?.examSignals?.signals || [])
        .filter((x) => x.status !== "dismissed")
        .flatMap((x) => x.keywords)
        .filter((x) => x.length >= 2),
    ),
  ];
  const signalScore = (x: Item) => {
    const text = normalize(x.title + " " + x.text + " " + (x.context || ""));
    return signalWords.reduce(
      (score, word) => score + Number(text.includes(word)),
      0,
    );
  };
  fresh.sort(
    (a, b) =>
      signalScore(b) - signalScore(a) ||
      Number(!!b.m.title) - Number(!!a.m.title) ||
      Number(b.d.ext === "quiz") - Number(a.d.ext === "quiz") ||
      Number(b.seen) - Number(a.seen) ||
      Number(!!b.m.note) - Number(!!a.m.note),
  );
  return [...repeat, ...fresh.slice(0, Math.max(0, remaining))];
}
