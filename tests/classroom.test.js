import assert from "node:assert/strict";
import test from "node:test";
import { classroomDoc, classroomLesson } from "../src/classroom.ts";
import { displayedSlide, studioTimeline } from "../src/slideTimeline.ts";

const recording = {
  ext: "lesson",
  name: "流体力学2026-09-14第1节",
  id: "ac0123d45f678910abcd",
  base: "replay-1234567890abcdef1234-1111111111111",
  recording: true,
  subtitled: true,
  pages: [
    { title: "连续性方程", stamp: "00:00:00", sourceKey: "a:1" },
    { title: "动量守恒", stamp: "00:00:10", sourceKey: "b:0" },
  ],
  frames: [
    { time: 2000, image: "one" },
    { time: 14000, image: "two" },
  ],
};
const details = {
  total: 22000,
  cues: [
    { time: 0, end: 8000, text: "不可压缩流体的质量守恒与连续性方程" },
    { time: 10000, end: 21000, text: "控制体积分形式的动量守恒定律" },
  ],
};
const decks = [
  {
    id: "a",
    ext: "pdf",
    pages: [{ text: "目录" }, { text: details.cues[0].text }],
  },
  { id: "b", ext: "pptx", pages: [{ text: details.cues[1].text }] },
];

test("classroom tracks survive insertion of earlier lessons and preserve prepared tracks", () => {
  const d = classroomDoc(recording);
  assert.ok(d.track > 0);
  assert.equal(
    classroomLesson(d, details, decks, 2).n,
    classroomLesson(d, details, decks, 3).n,
  );
  assert.equal(classroomDoc({ ...recording, track: 4 }).track, 4);
  for (const change of [
    { preview: true },
    { subtitled: false },
    { recording: false },
    { base: undefined },
  ])
    assert.equal(classroomDoc({ ...recording, ...change }).track, undefined);
});

test("ordinary recordings use the shared slide timeline across PDF and PPTX decks", () => {
  const l = classroomLesson(classroomDoc(recording), details, decks, 1);
  assert.equal(l.docId, recording.id);
  assert.equal(l.rows[1][0], 10000);
  assert.equal(l.total, 22000);
  assert.deepEqual(l.pageKeys, ["a:0", "a:1", "b:0"]);
  const t = studioTimeline(
    l.slides,
    { pages: decks.flatMap((d) => d.pages) },
    l.sections,
  );
  assert.equal(displayedSlide(t, 15000, { source: "frames" }).frame.id, "two");
  assert.equal(
    l.pageKeys[displayedSlide(t, 12000, { source: "pdf" }).index],
    "b:0",
  );
  assert.equal(
    l.pageKeys[displayedSlide(t, 5000, { source: "pdf" }).index],
    "a:1",
  );
});

test("slide decks added after sync are matched without modifying the lecture archive", () => {
  const d = classroomDoc({
    ...recording,
    pages: recording.pages.map(({ sourceKey, ...p }) => p),
  });
  assert.deepEqual(classroomLesson(d, details, [], 1).pageKeys, []);
  const l = classroomLesson(d, details, decks, 1);
  assert.equal(l.pageKeys[l.sections[0][4] - 1], "a:1");
  assert.equal(l.pageKeys[l.sections[1][4] - 1], "b:0");
  assert.equal(d.pages[0].sourceKey, undefined);
});
