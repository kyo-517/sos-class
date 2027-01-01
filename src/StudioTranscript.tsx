import { memo, useLayoutEffect, useMemo, useRef, useState } from "react";
import { LocateFixed } from "lucide-react";
import { stamp } from "./replay";

type Caption = { time: number; text: string };

const Line = memo(function Line({
  row,
  active,
}: {
  row: Caption;
  active: boolean;
}) {
  return (
    <button
      className={active ? "spoken" : ""}
      aria-current={active ? "true" : undefined}
      data-time={row.time}
    >
      <time>{stamp(row.time).slice(0, 8)}</time>
      {row.text || "无字幕，可回听核对"}
    </button>
  );
});
export function StudioTranscript({
  rows,
  index,
  speaking = true,
  play,
}: {
  rows: Caption[];
  index: number;
  speaking?: boolean;
  play: (ms: number) => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  const [auto, follow] = useState(true);
  const lines = useMemo(
    () =>
      rows.map((row, i) => (
        <Line key={i} row={row} active={speaking && index === i} />
      )),
    [rows, speaking, index],
  );
  useLayoutEffect(() => {
    const el = list.current,
      current = el?.children[Math.max(0, index)] as HTMLElement;
    if (!auto || !el || !current) return;
    function center() {
      if (el && current)
        el.scrollTop =
          current.offsetTop - (el.clientHeight - current.offsetHeight) * 0.36;
    }
    center();
    const resize = new ResizeObserver(center);
    resize.observe(el);
    return () => resize.disconnect();
  }, [auto, index, rows]);
  return (
    <>
      <div className="studioCaptionHead">
        <b>课堂字幕</b>
        <button
          className={auto ? "" : "resumeLine"}
          onClick={() => follow(!auto)}
        >
          <LocateFixed size={14} />
          {auto ? "正在跟随" : "回到当前字幕"}
        </button>
      </div>
      <div
        className="studioCaptionList"
        ref={list}
        onWheel={() => follow(false)}
        onTouchMove={() => follow(false)}
        onPointerDown={(e) => {
          if (e.target === e.currentTarget) follow(false);
        }}
        onKeyDown={(e) => {
          if (
            [
              "PageUp",
              "PageDown",
              "Home",
              "End",
              "ArrowDown",
              "ArrowUp",
            ].includes(e.key)
          )
            follow(false);
        }}
        onClick={(e) => {
          const button = (e.target as HTMLElement).closest("button");
          if (e.detail) button?.blur();
          const value = button?.dataset.time;
          if (value != null) {
            follow(true);
            play(+value);
          }
        }}
      >
        {lines}
      </div>
    </>
  );
}
