import { Share } from "./ShareDialog";
import { hybrid, semantic, type Semantic } from "./hybrid";
import { stamp } from "./replay";
import React, {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { createRoot } from "react-dom/client";
import {
  Share2,
  LayoutDashboard,
  FolderOpen,
  Layers,
  Network,
  NotebookPen,
  Video,
  Settings,
  ChevronsUpDown,
  Search,
  Plus,
  Sparkles,
  X,
  ChevronRight,
  BookOpen,
  BrainCircuit,
  Boxes,
  Globe,
  Monitor,
  GraduationCap,
  Menu,
  Check,
  RefreshCw,
  Target,
} from "lucide-react";
import {
  api,
  empty,
  items,
  percent,
  plan,
  type Doc,
  type State,
  type Item,
  type Space,
} from "./core";
import { Today, ImportBox, courseName } from "./Today";
import { excerpt } from "./retrieve";
import { Studio, STUDIO, type StudioTarget } from "./Studio";
import { Reader, Review, MapView, Notes } from "./Study";
import Capture from "./Capture";
import "./style.css";
import "./experience.css";
import { GeneratePlan, Chapters, ExamForm, Purpose } from "./ExamViews";
import { Assistant, ModelForm } from "./Assistant";
import { role } from "./exam";
import { countLabel, docFace } from "./docMeta";
import { ExamFocus } from "./ExamFocus";
import { QuizView } from "./QuizView";
import { activeExamSignals } from "./agent/exam-signals";

const nav = [
  ["今日复习", LayoutDashboard],
  ["课程资料", FolderOpen],
  ["复习闪卡", Layers],
  ["知识图谱", Network],
  ["笔记与错题", NotebookPen],
  ["回放与录制", Video],
] as const;
const titles = [
  ...nav.map((x) => x[0]),
  "阅读课件",
  "空间设置",
  "考试重点",
  "模拟作答",
];
export const colors = [
  "#5864f5",
  "#11ae90",
  "#f89a35",
  "#9e6bf3",
  "#ed6b80",
  "#448ada",
];
export const icons = [
  BrainCircuit,
  Boxes,
  Globe,
  Monitor,
  GraduationCap,
  BookOpen,
];
export function Cover({ n }: { n: number }) {
  const Icon = icons[n % icons.length] || BookOpen,
    c = colors[n % colors.length];
  return (
    <span className="cover" style={{ color: c, background: c + "16" }}>
      <Icon size={23} />
    </span>
  );
}
const Context = createContext<ReturnType<typeof useApp>>(null!);
export const useStudy = () => useContext(Context);
let saving = Promise.resolve();
function useApp() {
  const [config, setConfig] = useState<{
    spaces: Space[];
    sharing?: boolean;
    relay?: { origin: string; send: boolean };
    vision: boolean;
    osCourse?: string;
    speech?: boolean;
    batch?: boolean;
    timetable?: boolean;
    model: string;
    modelBase?: string;
    hasKey?: boolean;
    book?: boolean;
  }>({ spaces: [], vision: false, model: "" });
  const [id, setId] = useState(() => {
      const requested = new URLSearchParams(location.search).get("space");
      return requested && /^[a-z0-9-]+$/.test(requested)
        ? requested
        : localStorage.space || "demo";
    }),
    [docs, setDocs] = useState<Doc[]>([]),
    [errors, setErrors] = useState<string[]>([]);
  const [state, setState] = useState<State>(empty),
    [loading, setLoading] = useState(true),
    [refresh, setRefresh] = useState(0);
  const [view, setView] = useState(
      location.hash === "#studio"
        ? STUDIO
        : location.hash === "#replay"
          ? 5
          : 0,
    ),
    [modal, setModal] = useState(""),
    [course, setCourse] = useState(""),
    [menu, setMenu] = useState(false);
  const [reviewMode, setReviewMode] = useState("到期复习"),
    [now, setNow] = useState(Date.now()),
    [error, fail] = useState("");
  const [current, select] = useState(""),
    [focus, setFocus] = useState("");
  const [drawer, showDrawer] = useState<{ q?: string } | null>(null);
  function ask(q?: string) {
    setModal("");
    setMenu(false);
    showDrawer({ q });
  }
  function closeAssistant() {
    showDrawer(null);
    document
      .querySelector<HTMLButtonElement>(".ai")
      ?.focus({ preventScroll: true });
  }
  const [studioTarget, targetStudio] = useState<StudioTarget>({});
  function studio(target: StudioTarget = {}) {
    targetStudio(target);
    go(STUDIO);
  }
  const space = config.spaces.find((x) => x.id === id);
  const courses = [...new Set(docs.map((d) => d.course))];
  const curated = new Set(
    Object.keys(state.marks)
      .filter((k) => state.marks[k].title)
      .map((k) => k.split(":")[0]),
  );
  const recent = [...docs].sort(
    (a, b) =>
      (state.progress[b.id]?.at || 0) - (state.progress[a.id]?.at || 0) ||
      Number(role(b, state) === "教材") - Number(role(a, state) === "教材") ||
      Number(curated.has(b.id)) - Number(curated.has(a.id)) ||
      (curated.has(a.id) ? 0 : (b.created || 0) - (a.created || 0)),
  );
  const all = React.useMemo(
    () => items(docs, state),
    [docs, state.marks, state.progress, state.exam],
  );
  const first =
    all.find(
      (x) =>
        x.key === state.exam?.targets?.find((t) => !t.done)?.key &&
        x.d === recent[0],
    ) || all.find((x) => x.d === recent[0] && x.m.title);
  const active =
    all.find((x) => x.key === current) ||
    all.find(
      (x) =>
        x.d === recent[0] &&
        x.i === (state.progress[x.d.id]?.p ?? first?.i ?? 0),
    ) ||
    all[0];
  const latest = useRef({ id, state });
  latest.current = { id, state };
  const update = (fn: (s: State) => State) => {
    if (latest.current.id !== id) return;
    const next = fn(latest.current.state);
    latest.current.state = next;
    setState(next);
    saving = saving
      .then(() => api("state?space=" + id, next))
      .catch((e) => fail("保存失败 · " + e.message));
  };
  function mark(key: string, patch: Partial<Item["m"]>) {
    update((s) => ({
      ...s,
      marks: { ...s.marks, [key]: { ...s.marks[key], ...patch } },
    }));
  }
  function go(n: number, c = "", mode = "到期复习") {
    setMenu(false);
    setModal("");
    setView(n);
    if (
      n === STUDIO ||
      location.hash === "#studio" ||
      location.hash === "#replay"
    ) {
      const url = new URL(location.href);
      url.hash = n === STUDIO ? "studio" : "";
      url.searchParams.set("space", id);
      url.searchParams.delete("lesson");
      window.history.replaceState(null, "", url);
    }
    setCourse(c);
    setReviewMode(mode);
    window.scrollTo(0, 0);
  }
  const [cueTime, seekCue] = useState<number>();
  function open(d: Doc, p = state.progress[d.id]?.p || 0, time?: number) {
    p = Math.min(p, d.pages.length - 1);
    const last = state.progress[d.id];
    const cueMs =
      d.compact && d.room
        ? (time ?? (last?.p === p ? last.cueMs : undefined))
        : undefined;
    seekCue(time ?? cueMs);
    select(d.id + ":" + p);
    go(6);
    update((s) => ({
      ...s,
      trail: [
        d.id + ":" + p,
        ...(s.trail || []).filter((k) => k !== d.id + ":" + p),
      ].slice(0, 12),
      progress: {
        ...s.progress,
        [d.id]: {
          p,
          cueMs,
          at: Date.now(),
          seen: [...new Set([...(s.progress[d.id]?.seen || []), p])],
        },
      },
      events: [...s.events, { type: "read", at: Date.now() }],
    }));
  }
  function jump(x: Item, time?: number) {
    if (x.d.track && space?.studio && time != null) {
      select(x.key);
      return studio({
        tab: "原声",
        track: x.d.track,
        time,
        back: view === 6 ? active.key : undefined,
      });
    }
    if (x.track && x.d.ext === "quiz" && space?.studio) {
      select(x.key);
      return studio({ tab: "自测", track: x.track, time: x.atMs, key: x.key });
    }
    open(x.d, x.i, time);
  }
  function switchSpace(v: string) {
    window.history.replaceState(null, "", location.pathname);
    localStorage.space = v;
    if (id === v) {
      setModal("");
      return;
    }
    showDrawer(null);
    targetStudio({});
    setId(v);
    go(0);
    window.history.replaceState(null, "", location.pathname + "?space=" + v);
    select("");
    setFocus("");
    setDocs([]);
    setState(empty);
    setLoading(true);
    fail("");
  }
  useEffect(() => {
    let disposed = false,
      timer: number,
      version = "";
    async function load() {
      try {
        const cfg = await api("spaces");
        if (disposed) return;
        setConfig(cfg);
        localStorage.space = id;
        if (!cfg.spaces.some((s: Space) => s.id === id)) {
          switchSpace("demo");
          return;
        }
        await saving;
        const saved = await api("state?space=" + id);
        if (disposed) return;
        if (loading) setState({ ...empty, ...saved });
        await scan();
      } catch (e: any) {
        if (!disposed) {
          fail(e.message);
          setLoading(false);
        }
      }
    }
    async function scan() {
      try {
        const r = await api("docs?space=" + id + "&version=" + version);
        if (disposed) return;
        if (r.docs) {
          setDocs(r.docs);
          setErrors(r.errors);
          version = r.version;
        }
        setNow(Date.now());
      } catch (e: any) {
        if (!disposed) fail(e.message);
      } finally {
        if (!disposed) {
          setLoading(false);
          timer = window.setTimeout(scan, 8000);
        }
      }
    }
    load();
    return () => {
      disposed = true;
      clearTimeout(timer);
    };
  }, [id, refresh]);
  useEffect(() => {
    if (!modal) return;
    const dialog = document.querySelector<HTMLElement>(".dialog");
    if (!dialog) return;
    const controls = () =>
      Array.from(
        dialog.querySelectorAll<HTMLElement>(
          "button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),summary",
        ),
      ).filter((x) => x.getClientRects().length);
    if (!dialog.contains(document.activeElement)) controls()[0]?.focus();
    function loop(e: KeyboardEvent) {
      if (e.key !== "Tab") return;
      const list = controls(),
        first = list[0],
        last = list.at(-1);
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last?.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first?.focus();
      }
    }
    window.addEventListener("keydown", loop);
    return () => window.removeEventListener("keydown", loop);
  }, [modal]);
  useEffect(() => {
    function keys(e: KeyboardEvent) {
      if (e.isComposing) return;
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        setModal("search");
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "j") {
        e.preventDefault();
        drawer ? closeAssistant() : ask();
      }
      if (e.key === "Escape") {
        if (!modal && drawer) closeAssistant();
        setModal("");
        setMenu(false);
      }
    }
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  }, [drawer, modal]);
  return {
    drawer,
    ask,
    closeAssistant,
    studio,
    studioTarget,
    cueTime,
    select,
    today: React.useMemo(() => plan(all, state, now), [all, state, now]),
    id,
    docs,
    state,
    update,
    mark,
    config,
    space,
    loading,
    now,
    error,
    fail,
    errors,
    view,
    go,
    course,
    modal,
    setModal,
    menu,
    setMenu,
    reviewMode,
    setReviewMode,
    all,
    active,
    open,
    jump,
    focus,
    setFocus,
    switchSpace,
    courses,
    recent,
    reload: () => setRefresh((n) => n + 1),
  };
}
function App() {
  const a = useApp();
  return (
    <Context.Provider value={a}>
      {a.menu && <div className="shade" onClick={() => a.setMenu(false)} />}
      <aside className={a.menu ? "shown" : ""}>
        <button className="brand" onClick={() => a.go(0)}>
          <img src="/logo.svg" />
          SOS Class
        </button>
        <nav aria-label="复习">
          {[0, 1, 2, 4].map((i) => {
            const [label, Icon] = nav[i];
            return (
              <button
                key={label}
                className={
                  a.view === i || (i === 1 && a.view === 6) ? "active" : ""
                }
                onClick={() => a.go(i)}
              >
                <Icon />
                {label}
                {i === 2 && !!a.today.length && <em>{a.today.length}</em>}
              </button>
            );
          })}
          {a.space?.studio && (
            <button
              className={a.view === STUDIO ? "active" : ""}
              onClick={() => a.studio()}
            >
              <Video />
              课堂复习库
            </button>
          )}
        </nav>
        <div className="courses">
          <div className="row between">
            <small>我的课程</small>
            <button title="新建课程" onClick={() => a.setModal("add")}>
              <Plus size={17} />
            </button>
          </div>
          {a.config.spaces
            .filter((v) => v.id !== "demo")
            .map((v, i) => (
              <button
                key={v.id}
                onClick={() => {
                  a.setMenu(false);
                  if (a.id === v.id) a.go(0);
                  else a.switchSpace(v.id);
                }}
                className={v.id === a.id ? "active" : ""}
              >
                <i style={{ background: colors[i % colors.length] }} />
                {courseName(v.name)}
              </button>
            ))}
        </div>
        <nav className="toolsNav">
          <button
            className={a.view === 3 ? "active" : ""}
            onClick={() => a.go(3)}
          >
            <Network />
            知识图谱
          </button>
          <button
            className={a.view === 8 ? "active" : ""}
            onClick={() => a.go(8)}
          >
            <Target />
            考试重点
            {!!activeExamSignals(a.state).length && (
              <em>{activeExamSignals(a.state).length}</em>
            )}
          </button>
          <button
            className={a.view === 9 ? "active" : ""}
            onClick={() => a.go(9)}
          >
            <BrainCircuit />
            模拟作答
            {a.state.agent?.quiz?.status === "answering" && (
              <em>
                {a.state.agent.quiz.index + 1}/
                {a.state.agent.quiz.questions.length}
              </em>
            )}
          </button>
          <button
            className={a.view === 5 ? "active" : ""}
            onClick={() => a.go(5)}
          >
            <Video />
            回放与录制
          </button>
        </nav>
        <footer>
          <button onClick={() => a.setModal("spaces")}>
            <ChevronsUpDown />
            切换工作区
          </button>
          <button onClick={() => a.go(7)}>
            <Settings />
            空间设置
          </button>
          <div className="row">
            <span className="avatar">
              <GraduationCap size={20} />
            </span>
            <div>
              <b>{a.id === "demo" ? "示例空间" : "我的学习空间"}</b>
              <small>
                <i />
                {a.id === "demo" ? "内置示例资料" : "本地工作区"}
              </small>
            </div>
          </div>
        </footer>
      </aside>
      <div className={"workspace " + (a.drawer ? "withAssistant" : "")}>
        <header>
          <button
            aria-label="打开导航"
            className="mobile"
            onClick={() => a.setMenu(true)}
          >
            <Menu />
          </button>
          <button
            aria-label="搜索资料"
            className="search"
            onClick={() => a.setModal("search")}
          >
            <Search size={18} />
            <span>搜索知识点、原声、笔记</span>
            <kbd>⌘ K</kbd>
          </button>
          <div className="row">
            <button
              className="shareOpen"
              title="分享与导入"
              aria-label="分享与导入"
              onClick={() => a.setModal("share")}
            >
              <Share2 size={19} />
            </button>
            <button
              className="btn ai"
              title="复习助手 ⌘J"
              aria-expanded={!!a.drawer}
              aria-controls="assistant"
              onClick={() => (a.drawer ? a.closeAssistant() : a.ask())}
            >
              <Sparkles size={17} />
              复习助手
            </button>
            <button
              className="btn intakeTrigger"
              onClick={() => a.setModal("upload")}
            >
              <Plus size={18} />
              导入资料
            </button>
          </div>
        </header>
        <main key={a.id}>
          {a.error && (
            <div className="alert row between">
              {a.error}
              <button onClick={() => a.fail("")}>
                <X />
              </button>
            </div>
          )}
          {a.errors.map((x) => (
            <p key={x} className="alert">
              {x}
            </p>
          ))}
          {a.loading ? (
            <p>正在读取工作区…</p>
          ) : (
            <>
              {a.view === STUDIO && <Studio />}
              {a.view !== STUDIO && a.view !== 0 && a.view !== 6 && (
                <h1>{a.course || titles[a.view]}</h1>
              )}
              {
                [
                  <Today />,
                  <Library />,
                  <Review />,
                  <MapView />,
                  <Notes />,
                  <Capture />,
                  <Reader />,
                  <SettingsView />,
                  <ExamFocus />,
                  <QuizView />,
                ][a.view]
              }
            </>
          )}
        </main>
      </div>
      <Assistant key={a.id} />
      {a.modal && (
        <div
          className="overlay"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) a.setModal("");
          }}
        >
          <div
            role="dialog"
            aria-labelledby="modalTitle"
            aria-modal="true"
            className={"dialog " + a.modal}
          >
            <div className="row between">
              <h2 id="modalTitle">
                {
                  {
                    share: "分享与导入",
                    upload: "导入课程资料",
                    spaces: "切换工作区",
                    add: "新建本地工作区",
                    generate: "生成复习清单",
                    chapters: "选择章节",
                    exam: "复习要求",
                    search: "搜索工作区",
                  }[a.modal]
                }
              </h2>
              <button title="关闭" onClick={() => a.setModal("")}>
                <X />
              </button>
            </div>
            {a.modal === "share" ? (
              <Share key={a.id} />
            ) : a.modal === "upload" ? (
              <ImportBox />
            ) : a.modal === "generate" ? (
              <GeneratePlan />
            ) : a.modal === "chapters" ? (
              <Chapters />
            ) : a.modal === "exam" ? (
              <ExamForm />
            ) : a.modal === "search" ? (
              <SearchView />
            ) : (
              <Manage />
            )}
          </div>
        </div>
      )}
    </Context.Provider>
  );
}
function FileList({ docs }: { docs: Doc[] }) {
  const a = useStudy();
  return (
    <div className="files">
      {docs.map((d) => (
        <div className="libraryItem" data-kind={docFace(d).key} key={d.id}>
          <button
            className="file"
            onClick={() =>
              d.ext === "quiz" ? a.studio({ tab: "自测" }) : a.open(d)
            }
          >
            <Cover n={a.courses.indexOf(d.course)} />
            <div className="info">
              <b>{d.name}</b>
              <span className="fileMeta">
                <span className="typeBadge" data-kind={docFace(d).key}>
                  {docFace(d).label}
                </span>
                <span>{countLabel(d)}</span>
                {docFace(d).detail && <span>{docFace(d).detail}</span>}
                {d.course !== "课堂回放" && <span>{d.course}</span>}
              </span>
            </div>
            <div className="progress row">
              <div className="track">
                <div style={{ width: percent(a.state, d) + "%" }} />
              </div>
              {percent(a.state, d)}%
            </div>
            <ChevronRight size={16} />
          </button>
          <Purpose d={d} />
        </div>
      ))}
    </div>
  );
}
function Library() {
  const a = useStudy();
  const [query, setQuery] = useState("");
  const [face, setFace] = useState("all");
  const scoped = a.recent.filter((d) => !a.course || a.course === d.course);
  const faces = [
    ...new Map(scoped.map((d) => [docFace(d).key, docFace(d).label])),
  ];
  const needle = query.trim().toLowerCase();
  const visible = scoped.filter((d) => {
    const info = docFace(d);
    return (
      (face === "all" || info.key === face) &&
      (!needle ||
        (d.name + " " + info.label + " " + d.course)
          .toLowerCase()
          .includes(needle))
    );
  });
  return (
    <section className="panel libraryPanel">
      <div className="libraryTop">
        <div>
          <span className="eyebrow">资料总览</span>
          <h2>{scoped.length} 份资料已就绪</h2>
          <p>
            标签说明资料的形态；右侧「用途」决定助手如何参考它。两者可以分别调整。
          </p>
        </div>
        <div className="libraryActions">
          <button className="btn primary" onClick={() => a.setModal("upload")}>
            <Plus size={16} />
            导入资料
          </button>
          <button
            className="iconButton"
            title="重新扫描"
            aria-label="重新扫描资料"
            onClick={a.reload}
          >
            <RefreshCw size={17} />
          </button>
        </div>
      </div>
      {a.config.model && a.docs.length > 0 && (
        <button
          className="btn soft libraryPlan"
          onClick={() => a.setModal("generate")}
        >
          <Sparkles size={15} />
          生成复习清单
        </button>
      )}
      <div className="commands">
        <button className={!a.course ? "active" : ""} onClick={() => a.go(1)}>
          全部
        </button>
        {a.courses.map((c) => (
          <button
            key={c}
            className={a.course === c ? "active" : ""}
            onClick={() => a.go(1, c)}
          >
            {c}
          </button>
        ))}
      </div>
      <div className="libraryTools">
        <label className="librarySearch">
          <Search size={17} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="按名称、课程或标签搜索资料"
            aria-label="搜索资料库"
          />
        </label>
        <div className="libraryFilters" aria-label="按资料标签筛选">
          <button
            className={face === "all" ? "active" : ""}
            aria-pressed={face === "all"}
            onClick={() => setFace("all")}
          >
            全部 <em>{scoped.length}</em>
          </button>
          {faces.map(([key, label]) => (
            <button
              key={key}
              className={face === key ? "active" : ""}
              aria-pressed={face === key}
              onClick={() => setFace(key)}
            >
              {label}{" "}
              <em>{scoped.filter((d) => docFace(d).key === key).length}</em>
            </button>
          ))}
        </div>
      </div>
      <FileList docs={visible} />
      {!scoped.length && (
        <div className="libraryEmpty">
          <FolderOpen size={28} />
          <b>还没有课程资料</b>
          <p>
            导入课件、课本、往年题或课堂字幕，系统会自动识别并打上形态标签。
          </p>
          <button className="btn primary" onClick={() => a.setModal("upload")}>
            <Plus size={16} />
            导入第一份资料
          </button>
        </div>
      )}
      {!!scoped.length && !visible.length && (
        <div className="libraryEmpty compact">
          <b>没有符合当前条件的资料</b>
          <button
            className="btn soft"
            onClick={() => {
              setQuery("");
              setFace("all");
            }}
          >
            清除搜索与筛选
          </button>
        </div>
      )}
    </section>
  );
}
function SearchView() {
  const { id, all, jump, space, studio, ask, state, go, setModal } = useStudy(),
    [q, set] = useState("");
  const deferred = React.useDeferredValue(q.trim());
  const [reply, receive] = useState<
    Semantic & { query: string; space: string }
  >();
  const data =
    reply?.query === deferred && reply.space === id ? reply : undefined;
  const latest = useRef(q);
  latest.current = q;
  useEffect(() => {
    if (!deferred) return;
    let disposed = false;
    async function search() {
      const v = await semantic(id, deferred);
      if (disposed) return;
      receive({ ...v, query: deferred, space: id });
      if (v.enabled && v.count < v.total)
        timer = window.setTimeout(search, 3200);
    }
    let timer = window.setTimeout(search, 165);
    return () => {
      disposed = true;
      clearTimeout(timer);
    };
  }, [id, deferred, all]);
  const {
    list: found,
    labels,
    phrases,
  } = React.useMemo(
    () =>
      deferred
        ? hybrid(all, state, deferred, data?.hits)
        : {
            list: (state.trail || [])
              .flatMap((k) => all.find((x) => x.key === k) || [])
              .slice(0, 5),
            labels: new Map<Item, string>(),
            phrases: [],
          },
    [all, deferred, state, data],
  );
  const match = (x: Item) => data?.hits.find((t) => t.key === x.key);
  async function first() {
    if (!q.trim()) {
      if (found[0]) jump(found[0]);
      return;
    }
    const v = deferred === q.trim() && data ? data : await semantic(id, q);
    if (latest.current !== q) return;
    const hit = hybrid(all, state, q.trim(), v.hits).list[0];
    if (hit) jump(hit, v.hits.find((t) => t.key === hit.key)?.time);
    else ask(q);
  }
  return (
    <>
      <input
        autoFocus
        placeholder="用自己的话搜课件、老师讲解和笔记"
        value={q}
        onChange={(e) => set(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing) {
            void first();
          }
        }}
      />
      {!q.trim() ? (
        <div className="commands">
          <button onClick={() => setModal("chapters")}>选择章节</button>
          <button onClick={() => go(4, "", "错题")}>我的错题</button>
          <button onClick={() => setModal("upload")}>导入考试范围</button>
        </div>
      ) : (
        <button className="tag" onClick={() => ask(q)}>
          问助手「{q.trim()}」
        </button>
      )}
      {space?.studio && q.trim() && (
        <button
          className="tag"
          onClick={() => studio({ tab: "原声", query: q.trim() })}
        >
          在课堂原声中查找「{q.trim()}」
        </button>
      )}
      {deferred && (
        <p className="searchHint" role="status">
          {!data
            ? "正在本机匹配…"
            : data.enabled
              ? data.total > data.count
                ? "本机索引 " + data.count + " / " + data.total
                : "本机语义 · 关键词 · 关联概念"
              : "关键词 · 关联概念"}
          {phrases.length ? "　" + phrases.join(" / ") : ""}
        </p>
      )}
      {found.slice(0, 60).map((x) => (
        <button
          className="result"
          key={x.key}
          onClick={() => jump(x, match(x)?.time)}
        >
          <b>{x.title}</b>
          <small>
            {x.d.name} ·{" "}
            {match(x)?.time != null
              ? (x.d.compact ? "课堂 " : "回听 ") +
                stamp(match(x)!.time!).slice(0, 8)
              : x.stamp || "第 " + (x.i + 1) + " 页"}
            {labels.get(x) && " · " + labels.get(x)}
          </small>
          <p>
            {excerpt(
              match(x)?.text || [x.m.note, x.text].filter(Boolean).join(" "),
              deferred,
              130,
            )}
          </p>
        </button>
      ))}
      {!found.length && data && deferred && <p>没有匹配结果</p>}
    </>
  );
}
function Manage() {
  const a = useStudy(),
    [err, setErr] = useState("");
  return (
    <>
      {err && <p className="alert">{err}</p>}
      {a.modal === "spaces" ? (
        <>
          {a.config.spaces.map((s) => (
            <button
              key={s.id}
              className="result"
              onClick={() => a.switchSpace(s.id)}
            >
              {s.name} {a.id === s.id && <Check size={15} />}
              <small>{s.root}</small>
            </button>
          ))}
          <button className="btn soft" onClick={() => a.setModal("add")}>
            新建工作区
          </button>
        </>
      ) : (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            const agentBuild = String(data.get("agentBuild") || "local");
            try {
              const r = await api("spaces", Object.fromEntries(data));
              const created = r.spaces.at(-1).id;
              localStorage.setItem("agent-build-" + created, agentBuild);
              a.switchSpace(created);
            } catch (e: any) {
              setErr(e.message);
            }
          }}
        >
          <input name="name" placeholder="工作区名称" required />
          <input name="root" placeholder="已有课程文件夹的绝对路径（可留空）" />
          <p>
            留空将创建独立目录。已有文件夹会递归扫描，子目录名用作课程名。请只选择希望索引的课程目录。
          </p>
          <fieldset className="agentSetup">
            <legend>知识库搭建方式</legend>
            <label>
              <input
                type="radio"
                name="agentBuild"
                value="local"
                defaultChecked
              />
              <span>
                <b>Agent 自动搭建</b>
                <small>扫描完成后离线提取概念、公式和关系，不调用模型。</small>
              </span>
            </label>
            <label className={!a.config.model ? "disabled" : ""}>
              <input
                type="radio"
                name="agentBuild"
                value="ai"
                disabled={!a.config.model}
              />
              <span>
                <b>Agent 自动搭建并整理</b>
                <small>
                  {a.config.model
                    ? `先生成本地图谱，再由 ${a.config.model} 补充学习线索与关系。`
                    : "先在空间设置接入模型后可选。"}
                </small>
              </span>
            </label>
            <label>
              <input type="radio" name="agentBuild" value="off" />
              <span>
                <b>暂不自动搭建</b>
                <small>以后可在“知识图谱”中手动让 Agent 搭建。</small>
              </span>
            </label>
          </fieldset>
          <button className="btn primary">创建工作区</button>
        </form>
      )}
    </>
  );
}
function SettingsView() {
  const a = useStudy();
  return (
    <section className="panel prose">
      <h2>{a.space?.name}</h2>
      <p>{a.space?.root}</p>
      {a.id === "demo" && (
        <p>当前包含示例课程及演示记录。在新工作区中从零开始学习。</p>
      )}
      <button className="btn soft" onClick={() => a.setModal("add")}>
        新建工作区
      </button>
      <ModelForm />
      <button className="btn soft" onClick={() => a.go(8)}>
        考试日期、官方范围与重点
      </button>
      <h3>课堂回放</h3>
      <p>
        {a.config.speech
          ? "已启用本地语音转写"
          : "语音模型未安装，可导入已有字幕"}
      </p>
      <p>
        {a.config.vision
          ? "已启用 macOS Vision 文字识别"
          : "本地 OCR 未启用，可导入字幕文件。"}
      </p>
    </section>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
