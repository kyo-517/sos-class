import { KnowledgeReading } from "./KnowledgeReading";
import { practiceLinks } from "./practice";
import { NodeResources } from "./NodeResources";
import { mastery } from "./nodeStudy";
import { PracticeLinks } from "./PracticeLinks";
import { stamp, readTime, replayLink, replaySource } from "./replay";
import { useMemo, useLayoutEffect, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  Highlighter,
  Settings2,
  List,
  Network,
  NotebookPen,
  Pencil,
  ScanText,
  Sparkles,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { Title } from "./ExamViews";
import { MathFormula, MathText } from "./MathFormula";
import { StudyCard } from "./StudyCard";
import {
  buildKnowledgeGraph,
  enhanceKnowledgeGraph,
  explanationPrompt,
  knowledgeEdgeLabel,
  knowledgeEvidence,
  knowledgeRevision,
} from "./agent/knowledge";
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
function PageNotes({ x }: { x: Item }) {
  const a = useStudy(),
    [open, setOpen] = useState(!!x.m.note?.trim());
  return (
    <details
      className="panel pageNotes"
      open={open}
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary>
        <span className="pageNotesTitle">
          <NotebookPen size={18} />
          <b>本页笔记</b>
        </span>
        <small>
          {x.m.note?.trim()
            ? `已自动保存 · ${x.m.note.trim().length} 字`
            : `第 ${x.i + 1} 页 · 需要时展开`}
        </small>
        <ChevronDown className="pageNotesChevron" size={18} />
      </summary>
      <div className="pageNotesBody">
        <textarea
          placeholder="记下思路、疑问或老师强调的重点…"
          aria-label={`第 ${x.i + 1} 页笔记`}
          value={x.m.note || ""}
          onChange={(e) => a.mark(x.key, { note: e.target.value })}
        />
        <div className="row between pageNotesFooter">
          <small>输入后自动保存到这一页</small>
          <button className="btn soft" onClick={() => a.ask()}>
            <Sparkles size={16} />
            询问本页
          </button>
        </div>
      </div>
    </details>
  );
}
export function Reader() {
  const a = useStudy(),
    x = a.active,
    zoom = a.readerZoom,
    setZoom = a.setReaderZoom;
  const [tool, choose] = useState(""),
    [visible, toggle] = useState(true),
    [stroke, set] = useState<Stroke>();
  const page = useRef<HTMLDivElement>(null),
    viewport = useRef<HTMLDivElement>(null),
    toolbar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    set(undefined);
    viewport.current?.scrollTo({ top: 0, left: 0 });
  }, [x?.key]);
  useEffect(() => {
    const target = a.returnTo;
    if (target?.view !== 6 || !target.reader) return;
    const position = target.reader,
      returnY = target.scrollY;
    let stopped = false,
      observer: ResizeObserver | undefined;
    const timers: number[] = [];
    function place() {
      if (stopped) return;
      const el = viewport.current;
      if (el) {
        el.scrollTop = Math.min(
          position.top,
          Math.max(0, el.scrollHeight - el.clientHeight),
        );
        el.scrollLeft = Math.min(
          position.left,
          Math.max(0, el.scrollWidth - el.clientWidth),
        );
      }
      const maxWindow = Math.max(
        0,
        document.documentElement.scrollHeight - window.innerHeight,
      );
      if (returnY <= maxWindow + 1)
        window.scrollTo({ top: returnY, left: 0, behavior: "auto" });
    }
    function stop() {
      if (stopped) return;
      stopped = true;
      observer?.disconnect();
      timers.forEach((timer) => clearTimeout(timer));
      window.removeEventListener("wheel", stop);
      window.removeEventListener("pointerdown", stop);
      window.removeEventListener("keydown", stop);
    }
    place();
    [60, 180, 400, 800, 1500, 2500].forEach((delay) =>
      timers.push(
        window.setTimeout(() => {
          place();
          if (delay === 2500) stop();
        }, delay),
      ),
    );
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(place);
      if (viewport.current) observer.observe(viewport.current);
      if (page.current) observer.observe(page.current);
      observer.observe(document.body);
    }
    window.addEventListener("wheel", stop, { passive: true, once: true });
    window.addEventListener("pointerdown", stop, { passive: true, once: true });
    window.addEventListener("keydown", stop, { once: true });
    return stop;
  }, [a.returnTo?.token]);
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
  const previousPractice = a.previous?.practice;
  const fromNode =
    previousPractice?.view === 3 ? previousPractice.selected : undefined;
  const relatedNodes = useMemo(
    () =>
      x
        ? practiceLinks(a.all, a.state.agent?.knowledge?.nodes || [], {
            nodeId: fromNode,
            topic: x.title,
            question: x.question || "",
            refs: [x.key],
          }).nodes
        : [],
    [x, a.all, a.state.agent?.knowledge, fromNode],
  );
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
      <div className="reader">
        <div
          className="panel toolbar readerToolbar row"
          aria-label="阅读工具"
          ref={toolbar}
        >
          <button
            aria-label="上一页"
            disabled={!i}
            onClick={() => a.open(d, i - 1)}
          >
            <ChevronLeft />
          </button>
          <select
            className="readerPagePicker"
            aria-label="页码与页面标题"
            title="按页码或标题跳转"
            value={i}
            onChange={(e) => a.open(d, +e.target.value)}
          >
            {d.pages.map((p, n) => (
              <option value={n} key={n}>
                {n + 1} / {d.pages.length}
                {p.title ? " · " + p.title : ""}
              </option>
            ))}
          </select>
          <button
            aria-label="下一页"
            disabled={i + 1 >= d.pages.length}
            onClick={() => a.open(d, i + 1)}
          >
            <ChevronRight />
          </button>
          {["勾画", "高亮"].map((t, n) => (
            <button
              className={tool === t ? "active" : ""}
              aria-pressed={tool === t}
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
            aria-label="撤销上一笔"
            title="撤销上一笔"
            disabled={!lines.length}
            onClick={() => a.mark(x.key, { strokes: lines.slice(0, -1) })}
          >
            <Undo2 />
          </button>
          <button
            aria-label={visible ? "隐藏批注" : "显示批注"}
            title={visible ? "隐藏批注" : "显示批注"}
            aria-pressed={visible}
            onClick={() => {
              toggle(!visible);
              choose("");
            }}
          >
            {visible ? <Eye /> : <EyeOff />}
          </button>
          <div className="readerZoom" role="group" aria-label="页面缩放">
            <button
              aria-label="缩小页面"
              title="缩小页面"
              disabled={zoom <= 70}
              onClick={() => setZoom((v) => Math.max(70, v - 10))}
            >
              <ZoomOut />
            </button>
            <input
              type="range"
              min="70"
              max="180"
              step="10"
              value={zoom}
              aria-label="缩放比例"
              onChange={(e) => setZoom(+e.target.value)}
            />
            <button
              className="readerZoomReset"
              title="恢复 100%"
              onClick={() => setZoom(100)}
            >
              {zoom}%
            </button>
            <button
              aria-label="放大页面"
              title="放大页面"
              disabled={zoom >= 180}
              onClick={() => setZoom((v) => Math.min(180, v + 10))}
            >
              <ZoomIn />
            </button>
          </div>
          <button
            className="readerCardJump"
            title="直接跳到本页讲解、记忆要点和自测题"
            onClick={() => {
              const card = document.getElementById("page-study-card");
              if (!card) return;
              const reduced = window.matchMedia(
                "(prefers-reduced-motion: reduce)",
              ).matches;
              const sticky =
                (window.matchMedia("(max-width: 930px)").matches ? 64 : 76) +
                (toolbar.current?.offsetHeight || 0) +
                12;
              window.scrollTo({
                top: Math.max(
                  0,
                  card.getBoundingClientRect().top + window.scrollY - sticky,
                ),
                behavior: reduced ? "auto" : "smooth",
              });
            }}
          >
            <Sparkles />
            学习卡
          </button>
        </div>
        <div
          className="sheetViewport"
          ref={viewport}
          tabIndex={0}
          role="region"
          aria-label="课件页面，可上下滚动；使用缩放控件调整显示大小"
        >
          <div
            className="sheet"
            ref={page}
            style={
              {
                width: zoom + "%",
                "--page-scale": zoom / 100,
              } as React.CSSProperties
            }
          >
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
        <section id="page-study-card" className="panel prose studyPanel">
          <div className="row between studyPanelHead">
            <div>
              <span className="studyPanelKicker">本页考点</span>
              <h2>学习卡片</h2>
            </div>
            {d.ext === "pdf" && a.config.vision && (
              <button onClick={ocr}>
                <ScanText size={16} />
                识别文字
              </button>
            )}
          </div>
          <p className="studyPanelSource">{x.title}</p>
          <StudyCard key={x.key} x={x} />
          {(target || (source && source !== x)) && (
            <div className="studyContext embedded">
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
          <h3>关联知识</h3>
          {linked(a.all, x, a.state.links)
            .slice(0, 8)
            .map((y) => (
              <button className="tag" key={y.key} onClick={() => a.jump(y)}>
                {y.stamp ? y.stamp.slice(0, 8) + " · " : ""}
                {y.title}
              </button>
            ))}
          {relatedNodes.length ? (
            relatedNodes.map((node) => (
              <button
                className="tag"
                key={node.id}
                onClick={() => {
                  a.setFocus("knowledge:" + node.id);
                  a.go(3);
                }}
              >
                <Network size={15} />
                查看图谱 · {node.title}
              </button>
            ))
          ) : (
            <button
              className="tag"
              onClick={() => {
                a.setFocus("search:" + x.title);
                a.go(3);
              }}
            >
              <Network size={15} />
              查看图谱
            </button>
          )}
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
        <PageNotes key={"page-notes-" + x.key} x={x} />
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
    saved = a.practiceStart,
    initial = saved?.view === 2 ? saved : undefined,
    [flip, show] = useState(initial?.flip ?? false),
    [done, set] = useState<string[]>(initial?.done ?? []),
    [doc, filter] = useState(initial?.doc ?? ""),
    [pin, setPin] = useState(initial?.key),
    scope = initial?.scope;
  const scopedNode =
    scope &&
    a.state.agent?.knowledge?.nodes.find((n) => n.id === initial?.nodeId);
  const mode = a.reviewMode,
    queue = (mode === "到期复习" ? a.today : a.deck).filter(
      (x) =>
        reviewCard(x) &&
        x.answer &&
        (!scope || scope.includes(x.key)) &&
        !done.includes(x.key) &&
        (mode !== "错题" || wrong(x)) &&
        (!doc ||
          x.d.id === doc ||
          x.card?.refs.some((k) => k.startsWith(doc + ":"))),
    );
  // Opening a page updates seen status and can reorder today's queue.
  const pinned =
    pin &&
    a.deck.find((item) => item.key === pin && item.answer && reviewCard(item));
  const x = pinned || queue[0];
  useLayoutEffect(() => {
    a.practice.current = {
      view: 2,
      flip,
      done,
      doc,
      key: x?.key,
      scope,
      nodeId: scopedNode?.id,
    };
  });
  function grade(pass: boolean) {
    a.update((s) => ({
      ...s,
      marks: { ...s.marks, [x.key]: review(x.m, pass) },
      events: [
        ...s.events,
        { type: "review", at: Date.now(), fresh: !x.m.due && !x.m.wrong },
      ],
    }));
    setPin(undefined);
    show(false);
    set([...done, x.key]);
  }
  return (
    <>
      {scope ? (
        <div className="row wrap between">
          <b>{scopedNode?.title} · 专项闪卡</b>
          <button className="btn soft" onClick={a.back}>
            返回知识图谱
          </button>
        </div>
      ) : (
        <>
          <Tabs
            list={["到期复习", "全部卡片", "错题"]}
            value={mode}
            set={(v) => {
              setPin(undefined);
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
                setPin(undefined);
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
        </>
      )}
      <section className="panel flash">
        {!x ? (
          <>
            <h2>{scope ? "本知识点的闪卡已复习完" : "本轮暂无待复习卡片"}</h2>
            <button
              className="btn soft"
              onClick={() => {
                set([]);
                a.setReviewMode("全部卡片");
              }}
            >
              {scope ? "再练本知识点" : "复习全部卡片"}
            </button>
          </>
        ) : (
          <>
            <div className="row between">
              <small>
                {x.d.course}
                {x.card && " · " + x.card.angle}
              </small>
              <small>
                本轮剩余{" "}
                {queue.length +
                  Number(pinned && !queue.includes(pinned) ? 1 : 0)}{" "}
                张
              </small>
            </div>
            <div className="face" onClick={() => show(!flip)}>
              <small>{flip ? "参考答案" : "回忆概念"}</small>
              <h2>
                <MathText text={flip ? x.answer : x.question} />
              </h2>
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
            {flip && x.card?.quote && (
              <blockquote className="cardEvidence">
                课件原文 · {x.card.quote}
              </blockquote>
            )}
            <ListenHere x={a.all.find((y) => y.key === x.card?.refs[0]) || x} />
            <PracticeLinks
              key={x.key}
              folded={!flip}
              task={{
                nodeId: scopedNode?.id || x.card?.nodeId,
                topic: x.title,
                question: x.question,
                refs: x.card?.refs || [x.key],
              }}
            />
          </>
        )}
      </section>
    </>
  );
}
export function MapView() {
  const a = useStudy(),
    graph = a.state.agent?.knowledge,
    revision = knowledgeRevision(a.all),
    saved = a.practiceStart?.view === 3 ? a.practiceStart : undefined,
    [resourceTab, setResourceTab] = useState(saved?.tab || ""),
    detail = useRef<HTMLDivElement>(null),
    [showMap, setShowMap] = useState(false),
    [directory, setDirectory] = useState(false),
    manage = useRef<HTMLDialogElement>(null),
    [selected, select] = useState(
      () =>
        saved?.selected ??
        (a.focus?.startsWith("knowledge:") ? a.focus.slice(10) : ""),
    ),
    [query, queryChange] = useState(
      () =>
        saved?.query ?? (a.focus.startsWith("search:") ? a.focus.slice(7) : ""),
    ),
    [kind, kindChange] = useState(saved?.kind ?? "all"),
    [busy, wait] = useState(""),
    [error, fail] = useState(""),
    [zoom, setZoom] = useState(1),
    [pan, setPan] = useState({ x: 0, y: 0 }),
    [editingName, setEditingName] = useState(false),
    [nameDraft, setNameDraft] = useState(""),
    [webQuery, setWebQuery] = useState(""),
    [explaining, setExplaining] = useState(false),
    [explainError, setExplainError] = useState(""),
    [webRepair, setWebRepair] = useState<{
      nodeId: string;
      loading: boolean;
      candidates: any[];
      concepts: any[];
      error: string;
    }>({ nodeId: "", loading: false, candidates: [], concepts: [], error: "" }),
    drag = useRef<{ x: number; y: number; px: number; py: number } | undefined>(
      undefined,
    );
  const progress = a.state.agent?.knowledgeProgress || {};
  const stale = !!graph && graph.revision !== revision;
  const visible = (graph?.nodes || []).filter(
    (node) =>
      (kind === "all" || node.kind === kind) &&
      (!query.trim() ||
        (node.title + " " + node.summary + " " + node.keywords.join(" "))
          .toLowerCase()
          .includes(query.trim().toLowerCase())),
  );
  const node =
    visible.find((x) => x.id === selected) ||
    visible.find((x) => x.kind !== "formula") ||
    visible.find((x) => x.kind === "formula") ||
    visible[0];
  const incident = node
    ? (graph?.edges || []).filter((edge) =>
        [edge.from, edge.to].includes(node.id),
      )
    : [];
  const neighbors = incident
    .map((edge) => ({
      edge,
      node: graph?.nodes.find(
        (x) => x.id === (edge.from === node?.id ? edge.to : edge.from),
      ),
    }))
    .filter(
      (
        x,
      ): x is {
        edge: (typeof incident)[number];
        node: NonNullable<typeof node>;
      } => !!x.node,
    )
    .sort((a, b) => {
      const order = {
        formula_of: 0,
        prerequisite: 1,
        application: 2,
        confusable: 3,
        related: 4,
      };
      return order[a.edge.type] - order[b.edge.type];
    });
  const mark = node ? progress[node.id] : undefined;
  const status = mastery(mark);
  useLayoutEffect(() => {
    a.practice.current = {
      view: 3,
      selected: node?.id || "",
      query,
      kind,
      tab: resourceTab,
    };
  });
  function chooseNode(id: string) {
    if (!visible.some((x) => x.id === id)) {
      queryChange("");
      kindChange("all");
    }
    setResourceTab("");
    setDirectory(false);
    setShowMap(false);
    if (detail.current && detail.current.getBoundingClientRect().top < 60)
      requestAnimationFrame(() =>
        detail.current?.scrollIntoView({ block: "start", behavior: "smooth" }),
      );
    select(id);
    if (id) a.setFocus("knowledge:" + id);
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setEditingName(false);
    setWebQuery(
      a.state.agent?.knowledge?.nodes.find((item) => item.id === id)?.title ||
        "",
    );
    const cached = a.state.agent?.webResearchCache?.[id];
    setWebRepair({
      nodeId: id,
      loading: false,
      candidates: cached?.candidates || [],
      concepts: cached?.concepts || [],
      error: "",
    });
    setExplainError("");
  }
  const nodeText = (item: NonNullable<typeof node>) =>
    item.kind === "formula" && item.formula
      ? item.formula
          .replace(/\\[a-z]+/gi, " ")
          .replace(/[{}]/g, "")
          .slice(0, 34)
      : item.title;
  async function searchWebFormula() {
    if (!node) return;
    const query = webQuery.trim() || node.title;
    setWebRepair({
      nodeId: node.id,
      loading: true,
      candidates: [],
      concepts: [],
      error: "",
    });
    try {
      const data = await api("web-repair", {
        title: query,
        summary: node.summary,
      });
      setWebRepair({
        nodeId: node.id,
        loading: false,
        candidates: data.candidates || [],
        concepts: data.concepts || [],
        error:
          data.candidates?.length || data.concepts?.length
            ? ""
            : "没有找到匹配的公开资料，可换一个更具体的标题后重试。",
      });
      if (data.candidates?.length || data.concepts?.length)
        a.update((state) => ({
          ...state,
          agent: {
            ...state.agent,
            webResearchCache: {
              ...state.agent?.webResearchCache,
              [node.id]: {
                candidates: data.candidates || [],
                concepts: data.concepts || [],
                searchedAt: data.searchedAt || Date.now(),
              },
            },
          },
        }));
    } catch (error: any) {
      setWebRepair({
        nodeId: node.id,
        loading: false,
        candidates: [],
        concepts: [],
        error: "联网检索失败：" + error.message,
      });
    }
  }
  function saveNodeName() {
    if (!node || !nameDraft.trim()) return;
    const title = nameDraft.trim().slice(0, 80);
    a.update((state) => ({
      ...state,
      agent: {
        ...state.agent,
        knowledge: state.agent?.knowledge && {
          ...state.agent.knowledge,
          nodes: state.agent.knowledge.nodes.map((item) =>
            item.id === node.id ? { ...item, title } : item,
          ),
        },
        knowledgeNameRepairs: {
          ...state.agent?.knowledgeNameRepairs,
          [node.id]: title,
        },
      },
    }));
    setWebQuery(title);
    setEditingName(false);
  }
  async function generateFromKnowledge() {
    if (!node || explaining) return;
    const target = node;
    const evidence = knowledgeEvidence(target, a.all, a.state);
    if (!evidence.length) {
      setExplainError(
        "本机资料中没有找到足够相关的原文，无法生成有依据的解释。",
      );
      return;
    }
    setExplaining(true);
    setExplainError("");
    try {
      const { text } = await api("ask?space=" + a.id, {
        prompt: explanationPrompt(target, evidence),
        history: [],
        brief: false,
      });
      const summary = String(text || "")
        .replaceAll("**", "")
        .trim();
      if (summary.length < 18 || /资料中的可靠依据不足/.test(summary))
        throw Error("本机摘录不足以生成可靠解释");
      const evidenceKeys = evidence.map((row) => row.item.key);
      const generatedAt = Date.now();
      a.update((state) => ({
        ...state,
        agent: {
          ...state.agent,
          knowledge: state.agent?.knowledge && {
            ...state.agent.knowledge,
            nodes: state.agent.knowledge.nodes.map((item) =>
              item.id === target.id
                ? {
                    ...item,
                    summary,
                    summaryOrigin: "model-rag" as const,
                    summaryEvidence: evidenceKeys,
                    refs: [...new Set([...item.refs, ...evidenceKeys])],
                  }
                : item,
            ),
          },
          explanationRepairs: {
            version: 1 as const,
            entries: [
              ...(state.agent?.explanationRepairs?.entries || []).filter(
                (entry) => entry.nodeId !== target.id,
              ),
              {
                nodeId: target.id,
                summary,
                evidence: evidenceKeys,
                generatedAt,
              },
            ],
          },
        },
      }));
    } catch (error: any) {
      setExplainError(
        /未返回|返回文本|不足以/.test(error.message)
          ? "模型本次未返回可用解释，已保留当前内容；可稍后重试或使用联网补全。"
          : error.message,
      );
    } finally {
      setExplaining(false);
    }
  }
  function acceptWebFormula(candidate: any) {
    if (!node) return;
    const hash = [...candidate.formula].reduce(
      (value, char) =>
        (Math.imul(value, 31) + (char.codePointAt(0) || 0)) >>> 0,
      7,
    );
    const formulaId = "web-" + node.id + "-" + hash.toString(36);
    const confirmedAt = Date.now();
    a.update((state) => {
      const current = state.agent?.knowledge;
      if (!current) return state;
      const formulaNode: import("./agent/types").KnowledgeNode = {
        id: formulaId,
        kind: "formula",
        title: node.title + " · 联网修复",
        summary: candidate.explanation,
        formula: candidate.formula,
        symbols: [],
        refs: [...node.refs],
        keywords: [...node.keywords],
        external: {
          formula: candidate.formula,
          explanation: candidate.explanation,
          url: candidate.url,
          provider: candidate.provider,
          confirmedAt,
        },
      };
      const entries = [
        ...(state.agent?.formulaRepairs?.entries || []).filter(
          (entry) => entry.nodeId !== formulaId,
        ),
        {
          conceptId: node.id,
          nodeId: formulaId,
          formula: candidate.formula,
          explanation: candidate.explanation,
          url: candidate.url,
          provider: candidate.provider,
          confirmedAt,
        },
      ];
      return {
        ...state,
        agent: {
          ...state.agent,
          knowledge: {
            ...current,
            nodes: [
              ...current.nodes.filter((item) => item.id !== formulaId),
              formulaNode,
            ],
            edges: [
              ...current.edges.filter((edge) => edge.to !== formulaId),
              {
                from: node.id,
                to: formulaId,
                type: "formula_of" as const,
                label: "联网修复公式",
                refs: [...node.refs],
                source: "agent" as const,
              },
            ],
          },
          formulaRepairs: { version: 1 as const, entries },
        },
      };
    });
    removeCachedResearch(node.id, candidate, "formula");
    chooseNode(formulaId);
  }
  function acceptWebConcept(candidate: any) {
    if (!node) return;
    const parent = node;
    const hash = [...candidate.title].reduce(
      (value, char) =>
        (Math.imul(value, 31) + (char.codePointAt(0) || 0)) >>> 0,
      11,
    );
    const id = "web-concept-" + parent.id + "-" + hash.toString(36);
    const confirmedAt = Date.now();
    a.update((state) => {
      const current = state.agent?.knowledge;
      if (!current || current.nodes.some((item) => item.id === id))
        return state;
      const conceptNode: import("./agent/types").KnowledgeNode = {
        id,
        kind: /定理|法则|算法|方法/.test(candidate.title)
          ? "method"
          : "concept",
        title: candidate.title,
        summary: candidate.explanation,
        refs: [],
        keywords: [candidate.title],
        externalSource: {
          url: candidate.url,
          provider: candidate.provider,
          confirmedAt,
          relation: candidate.relation,
        },
      };
      const entries = [
        ...(state.agent?.conceptRepairs?.entries || []).filter(
          (entry) => entry.id !== id,
        ),
        {
          id,
          parentId: parent.id,
          title: candidate.title,
          explanation: candidate.explanation,
          url: candidate.url,
          provider: candidate.provider,
          relation: candidate.relation,
          confirmedAt,
        },
      ];
      return {
        ...state,
        agent: {
          ...state.agent,
          knowledge: {
            ...current,
            nodes: [...current.nodes, conceptNode],
            edges: [
              ...current.edges,
              {
                from: parent.id,
                to: id,
                type: "related" as const,
                label:
                  candidate.relation === "subtopic" ? "下级知识点" : "相关概念",
                refs: [],
                source: "agent" as const,
              },
            ],
          },
          conceptRepairs: { version: 1 as const, entries },
        },
      };
    });
    setWebRepair((old) => ({
      ...old,
      concepts: old.concepts.filter((item) => item !== candidate),
    }));
    removeCachedResearch(parent.id, candidate, "concept");
    chooseNode(id);
  }
  function removeCachedResearch(
    nodeId: string,
    candidate: any,
    type: "formula" | "concept",
  ) {
    a.update((state) => {
      const cached = state.agent?.webResearchCache?.[nodeId];
      if (!cached) return state;
      return {
        ...state,
        agent: {
          ...state.agent,
          webResearchCache: {
            ...state.agent?.webResearchCache,
            [nodeId]: {
              ...cached,
              candidates:
                type === "formula"
                  ? cached.candidates.filter((item) => item !== candidate)
                  : cached.candidates,
              concepts:
                type === "concept"
                  ? cached.concepts.filter((item) => item !== candidate)
                  : cached.concepts,
            },
          },
        },
      };
    });
  }
  function build(enhance = false) {
    if (enhance) localStorage.setItem("agent-build-" + a.id, "ai");
    else if (!localStorage.getItem("agent-build-" + a.id))
      localStorage.setItem("agent-build-" + a.id, "local");
    const local = buildKnowledgeGraph(a.all, a.state);
    a.update((s) => ({
      ...s,
      agent: { ...s.agent, knowledge: local },
    }));
    chooseNode(
      local.nodes.find((x) => x.kind === "formula")?.id ||
        local.nodes[0]?.id ||
        "",
    );
    fail("");
    if (!enhance) return;
    if (!a.config.model) {
      fail(
        "本地图谱已完成。接入模型后可选择让 Agent 补充关系与助记，不影响当前使用。",
      );
      return;
    }
    wait("Agent 正在组织知识点与关系…");
    enhanceKnowledgeGraph(
      local,
      a.all,
      async (prompt) =>
        (
          await api("ask?space=" + a.id, {
            prompt,
            history: [],
            brief: false,
            maxTokens: 8000,
          })
        ).text,
    )
      .then((enhanced) => {
        if (!enhanced.enhanced) {
          fail("本地图谱已完成并保存；模型这次没有补充新关系，可稍后重试。");
          return;
        }
        a.update((s) =>
          s.agent?.knowledge?.revision === local.revision
            ? { ...s, agent: { ...s.agent, knowledge: enhanced } }
            : s,
        );
      })
      .catch((e: any) =>
        fail(
          /未返回|返回文本|JSON|格式/.test(e.message)
            ? "本地图谱已完成并保存；模型整理本次未返回可用内容，不影响本地使用。"
            : e.message,
        ),
      )
      .finally(() => wait(""));
  }
  function remember(good: boolean) {
    if (!node) return;
    a.update((s) => ({
      ...s,
      agent: {
        ...s.agent,
        knowledgeProgress: {
          ...s.agent?.knowledgeProgress,
          [node.id]: review(progress[node.id] || {}, good, Date.now()),
        },
      },
    }));
  }
  if (!a.all.length)
    return (
      <section className="panel knowledgeEmpty">
        <Network size={30} />
        <h2>先导入课程资料</h2>
        <p>
          Agent
          会从课件、教材和课堂回放中抽取概念与公式，再组织成可点击的知识网络。
        </p>
        <button className="btn primary" onClick={() => a.setModal("upload")}>
          添加课程资料
        </button>
      </section>
    );
  if (!graph?.nodes.length)
    return (
      <section className="panel knowledgeEmpty">
        <Sparkles size={30} />
        <h2>让 Agent 搭建这门课的知识图谱</h2>
        <p>
          本地流程会从课件、教材和课堂回放中提取概念，并关联对应公式、相邻内容和共同关键词；不会编造资料里没有的公式。
        </p>
        <div className="row wrap knowledgeStart">
          <button
            className="btn primary"
            disabled={!!busy}
            onClick={() => build(false)}
          >
            先离线搭建
          </button>
          {!!a.config.model && (
            <button
              className="btn soft"
              disabled={!!busy}
              onClick={() => build(true)}
            >
              Agent 自动搭建与整理
            </button>
          )}
        </div>
        {busy && <small>{busy}</small>}
        {error && <p className="alert">{error}</p>}
      </section>
    );

  // Arrange the local neighborhood around an unobstructed center.
  // The full list remains accessible in the related topics tab.
  const around = neighbors.slice(0, 8);
  const slots = [
    [],
    [1],
    [1, 5],
    [1, 4, 6],
    [0, 2, 4, 6],
    [0, 1, 2, 4, 6],
    [0, 1, 2, 4, 5, 6],
    [0, 1, 2, 3, 4, 6, 7],
    [0, 1, 2, 3, 4, 5, 6, 7],
  ][around.length];
  const positions = slots.map((i) => {
    const [x, y] = [
      [17, 16],
      [50, 16],
      [83, 16],
      [83, 50],
      [83, 84],
      [50, 84],
      [17, 84],
      [17, 50],
    ][i];
    return { x, y };
  });
  const edgeColor = (type: string) =>
    ({
      formula_of: "#5c6ee8",
      prerequisite: "#169b82",
      application: "#df8b2d",
      confusable: "#dd6680",
      related: "#98a5bb",
    })[type] || "#98a5bb";
  return (
    <section className="knowledgePanel">
      <div className="knowledgeTop">
        <h1>知识图谱</h1>
        <small>
          {graph.nodes.filter((x) => x.kind !== "formula").length} 个知识点 ·{" "}
          {graph.nodes.filter((x) => x.kind === "formula").length} 个公式
        </small>
        <button
          className="graphManage"
          onClick={() => manage.current?.showModal()}
        >
          <Settings2 size={16} />
          管理图谱
        </button>
      </div>
      <dialog className="knowledgeDialog" aria-label="管理图谱" ref={manage}>
        <div className="dialogTitle">
          <b>管理图谱</b>
          <button aria-label="关闭" onClick={() => manage.current?.close()}>
            <X size={19} />
          </button>
        </div>
        <p>
          本地图谱从课件中提取概念和公式。重建会重新整理节点和关系，Agent
          补充的助记和推断关系会单独标记。
        </p>
        {!graph.nodes.some((item) => item.kind === "formula") && (
          <p className="knowledgeBusy">
            尚未提取到可靠的公式。可在课件阅读页编辑复习卡片，校正公式后重建图谱。
          </p>
        )}
        <div className="row wrap">
          <button
            className="btn soft"
            disabled={!!busy}
            onClick={() => {
              manage.current?.close();
              build(false);
            }}
          >
            重建本地图谱
          </button>
          {!!a.config.model && (
            <button
              className="btn primary"
              disabled={!!busy || stale}
              onClick={() => {
                manage.current?.close();
                build(true);
              }}
            >
              <Sparkles size={15} />
              {graph.enhanced ? "重新让 Agent 整理" : "让 Agent 整理关系"}
            </button>
          )}
        </div>
      </dialog>
      {stale && (
        <p className="alert">
          课件或公式校正已变化，当前图谱是旧版本，请重建。
        </p>
      )}
      {busy && <p className="knowledgeBusy">{busy}</p>}
      {error && (
        <p className={/^(?:本地|已用)/.test(error) ? "knowledgeBusy" : "alert"}>
          {error}
        </p>
      )}
      <div className="panel knowledgeWorkspace">
        <div className="knowledgeTools">
          <input
            value={query}
            onChange={(e) => queryChange(e.target.value)}
            type="search"
            aria-label="搜索概念、公式或符号"
            placeholder="搜索概念、公式或符号…"
          />
          <div className="tabs">
            {[
              ["all", "全部"],
              ["concept", "概念"],
              ["formula", "公式"],
              ["method", "方法"],
            ].map(([value, label]) => (
              <button
                key={value}
                className={kind === value ? "active" : ""}
                onClick={() => kindChange(value)}
              >
                {label}
              </button>
            ))}
          </div>

          <button
            className="directoryToggle"
            aria-expanded={directory}
            onClick={() => setDirectory(!directory)}
          >
            <List size={16} />
            目录 · {visible.length}
            <ChevronDown size={14} />
          </button>
        </div>
        {directory && (
          <div className="knowledgeDirectory">
            <div>
              {visible.map((item) => (
                <button
                  key={item.id}
                  className={item.id === node?.id ? "active" : ""}
                  onClick={() => chooseNode(item.id)}
                >
                  <i data-kind={item.kind}>
                    {item.kind === "formula"
                      ? "∑"
                      : item.kind === "method"
                        ? "M"
                        : "C"}
                  </i>
                  <span>{nodeText(item)}</span>
                </button>
              ))}
            </div>
          </div>
        )}
        {node ? (
          <div ref={detail} className="nodeWorkspace">
            <NodeResources
              key={node.id}
              node={node}
              tab={resourceTab}
              select={setResourceTab}
              heading={
                <>
                  <div className="nodeKind">
                    <small className="typeBadge" data-kind={node.kind}>
                      {node.kind === "formula"
                        ? "公式"
                        : node.kind === "method"
                          ? "方法"
                          : "知识点"}
                    </small>
                    <small className="nodeStatus" data-status={status}>
                      {status}
                    </small>
                  </div>
                  {editingName ? (
                    <div className="knowledgeNameEditor">
                      <input
                        autoFocus
                        value={nameDraft}
                        maxLength={80}
                        onChange={(event) => setNameDraft(event.target.value)}
                        onKeyDown={(event) => {
                          if (
                            event.key === "Enter" &&
                            !event.nativeEvent.isComposing
                          )
                            saveNodeName();
                          if (event.key === "Escape") setEditingName(false);
                        }}
                        placeholder="输入准确的知识点名称"
                      />
                      <button
                        className="btn primary"
                        disabled={!nameDraft.trim()}
                        onClick={saveNodeName}
                      >
                        保存
                      </button>
                      <button
                        className="btn soft"
                        onClick={() => setEditingName(false)}
                      >
                        取消
                      </button>
                    </div>
                  ) : (
                    <div className="knowledgeTitleLine">
                      <h2>{node.title}</h2>
                      <button
                        onClick={() => {
                          setNameDraft(node.title);
                          setEditingName(true);
                        }}
                      >
                        <Pencil size={13} /> 改名
                      </button>
                    </div>
                  )}
                </>
              }
              actions={
                <div className="knowledgeReview">
                  <button className="btn soft" onClick={() => remember(true)}>
                    <Check size={15} />
                    记住了
                  </button>
                  <button className="btn soft" onClick={() => remember(false)}>
                    加入错题
                  </button>
                </div>
              }
              relations={{
                count: neighbors.length,
                list: (
                  <div className="knowledgeRelations">
                    {!neighbors.length && <small>暂无关联知识点。</small>}
                    {neighbors.map(({ node: other, edge }) => (
                      <button
                        key={other.id}
                        onClick={() => chooseNode(other.id)}
                      >
                        <i style={{ background: edgeColor(edge.type) }} />
                        <span>{nodeText(other)}</span>
                        <small>
                          {knowledgeEdgeLabel(edge.type, edge.label)}
                          {edge.source === "agent" ? " · Agent整理" : ""}
                        </small>
                      </button>
                    ))}
                  </div>
                ),
              }}
            >
              <div className="mapSwitch">
                <button
                  aria-pressed={!showMap}
                  onClick={() => setShowMap(false)}
                >
                  知识讲解
                </button>
                <button aria-pressed={showMap} onClick={() => setShowMap(true)}>
                  关系图
                </button>
              </div>
              <div className="knowledgeLayout" data-map={showMap}>
                <div
                  className="knowledgeCanvas"
                  style={{ touchAction: zoom > 1 ? "none" : "pan-y" }}
                  aria-label="可缩放和拖拽的知识关系图"
                  onPointerDown={(event) => {
                    if (
                      (event.pointerType === "touch" && zoom <= 1) ||
                      (event.target as HTMLElement).closest("button")
                    )
                      return;
                    drag.current = {
                      x: event.clientX,
                      y: event.clientY,
                      px: pan.x,
                      py: pan.y,
                    };
                    event.currentTarget.setPointerCapture(event.pointerId);
                  }}
                  onPointerMove={(event) => {
                    if (!drag.current) return;
                    setPan({
                      x: drag.current.px + event.clientX - drag.current.x,
                      y: drag.current.py + event.clientY - drag.current.y,
                    });
                  }}
                  onPointerUp={() => (drag.current = undefined)}
                  onPointerCancel={() => (drag.current = undefined)}
                >
                  <div className="graphCaption">
                    <Network size={16} />
                    关系图
                  </div>
                  <div className="knowledgeZoom">
                    <button
                      aria-label="缩小关系图"
                      onClick={() => setZoom((v) => Math.max(0.65, v - 0.15))}
                    >
                      −
                    </button>
                    <span>{Math.round(zoom * 100)}%</span>
                    <button
                      aria-label="放大关系图"
                      onClick={() => setZoom((v) => Math.min(1.9, v + 0.15))}
                    >
                      ＋
                    </button>
                    <button
                      onClick={() => {
                        setZoom(1);
                        setPan({ x: 0, y: 0 });
                      }}
                    >
                      适应
                    </button>
                  </div>
                  <div
                    className="knowledgeStage"
                    style={{
                      transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                    }}
                  >
                    <svg aria-hidden="true">
                      {positions.map((pos, i) => (
                        <line
                          key={i}
                          x1="50%"
                          y1="50%"
                          x2={pos.x + "%"}
                          y2={pos.y + "%"}
                          stroke={edgeColor(neighbors[i].edge.type)}
                          strokeWidth={
                            neighbors[i].edge.source === "agent" ? 3 : 2
                          }
                          strokeDasharray={
                            neighbors[i].edge.source === "agent"
                              ? "6 5"
                              : undefined
                          }
                        />
                      ))}
                    </svg>
                    <button
                      className={
                        "knowledgeNode primary " +
                        node.kind +
                        " status-" +
                        status
                      }
                      style={{ left: "50%", top: "50%" }}
                      title={node.title}
                      onClick={() => {
                        setShowMap(false);
                        detail.current?.scrollIntoView({
                          block: "start",
                          behavior: "smooth",
                        });
                      }}
                    >
                      <small>
                        {node.kind === "formula"
                          ? "公式"
                          : node.kind === "method"
                            ? "方法"
                            : "核心概念"}{" "}
                        · {status}
                      </small>
                      <b>{nodeText(node)}</b>
                    </button>
                    {around.map(({ node: other, edge }, i) => (
                      <button
                        key={other.id}
                        className={"knowledgeNode " + other.kind + " neighbor"}
                        style={{
                          left: positions[i].x + "%",
                          top: positions[i].y + "%",
                        }}
                        title={edge.label + " · " + other.title}
                        onClick={() => chooseNode(other.id)}
                      >
                        <small>
                          {edge.label}
                          {edge.source === "agent" ? " · Agent" : ""}
                        </small>
                        <b>{nodeText(other)}</b>
                      </button>
                    ))}
                    {!neighbors.length && (
                      <span className="knowledgeIsolated">暂无相邻知识点</span>
                    )}
                  </div>
                  <span className="knowledgePanHint">
                    {neighbors.length > 8
                      ? "显示 8 个相邻节点，完整列表见下方相关知识点"
                      : "拖动空白处平移"}
                  </span>
                </div>
                <KnowledgeReading
                  node={node}
                  explain={
                    <div className="localExplainBox">
                      <div>
                        <b>还不理解？让 Agent 根据本机资料生成解释</b>
                        <small>
                          检索同课程课件、教材和相关课堂口述，再生成易懂解释；不把整份资料上传到外部网站。选中的摘录会交给你当前配置的模型分析。
                        </small>
                      </div>
                      <button
                        className="btn soft"
                        disabled={explaining}
                        onClick={generateFromKnowledge}
                      >
                        {explaining
                          ? "正在检索资料并生成…"
                          : "根据知识库生成解释"}
                      </button>
                      {explainError && <p>{explainError}</p>}
                    </div>
                  }
                  repair={
                    <div className="webRepairBox">
                      <div>
                        <b>联网补全知识点与公式</b>
                        <small>
                          搜索公开百科资料，补充下级概念、相关概念和公式；确认前不会写入图谱。
                        </small>
                      </div>
                      <label className="webQueryField">
                        <span>联网检索词</span>
                        <input
                          value={webQuery}
                          onChange={(event) => setWebQuery(event.target.value)}
                          placeholder={node.title}
                        />
                        <small>
                          节点名不准确时，可只修改这里后重新搜索，不影响节点名称。
                        </small>
                      </label>
                      <button
                        className="btn soft"
                        disabled={webRepair.loading}
                        onClick={searchWebFormula}
                      >
                        {webRepair.loading ? "正在联网检索…" : "联网补全知识点"}
                      </button>
                      {webRepair.nodeId === node.id && webRepair.error && (
                        <p>{webRepair.error}</p>
                      )}
                      {webRepair.nodeId === node.id &&
                        webRepair.concepts.map((candidate) => (
                          <article
                            key={candidate.url + candidate.title}
                            className="webConceptCandidate"
                          >
                            <b>{candidate.title}</b>
                            <span>
                              {candidate.relation === "subtopic"
                                ? "下级知识点"
                                : "相关概念"}
                            </span>
                            <p>{candidate.explanation}</p>
                            <small>
                              来源：
                              <a
                                href={candidate.url}
                                target="_blank"
                                rel="noreferrer"
                              >
                                {candidate.provider}
                              </a>
                            </small>
                            <div>
                              <button
                                className="btn primary"
                                onClick={() => acceptWebConcept(candidate)}
                              >
                                确认加入图谱
                              </button>
                              <button
                                className="btn soft"
                                onClick={() => {
                                  setWebRepair((old) => ({
                                    ...old,
                                    concepts: old.concepts.filter(
                                      (item) => item !== candidate,
                                    ),
                                  }));
                                  removeCachedResearch(
                                    node.id,
                                    candidate,
                                    "concept",
                                  );
                                }}
                              >
                                不采用
                              </button>
                            </div>
                          </article>
                        ))}
                      {webRepair.nodeId === node.id &&
                        webRepair.candidates.map((candidate) => (
                          <article key={candidate.id + candidate.formula}>
                            <MathFormula source={candidate.formula} block />
                            <code>{candidate.formula}</code>
                            <p>{candidate.explanation}</p>
                            <small>
                              来源：
                              <a
                                href={candidate.url}
                                target="_blank"
                                rel="noreferrer"
                              >
                                {candidate.provider} · {candidate.title}
                              </a>
                            </small>
                            <div>
                              <button
                                className="btn primary"
                                onClick={() => acceptWebFormula(candidate)}
                              >
                                确认采用并加入图谱
                              </button>
                              <button
                                className="btn soft"
                                onClick={() => {
                                  setWebRepair((old) => ({
                                    ...old,
                                    candidates: old.candidates.filter(
                                      (item) => item !== candidate,
                                    ),
                                  }));
                                  removeCachedResearch(
                                    node.id,
                                    candidate,
                                    "formula",
                                  );
                                }}
                              >
                                不采用
                              </button>
                            </div>
                          </article>
                        ))}
                    </div>
                  }
                />
              </div>
            </NodeResources>
          </div>
        ) : (
          <p>没有匹配的知识点，请清除搜索或切换类型。</p>
        )}
      </div>
    </section>
  );
}
