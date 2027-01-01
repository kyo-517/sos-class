import { createPortal } from "react-dom";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  CornerDownLeft,
  GripHorizontal,
  Maximize2,
  PictureInPicture2,
  Play,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { usePlayback } from "./Playback";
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

type Props = {
  lesson: Lesson;
  time: number;
  active: boolean;
  media: React.RefObject<HTMLAudioElement | null>;
  caption?: string;
  browse: SlideBrowse;
  setBrowse: (b: SlideBrowse) => void;
  play: (time: number) => void;
  scrub: (time: number) => void;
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
  media,
  caption,
  browse,
  setBrowse,
  play,
  scrub,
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
  const [mini, setMini] = useState(false);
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
  const viewport = useRef<HTMLDivElement>(null);
  const actualPdf = original || (broken === frameUrl && !!source);
  const [pop, setPop] = useState<Window | null>(null);
  const pip = useRef<Window | null>(null);
  const player = usePlayback({
    media,
    source: lesson.n,
    enabled: active || mini,
    screen: !!total && active && !mini,
    zoomed: scale > 100,
    pop,
    duration: lesson.total,
    seek: scrub,
    turn: total ? (delta) => move(index + delta) : undefined,
    closeMini: mini ? restore : undefined,
  });
  const { root, full } = player;
  const mode = full ? "full" : mini ? "mini" : "inline";
  function restore() {
    pip.current?.close();
    setMini(false);
  }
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
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
    };
  }, []);
  useLayoutEffect(() => {
    viewport.current?.scrollTo(0, 0);
  }, [index, original, lesson, mode]);
  useLayoutEffect(() => zoom(100), [mode]);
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
          setMini(false);
        },
        { once: true },
      );
      setPop(win);
    } catch {
      /* The draggable in-page player remains available. */
    }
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
  if (!total)
    return (
      <>
        <p>本讲暂无可显示的课件或截图，可在字幕中定位原声。</p>
        {active && player.bar}
      </>
    );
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
      onClick={(e) => {
        if (e.detail)
          (e.target as Element)
            .closest<HTMLButtonElement>(".slideBar button,.slideNav button")
            ?.blur();
      }}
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
                if (mini) restore();
                else setMini(true);
              }}
            >
              <PictureInPicture2 size={16} />
              {mini ? "还原" : "小窗"}
            </button>
          )}
        </div>
      </div>
      <div className="playScreen">
        <div ref={viewport} className="slideViewport" {...player.surface}>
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
        {player.indicator}
      </div>
      {mode === "inline" && <div className="inlineCaption">{caption}</div>}
      {full && <div className="slideSubtitle">{caption}</div>}
      {!full && player.bar}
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
      {full && player.bar}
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
          <button onClick={restore}>还原画面</button>
        </div>
      )}
      {mini
        ? createPortal(display, pop?.document.body || document.body)
        : display}
    </>
  );
}
