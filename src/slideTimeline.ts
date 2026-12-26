import { atTime } from "./replayTimeline.ts";
import type { Doc } from "./core.ts";

export type Frame = [number, string, number | null, string];
export type SlideBrowse = { source: "frames" | "pdf"; index?: number };
export type Screen = {
  left: number;
  top: number;
  width: number;
  height: number;
};

export function fitWindow(rect: Screen, w: number, h: number): Screen {
  const width = Math.min(w, Math.max(320, rect.width)),
    height = Math.min(h, Math.max(250, rect.height));
  return {
    width,
    height,
    left: Math.max(0, Math.min(w - width, rect.left)),
    top: Math.max(0, Math.min(h - height, rect.top)),
  };
}

export function studioTimeline(
  slides: Frame[],
  pdf: Pick<Doc, "pages"> | undefined,
  sections: [number, number, string, string[], number | null, string][],
) {
  const valid = (page: number | null): page is number =>
    page != null &&
    Number.isInteger(page) &&
    page > 0 &&
    (!pdf || !!pdf.pages[page - 1]);
  const frames = slides
    .map(([time, id, page, text]) => ({
      time,
      id,
      page: valid(page) ? page : undefined,
      text,
    }))
    .filter((f) => Number.isFinite(f.time) && f.time >= 0)
    .sort((a, b) => a.time - b.time);
  // Some cover slides have no page number. Only infer a page if both the title
  // and the body match a single page of this specific lecture's PDF.
  const compact = (s: string) => s.replace(/\s+/g, "").toLowerCase();
  if (pdf)
    for (const frame of frames) {
      if (frame.page || !frame.text) continue;
      const ocr = compact(frame.text);
      const hits = pdf.pages.flatMap((p, i) => {
        const title = compact(p.title || "");
        const lines = (p.text || "")
          .split("\n")
          .map(compact)
          .filter((s) => s.length >= 3 && s !== title && ocr.includes(s));
        return title.length >= 3 && ocr.includes(title) && lines.length
          ? [i + 1]
          : [];
      });
      if (hits.length === 1) frame.page = hits[0];
    }
  const anchors = [
    ...sections.flatMap(([time, , , , page]) =>
      valid(page) ? [{ time, page }] : [],
    ),
    ...frames.flatMap(({ time, page }) => (page ? [{ time, page }] : [])),
  ].sort((a, b) => a.time - b.time);
  return { frames, anchors, pdf };
}

export function displayedSlide(
  t: ReturnType<typeof studioTimeline>,
  time: number,
  browse: SlideBrowse,
) {
  const { frames, anchors, pdf } = t;
  const now = atTime(frames, time);
  const frameIndex = now ? frames.indexOf(now) : 0;
  const matched = atTime(anchors, time)?.page ?? frames[0]?.page;
  const original = !!pdf && (browse.source === "pdf" || !frames.length);
  const total = original ? pdf!.pages.length : frames.length;
  const automatic = original ? (matched || 1) - 1 : frameIndex;
  const index = Math.max(0, Math.min(total - 1, browse.index ?? automatic));
  const frame = original ? undefined : frames[index];
  const page = original ? index + 1 : frame?.page;
  const start = original
    ? anchors.find((a) => a.page === page)?.time
    : frame?.time;
  return {
    index,
    total,
    original,
    frame,
    page,
    start,
    matched,
    manual: browse.index != null,
  };
}
