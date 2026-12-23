import React, {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { createRoot } from "react-dom/client";
import {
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
  ArrowRight,
  ChevronRight,
  BookOpen,
  Flame,
  BrainCircuit,
  Boxes,
  Globe,
  Monitor,
  GraduationCap,
  Menu,
  CloudUpload,
  Check,
  Folder,
  RefreshCw,
} from "lucide-react";
import {
  api,
  empty,
  items,
  rank,
  day,
  percent,
  plan,
  wrong,
  type Doc,
  type State,
  type Item,
  type Space,
} from "./core";
import Scene from "./Scene";
import { Reader, Review, MapView, Notes, Chat } from "./Study";
import Capture from "./Capture";
import "./style.css";

const nav = [
  ["学习总览", LayoutDashboard],
  ["课程资料", FolderOpen],
  ["复习闪卡", Layers],
  ["知识图谱", Network],
  ["笔记与错题", NotebookPen],
  ["课堂回放", Video],
] as const;
const titles = [...nav.map((x) => x[0]), "阅读课件", "空间设置"];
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
    vision: boolean;
    osCourse?: string;
    speech?: boolean;
    batch?: boolean;
    timetable?: boolean;
    model: string;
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
  const [view, setView] = useState(location.hash === "#replay" ? 5 : 0),
    [modal, setModal] = useState(""),
    [course, setCourse] = useState(""),
    [menu, setMenu] = useState(false);
  const [reviewMode, setReviewMode] = useState("到期复习"),
    [now, setNow] = useState(Date.now()),
    [error, fail] = useState("");
  const [current, select] = useState(""),
    [focus, setFocus] = useState("");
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
      Number(curated.has(b.id)) - Number(curated.has(a.id)) ||
      (curated.has(a.id) ? 0 : (b.created || 0) - (a.created || 0)),
  );
  const all = React.useMemo(() => items(docs, state), [docs, state]);
  const first = all.find((x) => x.d === recent[0] && x.m.title);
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
    setCourse(c);
    setReviewMode(mode);
    window.scrollTo(0, 0);
  }
  function open(d: Doc, p = state.progress[d.id]?.p || 0) {
    p = Math.min(p, d.pages.length - 1);
    select(d.id + ":" + p);
    go(6);
    update((s) => ({
      ...s,
      progress: {
        ...s.progress,
        [d.id]: {
          p,
          at: Date.now(),
          seen: [...new Set([...(s.progress[d.id]?.seen || []), p])],
        },
      },
      events: [...s.events, { type: "read", at: Date.now() }],
    }));
  }
  function jump(x: Item) {
    open(x.d, x.i);
  }
  function switchSpace(v: string) {
    window.history.replaceState(null, "", location.pathname);
    localStorage.space = v;
    if (id === v) {
      setModal("");
      return;
    }
    setId(v);
    go(0);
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
    function keys(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        setModal("search");
      }
      if (e.key === "Escape") {
        setModal("");
        setMenu(false);
      }
    }
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  }, []);
  return {
    today: plan(all, state, now),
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
        <button className="space" onClick={() => a.setModal("spaces")}>
          <GraduationCap size={20} />
          <b>
            {a.id === "demo" ? "示例学习空间" : a.space?.name || "学习空间"}
          </b>
          <ChevronsUpDown size={15} />
        </button>
        <nav>
          {nav.map(([t, I], i) => (
            <button
              key={t}
              className={a.view === i && !a.course ? "active" : ""}
              onClick={() => a.go(i)}
            >
              <I />
              {t}
              {i === 2 && <em>{a.today.length}</em>}
            </button>
          ))}
        </nav>
        <div className="courses">
          <div className="row between">
            <small>我的课程</small>
            <button title="导入课件" onClick={() => a.setModal("upload")}>
              <Plus size={17} />
            </button>
          </div>
          {a.courses.map((c, i) => (
            <button
              key={c}
              className={a.course === c ? "active" : ""}
              onClick={() => a.go(1, c)}
            >
              <i style={{ background: colors[i % 6] }} />
              {c}
            </button>
          ))}
        </div>
        <footer>
          <button onClick={() => a.go(7)}>
            <Settings />
            空间设置
          </button>
          <div className="row">
            <span className="avatar">K</span>
            <div>
              <b>Kyo</b>
              <small>
                <i />
                本地工作区
              </small>
            </div>
          </div>
        </footer>
      </aside>
      <div className="workspace">
        <header>
          <button className="mobile" onClick={() => a.setMenu(true)}>
            <Menu />
          </button>
          <button className="search" onClick={() => a.setModal("search")}>
            <Search size={18} />
            <span>搜索课件、知识点、笔记...</span>
            <kbd>⌘ K</kbd>
          </button>
          <div className="row">
            <button className="btn ai" onClick={() => a.setModal("chat")}>
              <Sparkles size={17} />
              AI 助手
            </button>
            <button
              className="btn primary"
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
              {a.view !== 0 && a.view !== 6 && (
                <h1>{a.course || titles[a.view]}</h1>
              )}
              {
                [
                  <Home />,
                  <Library />,
                  <Review />,
                  <MapView />,
                  <Notes />,
                  <Capture />,
                  <Reader />,
                  <SettingsView />,
                ][a.view]
              }
            </>
          )}
        </main>
      </div>
      {a.modal && (
        <div
          className="overlay"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) a.setModal("");
          }}
        >
          <div className={"dialog " + a.modal}>
            <div className="row between">
              <h2>
                {
                  {
                    upload: "导入资料",
                    spaces: "切换工作区",
                    add: "新建本地工作区",
                    chat: "AI 学习助手",
                    search: "搜索工作区",
                  }[a.modal]
                }
              </h2>
              <button title="关闭" onClick={() => a.setModal("")}>
                <X />
              </button>
            </div>
            {a.modal === "chat" ? (
              <Chat />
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
function Home() {
  const { recent, state, open, all, go, now, setModal } = useStudy();
  const d = recent[0],
    p = d
      ? (state.progress[d.id]?.p ??
        all.find((x) => x.d === d && x.m.title)?.i ??
        0)
      : 0,
    date = new Date(now),
    hour = date.getHours();
  const days = Array.from({ length: 7 }, (_, i) => now - (6 - i) * 86400000);
  const count = days.map(
    (t) =>
      state.events.filter((e) => day(e.at) === day(t) && e.type === "review")
        .length,
  );
  const pending = plan(all, state, now).length,
    done = count[6],
    total = pending + done;
  const dates = new Set(state.events.map((e) => day(e.at)));
  let streak = 0;
  while (dates.has(day(now - streak * 86400000))) streak++;
  return (
    <>
      <div className="row between greeting">
        <div>
          <h1>
            {hour < 5
              ? "夜深了"
              : hour < 11
                ? "早上好"
                : hour < 14
                  ? "中午好"
                  : hour < 18
                    ? "下午好"
                    : "晚上好"}
            ，Kyo <span>👋</span>
          </h1>
          <small>
            {date.toLocaleDateString("zh-CN", {
              month: "long",
              day: "numeric",
              weekday: "long",
            })}
            　·　
            {pending
              ? "今天还有 " + pending + " 张闪卡待复习"
              : "今天的复习任务已完成"}
          </small>
        </div>
        <div className="streak">
          <Flame size={18} fill="#ff973e" stroke="#ff8229" />
          连续学习 <strong>{streak}</strong> 天
        </div>
      </div>
      <div className="dashboard">
        <section className="hero">
          <Scene />
          <div className="heroText">
            <div className="row eyebrow">
              <BookOpen size={17} />
              {d
                ? state.progress[d.id]
                  ? "继续学习"
                  : "开始学习"
                : "开始学习"}
            </div>
            <h2>{d?.name || "导入第一份课件"}</h2>
            <div className="sub">
              {d
                ? d.course +
                  "　·　第 " +
                  (p + 1) +
                  " / " +
                  d.pages.length +
                  " 页"
                : "选择课件或绑定本地目录"}
            </div>
            {d && (
              <div className="row heroProgress">
                <div className="track">
                  <div style={{ width: percent(state, d) + "%" }} />
                </div>
                {percent(state, d)}%
              </div>
            )}
            <button
              className="btn primary"
              onClick={() => (d ? open(d, p) : setModal("upload"))}
            >
              {d
                ? state.progress[d.id]
                  ? "继续学习"
                  : "开始学习"
                : "导入资料"}
              <ArrowRight size={17} />
            </button>
          </div>
        </section>
        <section className="panel daily">
          <h2>今日复习</h2>
          <div className="row dailybody">
            <div
              className="ring"
              style={{
                background:
                  "conic-gradient(#5864f5 " +
                  (total ? (done / total) * 100 : 0) +
                  "%, #eef0ff 0)",
              }}
            >
              <div>
                <b>{pending}</b>
                <small>待复习</small>
              </div>
            </div>
            <div>
              <div>
                <i />
                已复习 <b>{done}</b>
              </div>
              <div>
                <i />
                待复习 <b>{pending}</b>
              </div>
            </div>
          </div>
          <button className="btn soft" onClick={() => go(2)}>
            <Layers size={17} />
            开始复习
            <ArrowRight size={16} />
          </button>
        </section>
        <section className="panel recent">
          <div className="row between">
            <h2>
              {Object.keys(state.progress).length ? "最近学习" : "推荐学习"}
            </h2>
            <button className="more" onClick={() => go(1)}>
              查看全部 <ChevronRight size={15} />
            </button>
          </div>
          <FileList docs={recent.slice(0, 4)} />
        </section>
        <section className="panel stats">
          <div className="row between">
            <h2>学习统计</h2>
            <small>近 7 天</small>
          </div>
          <div className="sum">
            <strong>{count.reduce((a, b) => a + b, 0)}</strong> 张闪卡已复习
          </div>
          <div className="chart">
            {days.map((t, i) => (
              <div key={i} title={count[i] + " 张"}>
                <div
                  style={{
                    height: (count[i] / Math.max(...count, 1)) * 90 + 2 + "px",
                  }}
                />
                <small>{"日一二三四五六"[new Date(t).getDay()]}</small>
              </div>
            ))}
          </div>
          <div className="row bottomStats">
            {[
              ["已解锁", all.filter((x) => x.seen || x.m.level).length, 3],
              ["笔记", all.filter((x) => x.m.note).length, 4],
              ["错题", all.filter(wrong).length, 4],
            ].map(([t, n, v]) => (
              <button key={t} onClick={() => go(+v, "", String(t))}>
                <b>{n}</b>
                <small>{t}</small>
              </button>
            ))}
          </div>
        </section>
      </div>
    </>
  );
}
function FileList({ docs }: { docs: Doc[] }) {
  const a = useStudy();
  return (
    <div className="files">
      {docs.map((d) => (
        <button className="file" key={d.id} onClick={() => a.open(d)}>
          <Cover n={a.courses.indexOf(d.course)} />
          <div className="info">
            <b>{d.name}</b>
            <small>
              {d.course}　·　{d.pages.length} 页
            </small>
          </div>
          <div className="progress row">
            <div className="track">
              <div style={{ width: percent(a.state, d) + "%" }} />
            </div>
            {percent(a.state, d)}%
          </div>
          <ChevronRight size={16} />
        </button>
      ))}
      {!docs.length && (
        <button className="btn soft" onClick={() => a.setModal("upload")}>
          导入资料
        </button>
      )}
    </div>
  );
}
function Library() {
  const a = useStudy();
  return (
    <section className="panel">
      <div className="row between">
        <small>{a.space?.root}</small>
        <button title="重新扫描" onClick={a.reload}>
          <RefreshCw size={17} />
        </button>
      </div>
      <FileList
        docs={a.recent.filter((d) => !a.course || a.course === d.course)}
      />
    </section>
  );
}
function SearchView() {
  const { all, jump } = useStudy(),
    [q, set] = useState("");
  const found = rank(all, q);
  return (
    <>
      <input
        autoFocus
        placeholder="输入关键词，搜索课件、字幕和笔记"
        value={q}
        onChange={(e) => set(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && found.length) jump(found[0]);
        }}
      />
      {found.slice(0, 60).map((x) => (
        <button className="result" key={x.key} onClick={() => jump(x)}>
          <b>{x.title}</b>
          <small>
            {x.d.name} · {x.stamp || "第 " + (x.i + 1) + " 页"}
          </small>
          <p>{(x.m.note || x.text).slice(0, 130)}</p>
        </button>
      ))}
      {!found.length && <p>没有匹配结果</p>}
    </>
  );
}
function Manage() {
  const a = useStudy(),
    [busy, setBusy] = useState(false),
    [err, setErr] = useState("");
  async function upload(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true);
    try {
      for (const f of Array.from(files))
        await api(
          "upload?space=" + a.id + "&name=" + encodeURIComponent(f.name),
          f,
        );
      a.go(1);
    } catch (e: any) {
      setErr(e.message);
    } finally {
      a.reload();
      setBusy(false);
    }
  }
  return (
    <>
      {err && <p className="alert">{err}</p>}
      {a.modal === "upload" ? (
        <>
          <label
            className="drop"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              upload(e.dataTransfer.files);
            }}
          >
            <CloudUpload size={34} />
            <b>{busy ? "正在导入…" : "点击选择或拖放课件到这里"}</b>
            <small>PDF、PPTX、Markdown、TXT、SRT、VTT · 单文件 ≤ 100 MB</small>
            <input
              hidden
              multiple
              type="file"
              disabled={busy}
              onChange={(e) => upload(e.target.files)}
            />
          </label>
          <p>文件将复制到 {a.space?.root}</p>
          <button className="btn soft" onClick={() => a.setModal("add")}>
            <Folder size={17} />
            绑定其他本地文件夹
          </button>
        </>
      ) : a.modal === "spaces" ? (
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
            try {
              const r = await api("spaces", Object.fromEntries(data));
              a.switchSpace(r.spaces.at(-1).id);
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
      <h3>学习助手 · {a.config.model || "本地检索"}</h3>
      <p>
        默认在本机检索课件和笔记。可以复制带出处与进度的提问，在 ChatGPT
        中粘贴。接入模型请在项目 .env 文件设置 MODEL_URL、MODEL_NAME 和可选的
        MODEL_KEY，重启服务后生效。启用模型并发送时会将相关资料和近期对话发给配置的服务。
      </p>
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
