import { createPortal } from "react-dom";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  CornerDownLeft,
  GripHorizontal,
  Maximize2,
  Minimize2,
  Pause,
  PictureInPicture2,
  Play,
  RotateCcw,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { useStudy } from "./main";
import { Pdf } from "./PdfPage";
import { MathText } from "./MathFormula";
import { stamp } from "./replay";
import {
  displayedSlide,
  fitWindow,
  studioTimeline,
  type SlideBrowse,
  type Screen,
} from "./slideTimeline";
import type { Lesson } from "./Studio";
import "./studioSlides.css";

type Mode = "inline" | "full" | "mini";
type Props = {
  lesson: Lesson;
  time: number;
  active: boolean;
  playing: boolean;
  caption?: string;
  browse: SlideBrowse;
  setBrowse: (b: SlideBrowse) => void;
  play: (time: number) => void;
  scrub: (time: number) => void;
  toggle: () => void;
  open: () => void;
  preview: (url: string, page?: number) => React.ReactNode;
  cachedPage: (page: number) => React.ReactNode;
};
const clock = (t: number) => stamp(Math.max(t, 0)).slice(0, 8);
const fit = (s: Screen) => fitWindow(s, window.innerWidth, window.innerHeight);
export function StudioSlides({
  lesson,
  time,
  active,
  playing,
  caption,
  browse,
  setBrowse,
  play,
  scrub,
  toggle,
  open,
  preview,
  cachedPage,
}: Props) {
  const a = useStudy();
  const doc = useMemo(() => {
    if (!lesson.pageKeys)
      return a.docs.find((d) => d.ext === "pdf" && d.lecture === lesson.num);
    if (!lesson.pageKeys.length) return undefined;
    const decks = new Map(a.docs.map((d) => [d.id, d]));
    const pages = lesson.pageKeys.map((key) => {
      const [id, i] = key.split(":");
      return decks.get(id)?.pages[+i];
    });
    if (!pages.every((p) => p !== undefined)) return undefined;
    return { id: lesson.docId, name: "匹配的课件", pages };
  }, [lesson, a.docs]);
  const timeline = useMemo(
    () => studioTimeline(lesson.slides, doc, lesson.sections),
    [lesson, doc],
  );
  const { index, total, original, frame, page, start, manual, matched } =
    displayedSlide(timeline, time, browse);
  const shownPage = lesson.docId && !manual && !original ? matched : page;
  const sourceKey =
    doc && shownPage
      ? (lesson.pageKeys?.[shownPage - 1] ?? doc.id + ":" + (shownPage - 1))
      : undefined;
  const source = useMemo(
    () => (sourceKey ? a.all.find((x) => x.key === sourceKey) : undefined),
    [a.all, sourceKey],
  );
  const frameUrl = frame
    ? "/api/frame?space=" + a.id + "&id=" + encodeURIComponent(frame.id)
    : "";
  const [broken, fail] = useState("");
  const [mode, change] = useState<Mode>("inline");
  const [scale, zoom] = useState(100);
  const [box, position] = useState(() =>
    fit({
      left: innerWidth - 474,
      top: innerHeight - 384,
      width: 450,
      height: 360,
    }),
  );
  const drag = useRef<{
    x: number;
    y: number;
    box: Screen;
    resize: boolean;
  } | null>(null);
  const root = useRef<HTMLDivElement>(null),
    viewport = useRef<HTMLDivElement>(null);
  const full = mode === "full",
    mini = mode === "mini";
  const actualPdf = original || (broken === frameUrl && !!source);
  const [pop, setPop] = useState<Window | null>(null);
  const pip = useRef<Window | null>(null);
  const canFloat = !!(window as Window & { documentPictureInPicture?: unknown })
    .documentPictureInPicture;
  useEffect(
    () => () => {
      pip.current?.close();
    },
    [],
  );
  useEffect(() => {
    const onResize = () => position((prev) => fit(prev));
    const onFull = () => {
      if (!document.fullscreenElement)
        change((prev) => (prev === "full" ? "inline" : prev));
    };
    window.addEventListener("resize", onResize);
    document.addEventListener("fullscreenchange", onFull);
    return () => {
      window.removeEventListener("resize", onResize);
      document.removeEventListener("fullscreenchange", onFull);
    };
  }, []);
  useLayoutEffect(() => {
    viewport.current?.scrollTo(0, 0);
  }, [index, original, lesson, mode]);
  async function detach() {
    if (!canFloat || pip.current) return;
    try {
      const api = (
        window as Window & {
          documentPictureInPicture?: {
            requestWindow: (options: {
              width: number;
              height: number;
            }) => Promise<Window>;
          };
        }
      ).documentPictureInPicture;
      const win = await api!.requestWindow({
        width: Math.round(box.width),
        height: Math.round(box.height),
      });
      if (!root.current) {
        win.close();
        return;
      }
      pip.current = win;
      win.document.title = "课堂原声";
      document
        .querySelectorAll("link[rel=stylesheet],style")
        .forEach((style) =>
          win.document.head.appendChild(style.cloneNode(true)),
        );
      win.document.body.style.cssText = "margin:0;min-width:0;overflow:hidden";
      win.addEventListener(
        "pagehide",
        () => {
          pip.current = null;
          setPop(null);
          change("inline");
        },
        { once: true },
      );
      setPop(win);
    } catch {
      /* The draggable in-page player remains available. */
    }
  }
  function setMode(next: Mode) {
    if (
      document.fullscreenElement === root.current &&
      document.fullscreenElement
    )
      void document.exitFullscreen().catch(() => {});
    if (next === "full" && root.current?.requestFullscreen)
      void root.current.requestFullscreen().catch(() => {});
    if (next !== "mini") pip.current?.close();
    change(next);
    zoom(100);
  }
  function move(to: number) {
    if (to < 0 || to >= total) return;
    setBrowse({ source: original ? "pdf" : "frames", index: to });
  }
  function resume() {
    setBrowse({ source: browse.source });
  }
  function selectSource(pdf: boolean) {
    if (pdf === original) return;
    if (!manual) {
      setBrowse({ source: pdf ? "pdf" : "frames" });
      return;
    }
    const next = pdf
      ? page
        ? page - 1
        : undefined
      : timeline.frames.findIndex((f) => f.page === page);
    setBrowse({
      source: pdf ? "pdf" : "frames",
      index: next != null && next >= 0 ? next : undefined,
    });
  }
  function begin(e: React.PointerEvent, resize: boolean) {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, box, resize };
  }
  function pointer(e: React.PointerEvent) {
    const start = drag.current;
    if (!start || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const dx = e.clientX - start.x,
      dy = e.clientY - start.y,
      b = start.box;
    position(
      fit(
        start.resize
          ? {
              ...b,
              width: Math.min(innerWidth - b.left, b.width + dx),
              height: Math.min(innerHeight - b.top, b.height + dy),
            }
          : { ...b, left: b.left + dx, top: b.top + dy },
      ),
    );
  }
  useEffect(() => {
    if (!active && mode === "inline") return;
    const host = pop || window;
    function handle(e: KeyboardEvent) {
      const el = e.target as HTMLElement;
      if (
        a.modal ||
        a.drawer ||
        e.defaultPrevented ||
        e.altKey ||
        e.ctrlKey ||
        e.metaKey ||
        e.isComposing ||
        el.closest?.(
          "input,select,textarea,audio,video,[contenteditable],dialog,[role=separator]",
        )
      )
        return;
      if (e.key === "Escape" && mode !== "inline") setMode("inline");
      else if (e.key === "ArrowLeft" || e.key === "ArrowRight")
        move(index + (e.key === "ArrowLeft" ? -1 : 1));
      else return;
      e.preventDefault();
    }
    host.addEventListener("keydown", handle);
    return () => host.removeEventListener("keydown", handle);
  });
  if (!total) return <p>本讲暂无可显示的课件或截图，可在字幕中定位原声。</p>;
  if (!active && mode === "inline") {
    const current = displayedSlide(timeline, time, { source: "frames" });
    return (
      <>
        {current.frame &&
          preview(
            "/api/frame?space=" +
              a.id +
              "&id=" +
              encodeURIComponent(current.frame.id),
            current.page,
          )}
        <button className="link-soft" onClick={open}>
          打开原声与课件
        </button>
      </>
    );
  }
  const display = (
    <div
      ref={root}
      className={"slideStage " + mode + (pop ? " detached" : "")}
      style={mini && !pop ? box : undefined}
    >
      <div
        className="slideBar"
        onPointerDown={(e) => {
          if (mini && !pop && !(e.target as Element).closest(".slideTools"))
            begin(e, false);
        }}
        onPointerMove={pointer}
        onLostPointerCapture={() => (drag.current = null)}
      >
        {mini && !pop && (
          <span className="gripMove" title="拖动小窗">
            <GripHorizontal size={18} />
          </span>
        )}
        {mini ? (
          <b>
            第 {lesson.sn} 讲 · {original ? "原课件" : "课堂画面"}
          </b>
        ) : (
          <div className="slideSwitch">
            {!!timeline.frames.length && (
              <button
                aria-pressed={!original}
                onClick={() => selectSource(false)}
              >
                课堂画面
              </button>
            )}
            {doc && (
              <button
                aria-pressed={original}
                title={doc.name}
                onClick={() => selectSource(true)}
              >
                原课件
              </button>
            )}
          </div>
        )}
        <div className="slideTools">
          {!mini && (
            <>
              <button
                title="缩小"
                disabled={scale <= 100}
                onClick={() => zoom(scale - 25)}
              >
                <ZoomOut size={16} />
              </button>
              {scale > 100 && (
                <button onClick={() => zoom(100)} title="恢复大小">
                  {scale}%
                </button>
              )}
              <button
                title="放大"
                disabled={scale >= 250}
                onClick={() => zoom(scale + 25)}
              >
                <ZoomIn size={16} />
              </button>
            </>
          )}
          {mini && canFloat && !pop && (
            <button title="独立置顶窗口" onClick={detach}>
              <Maximize2 size={15} />
              置顶
            </button>
          )}
          {!full && (
            <button
              title={mini ? "还原小窗" : "小窗播放"}
              onClick={() => {
                if (mini && !active) open();
                setMode(mini ? "inline" : "mini");
              }}
            >
              <PictureInPicture2 size={16} />
              {mini ? "还原" : "小窗"}
            </button>
          )}
          {!mini && (
            <button
              title={full ? "退出全屏" : "全屏播放"}
              onClick={() => setMode(full ? "inline" : "full")}
            >
              {full ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
              {full ? "退出全屏" : "全屏"}
            </button>
          )}
        </div>
      </div>
      <div
        ref={viewport}
        className="slideViewport"
        onDoubleClick={() => {
          if (!mini) setMode(full ? "inline" : "full");
        }}
      >
        <div
          className="slideSurface"
          style={{ width: scale + "%", height: scale + "%" }}
        >
          {actualPdf && source ? (
            source.d.ext === "pdf" ? (
              <Pdf key={source.d.id} x={source} />
            ) : (
              <article className="slideText">
                <MathText text={source.text} />
              </article>
            )
          ) : !frameUrl || frameUrl === broken ? (
            <p>这张画面暂时不可用，可翻到相邻画面。</p>
          ) : (
            <img
              key={frameUrl}
              src={frameUrl}
              alt={"第 " + (index + 1) + " 张课堂画面"}
              onError={() => fail(frameUrl)}
              draggable={false}
            />
          )}
        </div>
      </div>
      {mode === "inline" && <div className="inlineCaption">{caption}</div>}
      <div className="slideNav">
        <div className="slideTurn">
          <button
            aria-label={original ? "上一页课件" : "上一张画面"}
            disabled={!index}
            onClick={() => move(index - 1)}
          >
            <ChevronLeft size={18} />
          </button>
          <select
            aria-label={original ? "选择课件页码" : "选择课堂画面"}
            value={index}
            onChange={(e) => move(+e.target.value)}
          >
            {Array.from({ length: total }, (_, i) => (
              <option value={i} key={i}>
                {original && lesson.pageKeys
                  ? "P" +
                    (+lesson.pageKeys[i].split(":")[1] + 1) +
                    " · " +
                    doc?.pages[i].title
                  : i + 1 + " / " + total}
                {!original && !mini
                  ? " · " + clock(timeline.frames[i].time)
                  : ""}
              </option>
            ))}
          </select>
          <button
            aria-label={original ? "下一页课件" : "下一张画面"}
            disabled={index === total - 1}
            onClick={() => move(index + 1)}
          >
            <ChevronRight size={18} />
          </button>
        </div>
        {manual ? (
          <button className="slideResume" onClick={resume}>
            <CornerDownLeft size={15} />
            回到当前讲解
          </button>
        ) : (
          <button
            className="slideLive"
            title="暂停自动翻页，录音继续"
            onClick={() => move(index)}
          >
            <i />
            {original && !matched
              ? "暂无页码匹配"
              : frame && time < frame.time
                ? "首张预览"
                : original && lesson.docId
                  ? "自动匹配"
                  : "跟随播放"}
          </button>
        )}
        {manual && start != null && !mini && (
          <button
            title={"跳到 " + clock(start)}
            onClick={() => {
              resume();
              play(start);
            }}
          >
            <Play size={13} />
            从这里听
          </button>
        )}
        {!doc && page && !mini && !full && cachedPage(page)}
        {source && !mini && !full && (
          <button
            className="slideLink"
            title={source.d.name + " · 第 " + (source.i + 1) + " 页"}
            onClick={() => a.jump(source)}
          >
            <BookOpen size={15} />
            打开课件 P{source.i + 1}
          </button>
        )}
      </div>
      {mode !== "inline" && (
        <>
          {full && <div className="slideSubtitle">{caption}</div>}
          <div className="slideTransport">
            <button title={playing ? "暂停录音" : "播放录音"} onClick={toggle}>
              {playing ? <Pause size={17} /> : <Play size={17} />}
            </button>
            <button
              title="后退 10 秒"
              onClick={() => scrub(Math.max(0, time - 10000))}
            >
              <RotateCcw size={14} />
              10
            </button>
            <time>{clock(time)}</time>
            <input
              aria-label="录音进度"
              type="range"
              min={0}
              max={lesson.total}
              step={100}
              value={time}
              onChange={(e) => scrub(+e.target.value)}
            />
            {!mini && <time>{clock(lesson.total)}</time>}
          </div>
        </>
      )}
      {mini && !pop && (
        <button
          title="拖动调整小窗大小"
          className="gripResize"
          onPointerDown={(e) => begin(e, true)}
          onPointerMove={pointer}
          onLostPointerCapture={() => (drag.current = null)}
        />
      )}
    </div>
  );
  return (
    <>
      {mini && active && (
        <div className="slidePlaceholder">
          已切换到小窗播放
          <button onClick={() => setMode("inline")}>还原画面</button>
        </div>
      )}
      {mini
        ? createPortal(display, pop?.document.body || document.body)
        : display}
    </>
  );
}
