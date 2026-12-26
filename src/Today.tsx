import { useState, useMemo } from "react";
import {
  ArrowRight,
  BookOpen,
  CalendarDays,
  Check,
  ChevronRight,
  FileText,
  Headphones,
  History,
  Layers,
  Plus,
  RotateCcw,
  Sparkles,
  Video,
  CloudUpload,
  X,
  ChevronDown,
  Folder,
} from "lucide-react";
import { useStudy } from "./main";
import { wrong, rank, api, percent, type Doc, type Item } from "./core";
import {
  atPage,
  headings,
  isScope,
  role,
  roles,
  roleLabel,
  omitted,
  type Role,
  type Target,
} from "./exam";
import { countLabel, docFace } from "./docMeta";
import { ListenHere } from "./Studio";
import Scene from "./Scene";
import { stamp } from "./replay";
import "./today.css";

export const courseName = (name?: string) => {
  const base = name?.replace(/\s*·\s*同学分享\s*$/, "");
  return base === "OS" ? "操作系统" : base || "我的课程";
};

export function Today() {
  const a = useStudy(),
    s = a.state,
    e = s.exam || {},
    tasks = e.targets || [];
  const [expanded, expand] = useState(false);
  const find = (key?: string) => a.all.find((x) => x.key === key);
  const scope =
    a.all.find((x) => x.d.id === e.source) ||
    a.all.find((x) => isScope(role(x.d, s)));
  const papers = a.docs.filter((d) => role(d, s) === "往年题");
  const sourceChanged = !!e.source && scope?.d.created !== e.sourceTime;
  const remaining = tasks.filter((t) => !t.done);
  const visited = a.recent
    .filter((d) => s.progress[d.id])
    .map((d) => find(d.id + ":" + s.progress[d.id].p))
    .filter((x): x is Item => !!x);
  const last = s.studio?.last;
  const wrongs = a.deck.filter(
    (x) => wrong(x) && !omitted(s, x.d, x.i) && role(x.d, s) !== "仅阅读",
  );
  const weak = wrongs.find((x) => !x.m.due || x.m.due <= a.now);
  const candidate = useMemo(() => {
    const material = a.all.filter(
      (x) =>
        !omitted(s, x.d, x.i) &&
        !isScope(role(x.d, s)) &&
        role(x.d, s) !== "仅阅读",
    );
    const requirements = e.notes || scope?.text;
    const terms = requirements
      ?.split(/[，。；、\n]/)
      .filter((t) => !/(不考|除外|排除|补考|跳过)/.test(t))
      .join(" ")
      .replace(/重点|范围|考试|优先|复习|只考|掌握/g, "")
      .trim();
    const match = terms ? rank(material, terms)[0] : undefined;
    return (
      match ||
      material.find((x) => role(x.d, s) === "教材") ||
      material.find((x) => x.d.lecture === 1 && !x.d.track) ||
      material.find((x) => !x.stamp) ||
      material[0] ||
      scope ||
      a.all[0]
    );
  }, [a.all, s, scope, e.notes]);
  const next = remaining.find((t) => find(t.key));
  const recent = visited.find(
    (x) =>
      !omitted(s, x.d, x.i) &&
      role(x.d, s) !== "仅阅读" &&
      !isScope(role(x.d, s)) &&
      !tasks.some((t) => t.done && (t.key === x.key || t.practice === x.key)),
  );
  const item =
    weak ||
    recent ||
    (!sourceChanged && next ? find(next.key) : null) ||
    candidate;
  const date = new Date(a.now);
  date.setHours(0, 0, 0, 0);
  const days = e.date
    ? Math.round((+new Date(e.date + "T00:00:00") - +date) / 86400000)
    : null;
  const timeLabel =
    days === null
      ? scope || e.notes
        ? "编辑考试范围"
        : "添加考试范围"
      : days < 0
        ? "考试已结束"
        : days === 0
          ? "今天考试"
          : "距考试 " + days + " 天";
  const setup = () => a.go(8);
  const demo = a.id === "demo";
  const heading = courseName(a.space?.name);
  const scanning = a.docs.some((d) => d.scanning);
  if (!item || demo)
    return (
      <div className="dayView">
        <div className="dayTitle">
          <h1>{demo ? "准备复习哪门课？" : heading}</h1>
        </div>
        <ImportBox />
        {demo && (
          <>
            <button className="more" onClick={() => a.setModal("share")}>
              导入同学分享 <ChevronRight size={16} />
            </button>
            <button className="more" onClick={() => a.go(1)}>
              浏览示例资料 <ChevronRight size={16} />
            </button>
          </>
        )}
      </div>
    );
  const resume = recent === item;
  const play = resume && last && a.space?.studio && item.d.track === last.track;
  const isTask = next?.key === item.key && !sourceChanged;
  const go = () =>
    play
      ? a.studio({ tab: "原声", track: last.track, time: last.time })
      : a.jump(item);
  const first = weak
    ? "回顾错题"
    : play
      ? "继续回听"
      : resume
        ? "继续学习"
        : item.d.ext === "quiz"
          ? "开始自测"
          : "开始学习";
  const getTitle = (x: Item) => atPage(headings(x.d, s), x.i)?.title || x.title;
  const path = (x: Item) =>
    x.stamp ? x.stamp.slice(0, 8) : "第 " + (x.i + 1) + " 页";
  const currentTitle = getTitle(item);
  const itemFace = docFace(item.d),
    itemProgress = percent(s, item.d),
    needsStartInfo = !scope && !e.notes?.trim() && !e.date && !tasks.length;
  const pickItem = () => {
    a.select(item.key);
    a.setModal("chapters");
  };
  const nextChapter = headings(item.d, s).find(
    (h) =>
      h.title !== currentTitle &&
      (!item.d.lecture || h.i - item.i <= 8) &&
      h.i > item.i &&
      h.depth < 2 &&
      !omitted(s, item.d, h.i) &&
      !omitted(s, item.d, h.i + 1),
  );
  const goKey = (key: string) => {
    const x = find(key);
    if (x) a.jump(x);
    else a.fail("原资料已移除，请更新复习清单。");
  };
  const practice = (t: Target) => t.practice && find(t.practice);
  const math = /数学分析|计算机数学基础/.test(heading);
  const gen = () => a.setModal("generate");
  const lessons = a.docs.filter((d) => role(d, s) === "课堂回放");
  const showTasks = tasks
    .map((t, i) => ({ t, i }))
    .filter(({ t }) => expanded || !t.done)
    .slice(0, expanded ? tasks.length : 3);
  const action = (
    Icon: typeof BookOpen,
    title: string,
    sub: string,
    run: () => void,
  ) => (
    <button className="dayAction" onClick={run}>
      <Icon size={19} />
      <span>
        <b>{title}</b>
        {sub && <small>{sub}</small>}
      </span>
      <ChevronRight size={16} />
    </button>
  );
  return (
    <div className="dayView">
      <div className="dayTitle">
        <h1>{heading}</h1>
        <button onClick={setup}>
          <CalendarDays size={16} />
          {e.date ? e.date.slice(5).replace("-", " 月 ") + " 日 · " : ""}
          {timeLabel}
          <ChevronDown size={14} />
        </button>
      </div>
      {scanning && (
        <small role="status">正在识别扫描页，已识别的内容可以先读。</small>
      )}
      {needsStartInfo && (
        <section className="prepBanner" aria-label="快速开始">
          <div>
            <span>快速开始</span>
            <b>补一句考试范围或日期，首页会优先推荐更贴近考试的内容。</b>
          </div>
          <button onClick={setup}>
            补充范围与日期
            <ArrowRight size={15} />
          </button>
        </section>
      )}
      <section className="hero dayHero">
        <Scene />
        <div className="heroText">
          <div className="row eyebrow">
            <BookOpen size={16} />
            <span>
              {weak
                ? "上次没记住"
                : isTask
                  ? "复习重点 · " + (next?.weight || "下一项")
                  : play
                    ? "上次听到 " + stamp(last.time).slice(0, 8)
                    : resume
                      ? "上次学到这里"
                      : scope || e.notes
                        ? "按范围推荐"
                        : "从这里开始"}
            </span>
            <span className="typeBadge" data-kind={itemFace.key}>
              {itemFace.label}
            </span>
          </div>
          <h2 title={currentTitle}>{currentTitle}</h2>
          <div className="dayHint">
            <span className="dayHintMain">
              {isTask ? next?.detail : weak ? weak.question : path(item)}
            </span>
            <span className="dayMeta">
              {item.d.name} · {countLabel(item.d)} ·{" "}
              {itemProgress > 0 ? "已学 " + itemProgress + "%" : "尚未开始"}
              {itemFace.detail ? " · " + itemFace.detail : ""}
            </span>
          </div>
          <div className="row wrap">
            <button className="btn primary" onClick={go}>
              {first}
              <ArrowRight size={16} />
            </button>
            <button className="btn soft switchContent" onClick={pickItem}>
              切换章节或资料
              <ChevronDown size={15} />
            </button>
            {!play && <ListenHere x={item} />}
          </div>
        </div>
      </section>
      <div className="dayColumns">
        <section className="dayCard">
          <div className="row between">
            <h2>{tasks.length ? "复习清单" : "今天先做"}</h2>
            {tasks.length > 0 ? (
              <small>
                {tasks.length - remaining.length} / {tasks.length} 完成
              </small>
            ) : (
              <small>
                {
                  s.events.filter((v) => v.type === "review" && v.at >= +date)
                    .length
                }{" "}
                张已复习
              </small>
            )}
          </div>
          {sourceChanged && <p className="alert">考纲有变动，请核对清单。</p>}
          {showTasks.map(({ t, i }) => (
            <div className="task" key={i}>
              <button
                className={"tick " + (t.done ? "checked" : "")}
                role="checkbox"
                aria-checked={!!t.done}
                aria-label={t.title + " 已完成"}
                onClick={() =>
                  a.update((v) => ({
                    ...v,
                    exam: {
                      ...v.exam,
                      targets: tasks.map((old, j) =>
                        j === i ? { ...old, done: !old.done } : old,
                      ),
                    },
                  }))
                }
              >
                {t.done && <Check size={14} />}
              </button>
              <button className="taskLink" onClick={() => goKey(t.key)}>
                <b>
                  {t.title} {t.weight && <em>{t.weight}</em>}
                </b>
                <small>{t.detail}</small>
              </button>
              {practice(t) ? (
                <button className="more" onClick={() => goKey(t.practice!)}>
                  做习题
                </button>
              ) : (
                <button aria-label="去学习" onClick={() => goKey(t.key)}>
                  <ChevronRight size={17} />
                </button>
              )}
            </div>
          ))}
          {!!tasks.length && (
            <button className="more expand" onClick={() => expand(!expanded)}>
              {expanded
                ? "收起清单"
                : remaining.length
                  ? "全部 " + tasks.length + " 项"
                  : "全部完成 · 查看清单"}
              <ChevronDown size={15} />
            </button>
          )}
          {!tasks.length && (
            <>
              {wrongs.length > 0 &&
                action(
                  RotateCcw,
                  "重做 " + wrongs.length + " 道错题",
                  wrongs[0].title,
                  () => a.go(2, "", "错题"),
                )}
              {a.today.length > 0 &&
                action(
                  Layers,
                  "复习 " + a.today.length + " 张闪卡",
                  a.today[0].question,
                  () => a.go(2),
                )}
              {a.space?.studio &&
                action(
                  Headphones,
                  "听老师强调的内容",
                  "定位到原声和当时的课件",
                  () => a.studio({ tab: "原声", tag: "强调" }),
                )}
              {papers.length > 0 &&
                action(FileText, "练往年题", papers[0].name, () =>
                  a.open(papers[0]),
                )}
              {!a.today.length &&
                !a.space?.studio &&
                !papers.length &&
                !wrongs.length &&
                action(BookOpen, "选一节开始读", item.d.name, () => {
                  a.select(item.key);
                  a.setModal("chapters");
                })}
            </>
          )}
          <div className="dayFoot">
            {scope ? (
              <button onClick={() => a.jump(scope)}>
                <FileText size={15} />
                查看考纲
              </button>
            ) : (
              <button onClick={setup}>
                <Plus size={15} />
                {e.notes ? "编辑要求" : "补充范围"}
              </button>
            )}
            {a.config.model && (
              <button onClick={gen}>
                <Sparkles size={15} />
                {tasks.length ? "补充清单" : "生成复习清单"}
              </button>
            )}
          </div>
        </section>
        <section className="dayCard dayHistory">
          <div className="row between">
            <h2>{visited.length ? "最近访问" : "接着学"}</h2>
            <button className="more" onClick={() => a.go(1)}>
              全部资料 <ChevronRight size={14} />
            </button>
          </div>
          {visited.slice(0, 3).map((x) => (
            <div key={x.key}>
              {action(
                x.stamp ? Headphones : History,
                getTitle(x),
                docFace(x.d).label + " · " + x.d.name + " · " + path(x),
                () => a.jump(x),
              )}
            </div>
          ))}
          {visited.length < 3 &&
            nextChapter &&
            action(
              BookOpen,
              nextChapter.title,
              "下一节 · 第 " + (nextChapter.i + 1) + " 页",
              () => a.open(item.d, nextChapter.i),
            )}
          {tasks.length > 0 &&
            a.today.length > 0 &&
            action(Layers, "闪卡自测 · " + a.today.length + " 张", "", () =>
              a.go(2),
            )}
          {a.space?.studio ? (
            <div className="classHistory">
              {action(
                Headphones,
                last
                  ? "继续回听 · " + stamp(last.time).slice(0, 8)
                  : "课堂复习库",
                last
                  ? lessons.find((l) => l.track === last.track)?.name || ""
                  : lessons.length + " 份录音 · 逐讲笔记与自测",
                () =>
                  last
                    ? a.studio({
                        tab: "原声",
                        track: last.track,
                        time: last.time,
                      })
                    : a.studio(),
              )}
            </div>
          ) : (
            action(
              Video,
              lessons.length
                ? "课堂讲解"
                : math
                  ? "导入周四下午回放"
                  : "导入课堂讲解",
              lessons[0]?.name || (math ? "计算机数学基础" : ""),
              () => (lessons.length ? a.open(lessons[0]) : a.go(5)),
            )
          )}
        </section>
      </div>
    </div>
  );
}

