import { stamp, readTime, replayLink, replaySource } from "./replay";
import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  Highlighter,
  Network,
  Pencil,
  ScanText,
  Sparkles,
  Undo2,
  X,
} from "lucide-react";
import { Title } from "./ExamViews";
import { headings, omitted, atPage, role, isScope } from "./exam";
import { useStudy } from "./main";
import { ListenHere } from "./Studio";
import {
  api,
  linked,
  wrong,
  review,
  reviewCard,
  type Item,
  type Stroke,
} from "./core";

function Pdf({ x }: { x: Item }) {
  const a = useStudy(),
    canvas = useRef<HTMLCanvasElement>(null),
    [err, set] = useState("");
  const [doc, loaded] = useState<import("pdfjs-dist").PDFDocumentProxy>();
  useEffect(() => {
    let disposed = false,
      stop = () => {};
    async function load() {
      const pdf = await import("pdfjs-dist");
      pdf.GlobalWorkerOptions.workerSrc = (
        await import("pdfjs-dist/build/pdf.worker.min.mjs?url")
      ).default;
      if (disposed) return;
      const job = pdf.getDocument({
        url: "/api/file?space=" + a.id + "&id=" + x.d.id,
        cMapUrl: "/cmaps/",
        cMapPacked: true,
        standardFontDataUrl: "/standard_fonts/",
        wasmUrl: "/wasm/",
        disableStream: true,
        disableAutoFetch: true,
        rangeChunkSize: 262144,
      });
      stop = () => {
        void job.destroy();
      };
      const result = await job.promise;
      if (!disposed) loaded(result);
    }
    load().catch((e) => {
      if (!disposed) set(e.message);
    });
    return () => {
      disposed = true;
      stop();
    };
  }, [a.id, x.d.id]);
  useEffect(() => {
    if (!doc) return;
    let disposed = false,
      stop = () => {};
    set("");
    async function draw() {
      const page = await doc!.getPage(x.i + 1);
      if (disposed) return;
      const viewport = page.getViewport({
        scale: 1500 / page.getViewport({ scale: 1 }).width,
      });
      const el = canvas.current!;
      el.width = viewport.width;
      el.height = viewport.height;
      const task = page.render({ canvas: el, viewport });
      stop = () => {
        task.cancel();
        page.cleanup();
      };
      await task.promise;
    }
    draw().catch((e) => {
      if (!disposed) set(e.message);
    });
    return () => {
      disposed = true;
      stop();
    };
  }, [doc, x.i]);
  return err ? (
    <p>{err}</p>
  ) : (
    <canvas
      key={x.i}
      ref={canvas}
      style={{ width: "100%", display: "block" }}
    />
  );
}
export function Reader() {
  const a = useStudy(),
    x = a.active;
  const [tool, choose] = useState(""),
    [visible, toggle] = useState(true),
    [notes, show] = useState(true),
    [stroke, set] = useState<Stroke>(),
    [reveal, flip] = useState(false);
  const page = useRef<HTMLDivElement>(null);
  useEffect(() => {
    flip(false);
    set(undefined);
    const el = document.querySelector<HTMLElement>(".outline .active");
    if (el?.parentElement)
      el.parentElement.scrollTop =
        el.offsetTop - el.parentElement.offsetTop - 55;
  }, [x?.key, notes]);
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        a.modal ||
        (a.drawer && matchMedia("(max-width: 999px)").matches) ||
        !x ||
        /INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement).tagName)
      )
        return;
      const i =
        x.i + (e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0);
      if (i !== x.i && x.d.pages[i]) a.open(x.d, i);
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [a]);
  if (!x) return <p>请先导入课件</p>;
  const { d, m, i } = x,
    lines = m.strokes || [];
  const rows = headings(d, a.state),
    section = atPage(rows, i);
  const boundary =
    !omitted(a.state, d, i) && omitted(a.state, d, i + 1) && section?.i === i;
  const targets = a.state.exam?.targets || [];
  const chapter = atPage(
    rows.filter((row) => row.depth === 0),
    i,
  );
  const chapterEnd =
    rows.find((row) => row.depth === 0 && row.i > i)?.i ?? d.pages.length;
  const candidates =
    chapter && a.state.exam?.outlines?.[d.id] && !omitted(a.state, d, i)
      ? targets.filter((t) => {
          const [doc, index] = t.key.split(":");
          return doc === d.id && +index >= chapter.i && +index < chapterEnd;
        })
      : [];
  const target =
    targets.find((t) => t.key === x.key || t.practice === x.key) ||
    (candidates.length === 1 ? candidates[0] : undefined);
  const nextHeading = rows.find((row) => row.depth === 0 && row.i > i);
  const nextPart = nextHeading
    ? { i: nextHeading.i, title: nextHeading.title }
    : d.pages[i + 1]
      ? { i: i + 1, title: d.pages[i + 1].title }
      : undefined;
  const previous =
    isScope(role(d, a.state)) &&
    a.all.find((t) => t.key === a.state.trail?.[1] && t.d !== d);
  const Recording = ["mp4", "mov", "m4v"].includes(d.mediaExt || "")
    ? "video"
    : "audio";
  const source = a.all.find((t) => isScope(role(t.d, a.state)));
  const jumpKey = (k: string) => {
    const page = a.all.find((t) => t.key === k);
    if (page) a.jump(page);
  };
  async function draft() {
    try {
      const prompt =
        "根据以下课件页面设计一道有具体答案的考题并解答。只返回 JSON 对象，字段 question 和 answer 均为中文字符串。材料不足时明确说明。\n" +
        x.text.slice(0, 4500);
      const { text } = await api("ask?space=" + a.id, { prompt, history: [] });
      const card = JSON.parse(
        text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1),
      );
      if (typeof card.question !== "string" || typeof card.answer !== "string")
        throw Error("模型返回的题目格式不正确");
      a.mark(x.key, { question: card.question, answer: card.answer });
    } catch (e: any) {
      a.fail(e.message);
    }
  }
  function point(e: React.PointerEvent<SVGSVGElement>) {
    const r = e.currentTarget.getBoundingClientRect();
    return [
      ((e.clientX - r.x) / r.width) * 1000,
      ((e.clientY - r.y) / r.height) * 1000,
    ];
  }
  async function ocr() {
    const canvas = page.current?.querySelector("canvas");
    if (!canvas) return;
    try {
      const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r));
      const { text } = await api("ocr?space=" + a.id, blob);
      if (text) a.mark(x.key, { ocr: text });
      else a.fail("未识别到文字");
    } catch (e: any) {
      a.fail(e.message);
    }
  }
  return (
    <>
      <div className="row readerHead">
        <button aria-label="返回今日复习" onClick={() => a.go(0)}>
          <ArrowLeft size={21} />
        </button>
        <h2>
          <Title d={d} i={i} />
        </h2>
        {(boundary || omitted(a.state, d, i)) && (
          <small className="scopeWarning">
            {boundary ? "上方习题保留，下节不考" : "正考范围外"}
          </small>
        )}
        {previous && (
          <button className="btn soft" onClick={() => a.jump(previous)}>
            返回第 {previous.i + 1} 页
          </button>
        )}
        <ListenHere x={x} />
        {replaySource(d.room) && (
          <a
            className="btn soft"
            href={replayLink(d.room, a.cueTime ?? readTime(x.stamp || "0"))}
            title={
              d.room.endsWith(".mp4")
                ? "课程专站 · 需校园网或 VPN"
                : "学校平台 · 登录并启用 SOS Class 扩展可自动定位"
            }
            rel="noopener noreferrer"
            target="_blank"
          >
            学校回放 ·{" "}
            {stamp(a.cueTime ?? readTime(x.stamp || "0")).slice(0, 8)}
          </a>
        )}
        {(d.recording || d.compact) &&
          x.sourceKey &&
          a.state.trail?.[1] !== x.sourceKey && (
            <button className="btn soft" onClick={() => jumpKey(x.sourceKey!)}>
              相关课件
            </button>
          )}
      </div>
      {d.recording && (
        <Recording
          aria-label="老师讲解"
          style={{ width: "100%", marginBottom: 12 }}
          controls
          preload="metadata"
          key={x.key + "-" + a.cueTime}
          src={
            "/api/recording?space=" +
            a.id +
            "&id=" +
            d.id +
            "#t=" +
            (a.cueTime ?? readTime(x.stamp || "0")) / 1000
          }
        />
      )}
      <div className={"reader " + (!notes ? "wide" : "")}>
        <div>
          <div className="panel toolbar row">
            <button disabled={!i} onClick={() => a.open(d, i - 1)}>
              <ChevronLeft />
            </button>
            <select
              aria-label="页码"
              value={i}
              onChange={(e) => a.open(d, +e.target.value)}
            >
              {d.pages.map((_, n) => (
                <option value={n} key={n}>
                  {n + 1} / {d.pages.length}
                </option>
              ))}
            </select>
            <button
              disabled={i + 1 >= d.pages.length}
              onClick={() => a.open(d, i + 1)}
            >
              <ChevronRight />
            </button>
            {["勾画", "高亮"].map((t, n) => (
              <button
                className={tool === t ? "active" : ""}
                key={t}
                onClick={() => {
                  toggle(true);
                  choose(tool === t ? "" : t);
                }}
              >
                {n ? <Highlighter /> : <Pencil />}
                {t}
              </button>
            ))}
            <button
              title="撤销"
              disabled={!lines.length}
              onClick={() => a.mark(x.key, { strokes: lines.slice(0, -1) })}
            >
              <Undo2 />
            </button>
            <button
              title="显示或隐藏批注"
              onClick={() => {
                toggle(!visible);
                choose("");
              }}
            >
              {visible ? <Eye /> : <EyeOff />}
            </button>
            <button
              className={notes ? "active" : ""}
              onClick={() => show(!notes)}
            >
              笔记
            </button>
          </div>
          <div className="sheet" ref={page}>
            {d.ext === "pdf" ? (
              <Pdf key={d.id} x={x} />
            ) : /^(png|jpe?g|webp)$/.test(d.ext) ? (
              <img
                className="original"
                alt={d.name}
                src={"/api/file?space=" + a.id + "&id=" + d.id}
              />
            ) : d.ext === "lesson" ? (
              <article className="lessonPage">
                <small>{x.stamp || "课堂回放"}</small>
                <h1>{x.title}</h1>
                {x.image ? (
                  <img
                    src={"/api/frame?space=" + a.id + "&id=" + x.image}
                    alt="这一段对应的课堂课件画面"
                  />
                ) : (
                  <div className="slideMissing" role="status">
                    <EyeOff size={30} />
                    <b>这一段没有可用的课件画面</b>
                    <p>
                      当时可能没有切页，或自动截取没有找到清晰稳定的画面。
                      课堂文字稿保留在下方，也可以直接回听原声。
                    </p>
                  </div>
                )}
              </article>
            ) : (
              <article>
                <small>{x.stamp || d.course}</small>
                <h1>{x.title}</h1>
                {x.text.startsWith(x.title + "\n")
                  ? x.text.slice(x.title.length + 1)
                  : x.text || "未读取到文字，请将图片课件导出为 PDF。"}
              </article>
            )}
            {visible && (
              <svg
                viewBox="0 0 1000 1000"
                preserveAspectRatio="none"
                style={{ pointerEvents: tool ? "auto" : "none" }}
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  set({
                    color: tool === "高亮" ? "#ffdf00" : "#ef4658",
                    width: tool === "高亮" ? 20 : 3,
                    points: [point(e)],
                  });
                }}
                onPointerMove={(e) => {
                  if (stroke)
                    set({ ...stroke, points: [...stroke.points, point(e)] });
                }}
                onPointerCancel={() => set(undefined)}
                onPointerUp={() => {
                  if (stroke) a.mark(x.key, { strokes: [...lines, stroke] });
                  set(undefined);
                }}
              >
                {[...lines, ...(stroke ? [stroke] : [])].map((l, i) => (
                  <polyline
                    key={i}
                    stroke={l.color}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    fill="none"
                    opacity={l.width > 5 ? 0.38 : 1}
                    strokeWidth={l.width}
                    points={l.points.map((p) => p.join(",")).join(" ")}
                  />
                ))}
              </svg>
            )}
          </div>
          {d.ext === "lesson" && x.transcript && (
            <details
              className="panel transcript"
              key={"transcript-" + x.key}
              open={!x.image}
            >
              <summary>课堂文字稿 · 自动转写</summary>
              <p>{x.transcript}</p>
            </details>
          )}
          <section className="panel prose">
            <div className="row between">
              <h2>本页考点</h2>
              {d.ext === "pdf" && a.config.vision && (
                <button onClick={ocr}>
                  <ScanText size={16} />
                  识别文字
                </button>
              )}
            </div>
            <p>{x.title}</p>
            {x.formula.map((f) => (
              <code key={f}>{f}</code>
            ))}
            {m.ocr && <p>{m.ocr}</p>}
            <h3>可能考题</h3>
            {a.config.model && (
              <button className="btn soft" onClick={draft}>
                发送本页给模型并替换考题
              </button>
            )}
            <p>{x.question}</p>
            <div className="row wrap">
              <button className="btn soft" onClick={() => flip(!reveal)}>
                {reveal ? "收起答案" : "查看答案"}
              </button>
              <button
                className="btn"
                onClick={() => {
                  a.mark(x.key, review(m, false));
                  flip(true);
                }}
              >
                {wrong(x) ? "已加入错题" : "加入错题"}
              </button>
            </div>
            {reveal && (
              <p>{x.answer || "暂无答案，请先识别文字或编辑卡片。"}</p>
            )}
            <details key={x.key}>
              <summary>编辑复习卡片</summary>
              <input
                aria-label="概念"
                value={m.title ?? x.title}
                onChange={(e) => a.mark(x.key, { title: e.target.value })}
              />
              <input
                value={m.question ?? x.question}
                onChange={(e) => a.mark(x.key, { question: e.target.value })}
              />
              <textarea
                value={m.answer ?? x.answer}
                onChange={(e) => a.mark(x.key, { answer: e.target.value })}
              />
            </details>
            <h3>关联知识</h3>
            {linked(a.all, x, a.state.links)
              .slice(0, 8)
              .map((y) => (
                <button className="tag" key={y.key} onClick={() => a.jump(y)}>
                  {y.stamp ? y.stamp.slice(0, 8) + " · " : ""}
                  {y.title}
                </button>
              ))}
            <button
              className="tag"
              onClick={() => {
                a.setFocus(x.key);
                a.go(3);
              }}
            >
              <Network size={15} />
              查看图谱
            </button>
            <div className="pageNext">
              {nextPart ? (
                <>
                  <div>
                    <small>继续往后学</small>
                    <b>{nextPart.title}</b>
                  </div>
                  <button
                    className="btn primary"
                    onClick={() => a.open(d, nextPart.i)}
                  >
                    下一部分
                    <ArrowRight size={16} />
                  </button>
                </>
              ) : (
                <>
                  <div>
                    <small>已到这份资料的末尾</small>
                    <b>回到今日复习，查看下一个建议</b>
                  </div>
                  <button className="btn soft" onClick={() => a.go(0)}>
                    返回今日复习
                  </button>
                </>
              )}
            </div>
          </section>
        </div>
        {notes && (
          <section className="panel notes">
            {(target || (source && source !== x)) && (
              <div className="studyContext">
                {target && (
                  <>
                    <b>
                      {target.title}　{target.weight}
                    </b>
                    <p>{target.detail}</p>
                  </>
                )}
                <div className="row wrap">
                  {target?.practice && (
                    <button
                      className="more"
                      onClick={() =>
                        jumpKey(
                          x.key === target.practice
                            ? target.key
                            : target.practice!,
                        )
                      }
                    >
                      {x.key === target.practice ? "回到知识点" : "做习题"}
                    </button>
                  )}
                  {source && source !== x && (
                    <button className="more" onClick={() => a.jump(source)}>
                      查看考纲
                    </button>
                  )}
                </div>
              </div>
            )}
            <h2>随堂笔记</h2>
            <p>第 {i + 1} 页 · 自动保存</p>
            <textarea
              placeholder="记下思路、疑问或老师强调的重点…"
              value={m.note || ""}
              onChange={(e) => a.mark(x.key, { note: e.target.value })}
            />
            <button className="btn soft" onClick={() => a.ask()}>
              <Sparkles size={16} />
              询问本页
            </button>
            <h3>章节目录</h3>
            <div className="outline">
              {headings(d, a.state).map(({ i: j, title }, index) => (
                <button
                  key={index}
                  onClick={() => a.open(d, j)}
                  className={section?.i === j ? "active" : ""}
                >
                  {j + 1}　{title}
                </button>
              ))}
            </div>
          </section>
        )}
      </div>
    </>
  );
}
function Tabs({
  list,
  value,
  set,
}: {
  list: string[];
  value: string;
  set: (s: string) => void;
}) {
  return (
    <div className="row tabs">
      {list.map((t) => (
        <button
          className={value === t ? "active" : ""}
          key={t}
          onClick={() => set(t)}
        >
          {t}
        </button>
      ))}
    </div>
  );
}
export function Review() {
  const a = useStudy(),
    [flip, show] = useState(false),
    [done, set] = useState<string[]>([]);
  const [doc, filter] = useState("");
  const mode = a.reviewMode,
    queue = (mode === "到期复习" ? a.today : a.all).filter(
      (x) =>
        reviewCard(x) &&
        x.answer &&
        !done.includes(x.key) &&
        (mode !== "错题" || wrong(x)) &&
        (!doc || x.d.id === doc),
    );
  const x = queue[0];
  function grade(pass: boolean) {
    a.update((s) => ({
      ...s,
      marks: { ...s.marks, [x.key]: review(x.m, pass) },
      events: [
        ...s.events,
        { type: "review", at: Date.now(), fresh: !x.m.due && !x.m.wrong },
      ],
    }));
    show(false);
    set([...done, x.key]);
  }
  return (
    <>
      <Tabs
        list={["到期复习", "全部卡片", "错题"]}
        value={mode}
        set={(v) => {
          show(false);
          set([]);
          a.setReviewMode(v);
        }}
      />
      <div className="row wrap between">
        <select
          value={doc}
          onChange={(e) => {
            filter(e.target.value);
            show(false);
            set([]);
          }}
        >
          <option value="">所有课件</option>
          {a.docs.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
        <small>
          每日新增最多 {a.state.studio?.goal ?? 12} 张 ·
          优先复习到期卡和已读内容 · 字幕与逐字稿不自动生成闪卡
        </small>
      </div>
      <section className="panel flash">
        {!x ? (
          <>
            <h2>本轮暂无待复习卡片</h2>
            <button
              className="btn soft"
              onClick={() => {
                set([]);
                a.setReviewMode("全部卡片");
              }}
            >
              复习全部卡片
            </button>
          </>
        ) : (
          <>
            <div className="row between">
              <small>{x.d.course}</small>
              <small>本轮剩余 {queue.length} 张</small>
            </div>
            <div className="face" onClick={() => show(!flip)}>
              <small>{flip ? "参考答案" : "回忆概念"}</small>
              <h2>{flip ? x.answer : x.question}</h2>
            </div>
            {flip ? (
              <div className="row center">
                <button className="btn" onClick={() => grade(false)}>
                  <X size={15} />
                  没记住 · 10 分钟
                </button>
                <button className="btn primary" onClick={() => grade(true)}>
                  <Check size={15} />
                  记住了 · {[1, 3, 7, 14, 30][Math.min(x.m.level || 0, 4)]} 天
                </button>
              </div>
            ) : (
              <button className="btn primary" onClick={() => show(true)}>
                翻转卡片
              </button>
            )}
            <ListenHere x={x} />
            <button className="source" onClick={() => a.jump(x)}>
              {x.d.name} · {x.stamp || "第 " + (x.i + 1) + " 页"}{" "}
              <ArrowRight size={15} />
            </button>
          </>
        )}
      </section>
    </>
  );
}
export function Notes() {
  const a = useStudy(),
    [tab, set] = useState(a.reviewMode === "错题" ? "错题" : "笔记");
  const list = a.all.filter((x) =>
    tab === "错题" ? wrong(x) : tab === "勾画" ? x.m.strokes?.length : x.m.note,
  );
  return (
    <>
      <Tabs list={["笔记", "错题", "勾画"]} value={tab} set={set} />
      <section className="panel">
        {tab === "错题" && !!list.length && (
          <button className="btn soft" onClick={() => a.go(2, "", "错题")}>
            复习错题
          </button>
        )}
        {list.map((x) => (
          <button className="result" key={x.key} onClick={() => a.jump(x)}>
            <b>{x.title}</b>
            <small>
              {x.d.name} · 第 {x.i + 1} 页
            </small>
            <p>
              {tab === "错题"
                ? x.question + " · 累计错误 " + x.m.wrong + " 次"
                : tab === "笔记"
                  ? x.m.note
                  : x.m.strokes?.length + " 处勾画"}
            </p>
          </button>
        ))}
        {!list.length && <p>暂无{tab}，阅读或复习后会自动汇总到这里。</p>}
      </section>
    </>
  );
}
export function MapView() {
  const a = useStudy(),
    x =
      a.all.find((t) => t.key === a.focus) ||
      a.all.find(
        (t) => t.m.title && t.d === a.active?.d && !a.state.progress[t.d.id],
      ) ||
      a.active,
    [target, set] = useState(""),
    [offset, move] = useState(0);
  if (!x) return <p>请先导入课件。</p>;
  const adjacent = linked(a.all, x, a.state.links);
  const group = adjacent.slice(offset, offset + 8);
  const select = (key: string) => {
    a.setFocus(key);
    set("");
    move(0);
  };
  return (
    <section className="panel">
      <div className="row between wrap">
        <select value={x.key} onChange={(e) => select(e.target.value)}>
          {a.all.map((y) => (
            <option key={y.key} value={y.key}>
              {y.d.name} / {y.title}
            </option>
          ))}
        </select>
        <small>
          已解锁 {a.all.filter((y) => y.seen || y.m.level).length} /{" "}
          {a.all.length} · 点击相邻概念展开
        </small>
      </div>
      <div className="graph">
        {group.map((y, i) => {
          const rad = (i * 2 * Math.PI) / group.length,
            xx = 50 + 36 * Math.cos(rad),
            yy = 50 + 39 * Math.sin(rad);
          return (
            <div key={y.key}>
              <svg>
                <line
                  x1="50%"
                  y1="50%"
                  x2={xx + "%"}
                  y2={yy + "%"}
                  stroke="#acb9f9"
                  strokeWidth={2}
                />
              </svg>
              <button
                title={y.title}
                style={{ left: xx + "%", top: yy + "%" }}
                className={y.seen || y.m.level ? "unlocked" : ""}
                onClick={() => select(y.key)}
              >
                {y.title}
              </button>
            </div>
          );
        })}
        <button className="primary" onClick={() => a.jump(x)}>
          {x.title}
        </button>
      </div>
      {adjacent.length > 8 && (
        <button
          onClick={() => move(offset + 8 >= adjacent.length ? 0 : offset + 8)}
        >
          下一组关联
        </button>
      )}
      <h2>{x.title}</h2>
      <p>{x.answer}</p>
      <button className="source" onClick={() => a.jump(x)}>
        {x.d.name} · 第 {x.i + 1} 页 →
      </button>
      <div className="row wrap">
        <select value={target} onChange={(e) => set(e.target.value)}>
          <option value="">选择要关联的概念</option>
          {a.all
            .filter((y) => y.key !== x.key && !adjacent.includes(y))
            .map((y) => (
              <option key={y.key} value={y.key}>
                {y.d.name} / {y.title}
              </option>
            ))}
        </select>
        <button
          className="btn soft"
          disabled={!target}
          onClick={() => {
            a.update((s) => ({ ...s, links: [...s.links, [x.key, target]] }));
            set("");
          }}
        >
          建立双向链接
        </button>
      </div>
      {a.state.links
        .filter((l) => l.includes(x.key))
        .map((l) => (
          <button
            key={l.join()}
            className="tag"
            onClick={() =>
              a.update((s) => ({ ...s, links: s.links.filter((p) => p !== l) }))
            }
          >
            移除与{" "}
            {a.all.find((y) => y.key === l.find((k) => k !== x.key))?.title}{" "}
            的链接 ×
          </button>
        ))}
    </section>
  );
}
