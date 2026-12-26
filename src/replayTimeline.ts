import { chapters } from "./chapters.ts";
import type { Doc, Item } from "./core.ts";
import { readTime } from "./replay.ts";

type Entry = { time: number; index: number };
export function timeIndex(d: Doc): Entry[] {
  return d.pages
    .flatMap((p, index) => {
      const time = p.stamp ? readTime(p.stamp) : p.atMs;
      return time != null && Number.isFinite(time) && time >= 0
        ? [{ time, index }]
        : [];
    })
    .sort((a, b) => a.time - b.time);
}

// Upper bound works for seeking backwards, large jumps and coincident cues.
export function atTime<T extends { time: number }>(
  rows: T[],
  ms: number,
): T | undefined {
  let lo = 0,
    hi = rows.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (rows[mid].time <= ms) lo = mid + 1;
    else hi = mid;
  }
  return rows[lo - 1];
}

export function lessonVisuals(d: Doc, docs: Doc[], all: Item[]) {
  const byKey = new Map(
    all.filter((x) => ["pdf", "pptx"].includes(x.d.ext)).map((x) => [x.key, x]),
  );
  const entries = timeIndex(d);
  const matches = new Map<number, Item>();
  // Reuse the caption matcher for older recordings imported before their
  // slides. Existing explicit links always take priority.
  const missing = entries.filter(({ index }) => {
    const p = d.pages[index];
    return (
      !p.image &&
      !byKey.has(p.sourceKey || "") &&
      (p.transcript?.trim().length || 0) >= 16
    );
  });
  if (missing.length && byKey.size) {
    const parts = chapters(
      missing.map(({ time, index }) => ({
        time,
        text: d.pages[index].transcript!,
      })),
      missing.map(({ time }) => ({ time, text: "" })),
      [],
      docs,
      "",
      missing.at(-1)!.time + 1,
    );
    parts.forEach((p, i) => {
      const match = byKey.get(p.ref || "");
      if (match) matches.set(missing[i].index, match);
    });
  }
  const anchors = entries.flatMap(({ time, index }) => {
    const page =
      byKey.get(d.pages[index].sourceKey || "") || matches.get(index);
    return page ? [{ time, index, page, estimated: matches.has(index) }] : [];
  });
  const frames = (d.frames || []).slice().sort((a, b) => a.time - b.time);
  return { entries, anchors, frames };
}

export function visualAt(
  d: Doc,
  timeline: ReturnType<typeof lessonVisuals>,
  index: number,
  ms: number,
) {
  const p = d.pages[index];
  const anchor = atTime(timeline.anchors, ms);
  const frame = atTime(timeline.frames, ms);
  // A newer page anchor supersedes a stale screenshot. A known future frame
  // must not be displayed just because its chapter has already started.
  const image = timeline.frames.length
    ? frame && frame.time >= (anchor?.time ?? 0)
      ? frame.image
      : undefined
    : p?.image;
  return { image, anchor };
}