type Upload = { file: File; kind: Role; done?: boolean; error?: string };
export function ImportBox() {
  const a = useStudy(),
    [batch, set] = useState<Upload[]>([]),
    [status, tell] = useState(""),
    [err, fail] = useState("");
  const [date, pick] = useState(a.state.exam?.date || ""),
    [notes, write] = useState(a.state.exam?.notes || "");
  const [course, name] = useState(""),
    [knowledgeBuild, chooseBuild] = useState<"local" | "ai" | "off">("local"),
    [spaceId, setId] = useState(a.id);
  function add(list: FileList | null) {
    if (!list || status) return;
    const incoming = Array.from(list);
    set((old) => [
      ...old,
      ...incoming
        .filter(
          (f, i) =>
            !old.some((x) => x.file.name === f.name) &&
            incoming.findIndex((x) => x.name === f.name) === i,
        )
        .map((file) => ({
          file,
          kind: role(
            { name: file.name, ext: file.name.split(".").pop() } as Doc,
            { ...a.state, exam: undefined },
          ),
        })),
    ]);
  }
  async function save() {
    if (status) return;
    let id = spaceId;
    try {
      fail("");
      tell("正在保存…");
      if (id === "demo") {
        const result = await api("spaces", {
          name:
            course.trim() ||
            batch[0]?.file.name.replace(/\.[^.]+$/, "") ||
            "我的复习",
          root: "",
        });
        id = result.spaces.at(-1).id;
        setId(id);
        localStorage.setItem("agent-build-" + id, knowledgeBuild);
      }
      const updates: Record<string, Role> = {},
        next = [...batch];
      for (const [i, row] of batch.entries()) {
        if (row.done) continue;
        const f = row.file;
        tell("正在导入 " + (i + 1) + " / " + batch.length);
        try {
          if (f.size > 100 * 1024 * 1024)
            throw Error("单个文件不能超过 100 MB");
          const { id: key } = await api(
            "upload?space=" + id + "&name=" + encodeURIComponent(f.name),
            f,
          );
          updates[key] = row.kind;
          next[i] = { ...row, done: true, error: "" };
        } catch (error: any) {
          next[i] = { ...row, error: error.message };
        }
        set([...next]);
      }
      const patch = { date, notes: notes.trim() };
      if (id === a.id)
        a.update((s) => ({
          ...s,
          exam: {
            ...s.exam,
            ...patch,
            roles: { ...s.exam?.roles, ...updates },
          },
        }));
      else {
        const s = await api("state?space=" + id);
        await api("state?space=" + id, {
          ...s,
          exam: {
            ...s.exam,
            ...patch,
            roles: { ...s.exam?.roles, ...updates },
          },
        });
      }
      if (Object.keys(updates).length) {
        tell("正在整理资料…");
        const { docs } = await api("docs?space=" + id);
        if (a.config.book)
          for (const d of docs as Doc[])
            if (
              updates[d.id] &&
              d.ext === "pdf" &&
              d.pages.some((p) => !p.text.trim() && !p.ocrDone)
            )
              await api("recognize?space=" + id, { id: d.id });
      }
      if (next.some((x) => x.error)) {
        fail("部分文件未导入。可以移除或重试，已保存的文件会保留。");
        a.reload();
        return;
      }
      if (id !== a.id) a.switchSpace(id);
      else {
        a.reload();
        a.go(0);
      }
    } catch (error: any) {
      fail(error.message);
    } finally {
      tell("");
    }
  }
  return (
    <form
      className="intake"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
      onPaste={(e) => {
        if (e.clipboardData.files.length) {
          e.preventDefault();
          add(e.clipboardData.files);
        }
      }}
    >
      {a.id === "demo" && (
        <div className="intakeLead">
          <span className="eyebrow">约 1 分钟完成</span>
          <h2>把资料交给它，马上开始第一轮复习</h2>
          <p>
            系统会自动识别课件、课本、往年题与字幕。只有考试范围没有文件，也可以先记录要求。
          </p>
          <div className="intakeSteps" aria-label="导入步骤">
            <span>
              <b>1</b> 命名课程
            </span>
            <span>
              <b>2</b> 上传资料并确认用途
            </span>
            <span>
              <b>3</b> 可选填写范围与日期
            </span>
          </div>
        </div>
      )}
      <fieldset disabled={!!status} aria-busy={!!status}>
        {a.id === "demo" && (
          <>
            <label className="intakeField">
              <span>课程名称</span>
              <input
                aria-label="课程名称"
                placeholder="例如：操作系统、数学分析"
                value={course}
                onChange={(e) => name(e.target.value)}
              />
            </label>
            <label className="intakeField agentBuildChoice">
              <span>创建后如何搭建知识库</span>
              <select
                aria-label="知识库搭建方式"
                value={knowledgeBuild}
                onChange={(e) =>
                  chooseBuild(e.target.value as "local" | "ai" | "off")
                }
              >
                <option value="local">
                  Agent 自动搭建 · 本地提取概念、公式和关系
                </option>
                <option value="ai" disabled={!a.config.model}>
                  Agent 自动搭建并整理 · 调用已配置模型
                  {!a.config.model ? "（需先接入模型）" : ""}
                </option>
                <option value="off">暂不自动搭建 · 以后手动生成</option>
              </select>
              <small>
                {knowledgeBuild === "ai"
                  ? "先离线提取，再由模型补充助记线索与前置、应用、易混关系；不会改写公式原文。"
                  : knowledgeBuild === "local"
                    ? "无需模型。扫描完成后自动整理概念、公式和本地关系。"
                    : "可随时到“知识图谱”让 Agent 搭建。"}
              </small>
            </label>
          </>
        )}
        <label
          className="drop"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            add(e.dataTransfer.files);
          }}
        >
          <CloudUpload size={27} />
          <b>拖入资料，或点击选择文件</b>
          <small>
            支持一次多选 · 自动识别用途，可随时修改 · 单个文件 ≤ 100 MB
          </small>
          <input
            multiple
            type="file"
            aria-label="选择资料文件"
            accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.md,.pptx,.docx,.vtt,.srt"
            onChange={(e) => {
              add(e.currentTarget.files);
              e.target.value = "";
            }}
          />
        </label>
        {batch.map(({ file, kind, done, error }, i) => (
          <div className="fileChoice" key={file.name}>
            <span>
              {file.name}
              {error && <small>{error}</small>}
            </span>
            {done ? (
              <Check size={17} />
            ) : (
              <>
                <select
                  aria-label={file.name + " 用途"}
                  value={kind}
                  onChange={(e) =>
                    set(
                      batch.map((x, j) =>
                        j === i ? { ...x, kind: e.target.value as Role } : x,
                      ),
                    )
                  }
                >
                  {roles.map((k) => (
                    <option key={k} value={k}>
                      {roleLabel(k)}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  aria-label={"移除 " + file.name}
                  onClick={() => set(batch.filter((_, j) => i !== j))}
                >
                  <X size={16} />
                </button>
              </>
            )}
          </div>
        ))}
        {a.id === "demo" && (
          <>
            <label className="datePick">
              官方考试日期（可选）
              <input
                type="date"
                aria-label="考试日期"
                value={date}
                onChange={(e) => pick(e.target.value)}
              />
            </label>
            <label>
              官方范围与要求（可选）
              <textarea
                rows={3}
                maxLength={2000}
                value={notes}
                onChange={(e) => write(e.target.value)}
                placeholder="可选，例如第五章 §5–6 不考，优先练计算题…"
              />
            </label>
          </>
        )}
        {err && <p className="alert">{err}</p>}
        <div className="row between wrap">
          <button
            className="more"
            type="button"
            onClick={() => a.setModal("add")}
          >
            <Folder size={16} />
            绑定文件夹
          </button>
          <button
            className="btn primary"
            disabled={
              a.id === "demo" &&
              !batch.length &&
              !notes.trim() &&
              !course.trim()
            }
          >
            {status ||
              (batch.length || !a.docs.length || a.id === "demo"
                ? "整理并开始复习"
                : "保存")}
          </button>
        </div>
      </fieldset>
    </form>
  );
}
