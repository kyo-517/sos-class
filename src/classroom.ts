import type { Doc } from "./core.ts";
import type { Lesson } from "./Studio.tsx";
import { chapters } from "./chapters.ts";
import { readTime, type Cue } from "./replay.ts";
import { atTime, captionLines } from "./replayTimeline.ts";

// Keep bookmarks stable when older recordings arrive later. Server document
// IDs are hex digests. Reserve the small track numbers for prepared courses.
export function classroomDoc(d: Doc): Doc {
  if (
    d.track ||
    d.ext !== "lesson" ||
    d.preview ||
    !d.base ||
    !d.recording ||
    !d.subtitled ||
    !d.pages.length ||
    !/^[a-f0-9]{12,}$/i.test(d.id)
  )
    return d;
  return { ...d, track: 2 ** 48 + parseInt(d.id.slice(0, 12), 16) };
}

type Details = {
  cues: Cue[];
  total?: number;
  slides?: (Cue & { image?: string })[];
};

export function classroomLesson(
  d: Doc,
  details: Details,
  docs: Doc[],
  number: number,
): Lesson {
  const lines = captionLines(details.cues);
  if (!lines.length || !d.track) throw Error("没有可用的时间字幕");
  const last = lines.at(-1)!;
  const total = Math.max(
    details.total || 0,
    last.end || last.time + 1000,
    readTime(d.pages.at(-1)?.endStamp || "0") || 0,
  );
  const decks = docs.filter((x) => x.ext === "pdf" || x.ext === "pptx");
  const available = new Map(decks.map((x) => [x.id, x]));
  const pageExists = (key?: string) => {
    const [id, page] = key?.split(":") || [];
    return available.get(id)?.pages[+page] ? key : undefined;
  };
  const times = d.pages.map((p) => readTime(p.stamp || "0"));
  const refs = d.pages.map((p) => pageExists(p.sourceKey));
  // A recording may be synced before the slides are added to the workspace.
  if (decks.length && !refs.some(Boolean)) {
    const matches = chapters(
      lines,
      times.map((time) => ({ time, text: "" })),
      details.slides || [],
      decks,
      "",
      total,
    );
    refs.forEach((_, i) => {
      refs[i] = pageExists(matches[i]?.ref);
    });
  }
  // A lecture can span several decks. Keep the actual document/page identity
  // even when two decks both have e.g. a page 3.
  const ids = new Set(refs.flatMap((key) => (key ? [key.split(":")[0]] : [])));
  const pageKeys = [...ids].flatMap((id) =>
    available.get(id)!.pages.map((_, i) => id + ":" + i),
  );
  const pages = new Map(pageKeys.map((key, i) => [key, i + 1]));
  const sections: Lesson["sections"] = d.pages.map((p, i) => [
    times[i],
    times[i + 1] ?? total,
    p.title,
    [],
    pages.get(refs[i] || "") ?? null,
    "",
  ]);
  const anchors = sections.flatMap(([time, , , , page]) =>
    page ? [{ time, page }] : [],
  );
  const ocr = new Map(details.slides?.map((s) => [s.image, s.text]));
  const frames = d.frames?.length
    ? d.frames
    : d.pages.flatMap((p, i) =>
        p.image && p.image !== d.pages[i - 1]?.image
          ? [{ time: times[i], image: p.image }]
          : [],
      );
  const rows: Lesson["rows"] = lines.map(({ time, end, text }, i) => [
    time,
    end ?? lines[i + 1]?.time ?? total,
    text,
    [],
  ]);
  return {
    n: d.track,
    num: d.track,
    sn: String(number).padStart(2, "0"),
    docId: d.id,
    pageKeys,
    name: d.name,
    date: d.name.match(/20\d\d-\d\d-\d\d/)?.[0] || "",
    variant: "",
    total,
    count: rows.length,
    rows,
    sections,
    notes: d.pages.map((p) => p.transcript || ""),
    gaps: [],
    slides: frames.map(({ time, image }) => [
      time,
      image,
      atTime(anchors, time)?.page ?? null,
      ocr.get(image) || "",
    ]),
  };
}
