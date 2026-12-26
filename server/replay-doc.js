import { lessonFrame } from "../src/chapters.ts";
import { readTime } from "../src/replay.ts";

// Turn one imported replay into the page model shared by reading, retrieval,
// the course framework and the knowledge graph.
export function replayPages(info) {
  const slides = [
    ...(info.details?.slides || []).filter(
      (slide) => slide?.image && Number.isFinite(slide.time),
    ),
    ...(info.chapters || [])
      .filter((chapter) => chapter.image)
      .map((chapter) => ({
        time: readTime(chapter.start),
        image: chapter.image,
      })),
  ];
  return (info.chapters || []).map((chapter) => ({
    title: chapter.title,
    stamp: chapter.start,
    endStamp: chapter.stop,
    sourceKey: chapter.ref,
    image:
      chapter.image || lessonFrame(chapter.start, chapter.stop, slides)?.image,
    transcript: chapter.transcript,
    text: [
      chapter.title,
      chapter.start + " – " + chapter.stop,
      chapter.source,
      chapter.pageLabel,
      chapter.note,
      chapter.transcript,
    ]
      .filter(Boolean)
      .join("\n"),
    formula: [],
    question: "如何解释「" + chapter.title + "」？",
    answer:
      chapter.note || chapter.transcript?.slice(0, 300) || chapter.pageLabel,
  }));
}
