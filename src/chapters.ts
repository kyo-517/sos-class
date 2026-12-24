import { stamp, readTime, type Cue } from "./replay.ts";
import type { Doc } from "./core.ts";
export type Marker = Cue & { image?: string; ref?: string; note?: string };
export type Chapter = {
  start: string;
  stop: string;
  title: string;
  source: string;
  ref?: string;
  pageLabel?: string;
  image?: string;
  note: string;
  transcript: string;
};
export type FrameSlide = { time: number; image: string };
// Prefer a capture inside the chapter. If none was made, the previous stable
// slide most likely remained on screen while the lecturer continued talking.
export function lessonFrame(
  start: string,
  stop: string,
  slides: FrameSlide[],
): FrameSlide | undefined {
  const from = readTime(start),
    until = readTime(stop),
    ordered = slides
      .filter((slide) => slide.image && Number.isFinite(slide.time))
      .sort((a, b) => a.time - b.time);
  return (
    ordered.find((slide) => slide.time >= from && slide.time < until) ||
    ordered.filter((slide) => slide.time <= from).at(-1)
  );
}
export function attachFrames<
  T extends { start: string; stop: string; image?: string },
>(parts: T[], slides: FrameSlide[]) {
  const ordered = slides
    .filter((slide) => slide.image && Number.isFinite(slide.time))
    .sort((a, b) => a.time - b.time);
  const used = new Set<number>();
  const attached = parts.map((part) => {
    const from = readTime(part.start),
      until = readTime(part.stop);
    const exact = ordered.findIndex(
      (slide, i) => !used.has(i) && slide.time >= from && slide.time < until,
    );
    if (exact >= 0) used.add(exact);
    const image =
      part.image ||
      (exact >= 0
        ? ordered[exact].image
        : lessonFrame(part.start, part.stop, ordered)?.image);
    return { ...part, image };
  });
  return {
    parts: attached,
    extra: ordered.filter((_, i) => !used.has(i)),
  };
}
const compact = (s: string) => s.toLowerCase().replace(/\s+/g, "");
function words(s: string) {
  const set = new Set<string>();
  for (const w of s.toLowerCase().match(/[a-z][a-z0-9_]+|[\u4e00-\u9fff]+/g) ||
    []) {
    if (/^[a-z]/.test(w)) set.add(w);
    else for (let i = 1; i < w.length; i++) set.add(w.slice(i - 1, i + 1));
  }
  for (const stop of [
    "一个",
    "我们",
    "这样",
    "这个",
    "就是",
    "所以",
    "然后",
    "那个",
    "可以",
    "现在",
    "可能",
    "一下",
    "时候",
    "那么",
    "因为",
  ])
    set.delete(stop);
  return set;
}
function similarity(left: Set<string>, right: Set<string>) {
  let n = 0;
  for (const w of left) if (right.has(w)) n++;
  return n / Math.sqrt(left.size * right.size || 1);
}
// Prefer published chapter boundaries, then stable slide changes. For plain
// subtitles compare adjacent discussion windows with a minimum dwell time.
function boundaries(cues: Cue[], marks: Marker[], slides: Marker[]) {
  if (marks.length) {
    const rows = marks.map((m) => ({ ...m, source: "播放器章节" }));
    if (cues.length && cues[0].time < marks[0].time)
      rows.unshift({
        time: cues[0].time,
        text: "首个章节前的讲解",
        source: "字幕主题",
      });
    return rows;
  }
  const points: (Marker & { source: string })[] = [];
  if (!cues.length) return points;
  let start = cues[0].time;
  const add = (time: number, source: string) => {
    points.push({ time, source, text: "" });
    start = time;
  };
  add(start, "字幕主题");
  let slideIndex = 0;
  for (let i = 1; i < cues.length; i++) {
    const c = cues[i],
      len = c.time - start;
    let slide: Marker | undefined;
    while (slideIndex < slides.length && slides[slideIndex].time <= c.time)
      slide = slides[slideIndex++];
    if (slide && slide.time - start >= 40000) {
      add(slide.time, "画面切换");
      continue;
    }
    if (len < 60000) continue;
    const pause = c.time - (cues[i - 1].end ?? cues[i - 1].time);
    const shift = similarity(
      words(
        cues
          .slice(Math.max(0, i - 5), i)
          .map((c) => c.text)
          .join(" "),
      ),
      words(
        cues
          .slice(i, i + 5)
          .map((c) => c.text)
          .join(" "),
      ),
    );
    if (
      pause >= 15000 ||
      /接下来|下面来看|下一个问题|第二部分|再来看看|下一章/.test(c.text) ||
      len > 360000 ||
      (len >= 130000 && shift < 0.09)
    )
      add(c.time, "字幕主题");
  }
  return points;
}
export function chapters(
  cues: Cue[],
  marks: Marker[],
  slides: Marker[],
  docs: Doc[],
  focus: string,
  total: number,
) {
  const points = boundaries(cues, marks, slides);
  if (!points.length) return [];
  const pool = docs
    .filter(
      (d) => ["pdf", "pptx"].includes(d.ext) && (!focus || d.id === focus),
    )
    .flatMap((d) =>
      d.pages.map((p, i) => ({
        key: d.id + ":" + i,
        doc: d,
        i,
        text: compact(p.text),
        words: words(compact(p.text.slice(0, 3000))),
        title: p.title,
      })),
    );
  const index = new Map<string, number[]>();
  pool.forEach((p, i) =>
    p.words.forEach((w) => {
      if (!index.has(w)) index.set(w, []);
      index.get(w)!.push(i);
    }),
  );
  let prev: (typeof pool)[number] | undefined;
  const last = cues.at(-1);
  return points.map((p, n) => {
    const end =
      points[n + 1]?.time ??
      Math.max(
        total,
        last?.end ?? (last?.time || 0) + 3000,
        p.end || p.time + 1000,
      );
    const rows = cues.filter((c) => c.time >= p.time && c.time < end);
    const text = rows.map((c) => c.text).join(" ");
    const frame =
      slides.find((x) => x.time >= p.time && x.time < end) ??
      slides.filter((x) => x.time <= p.time && p.time - x.time < 60000).at(-1);
    const q = [p.text, frame?.text || "", text.slice(0, 600)].join(" ");
    const tokens = words(q);
    const scores = new Map<number, number>();
    for (const term of tokens) {
      const hits = index.get(term) || [];
      for (const i of hits)
        scores.set(
          i,
          (scores.get(i) || 0) + Math.log(1 + pool.length / hits.length),
        );
    }
    let best = 0,
      selected: typeof prev = undefined;
    for (const [i, score] of scores) {
      const page = pool[i];
      const exact = p.text
        .split(/[、，,]/)
        .filter((t) => t.length > 1 && page.text.includes(compact(t))).length;
      const matches = [...tokens].filter((t) => page.words.has(t)).length;
      if (
        !exact &&
        (matches < 3 ||
          matches / Math.max(1, Math.min(page.words.size, tokens.size)) < 0.045)
      )
        continue;
      const weight =
        score / Math.pow(page.words.size + 10, 0.22) +
        exact * 6 +
        (prev &&
        page.doc === prev.doc &&
        page.i >= prev.i &&
        page.i - prev.i <= 4
          ? 1.2
          : 0);
      if (weight > best) {
        best = weight;
        selected = page;
      }
    }
    if (p.ref) selected = pool.find((x) => x.key === p.ref);
    const pageLabel = selected
      ? selected.doc.name + " · 第 " + (selected.i + 1) + " 页"
      : "";
    prev = selected;
    const excerpts = rows.map((c) => c.text).filter((t) => t.length >= 6);
    const key =
      excerpts.find((t) =>
        /定义|是指|分为|注意|关键|因此|重点|考试|公式|区别/.test(t),
      ) ||
      excerpts[0] ||
      text;
    return {
      start: stamp(p.time),
      stop: stamp(end),
      title:
        p.text ||
        selected?.title ||
        key
          .replace(/^(?:同学们好|大家好|好)[，。 ]*/, "")
          .replace(/^(?:今天)?我们(?:来)?(?:学习|讲解|讨论)/, "")
          .split(/[，。！？]/)[0]
          .slice(0, 35) ||
        "第 " + (n + 1) + " 节",
      source: p.source,
      ref: selected?.key,
      pageLabel,
      image: frame?.image,
      note: p.note || key.slice(0, 320),
      transcript: text,
    };
  });
}
export function chapterText(data: Chapter[]) {
  return data
    .map(
      (c) =>
        "## " +
        c.title +
        "\n" +
        c.start.slice(0, 8) +
        " – " +
        c.stop.slice(0, 8) +
        " · " +
        c.source +
        (c.pageLabel ? " · 相关课件 " + c.pageLabel : "") +
        "\n" +
        c.note,
    )
    .join("\n\n");
}
