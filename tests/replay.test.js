import test from "node:test";
import assert from "node:assert/strict";
import { chapters } from "../src/chapters.ts";
import {
  clean,
  parseSubtitles,
  toVtt,
  readTime,
  recentMonday,
} from "../src/replay.ts";
import { splitSpeech } from "../server/speech.js";
test("Imported timestamps are preserved and rolling OCR is deduplicated", () => {
  const cues = parseSubtitles(
    "1\r\n01:09:32,000 --> 01:10:00,500\r\n首次适应\r\n",
  );
  assert.equal(cues[0].time, readTime("69:32"));
  assert.deepEqual(parseSubtitles(toVtt(cues)), cues);
  assert.equal(
    clean([
      { time: 1000, text: "分区" },
      { time: 2000, text: "分区回收" },
    ])[0].text,
    "分区回收",
  );
  assert.equal(recentMonday(new Date(2026, 11, 24)), "2026-12-21");
});
test("Published markers retain the opening and assign boundaries once", () => {
  const rows = [
    { time: 0, text: "开场" },
    { time: 30000, text: "进程控制块" },
    { time: 65000, text: "内存分配" },
  ];
  const marks = [
    { time: 30000, text: "进程控制块" },
    { time: 65000, text: "内存分配" },
  ];
  const docs = [{ id: "x", name: "课件", ext: "pdf", pages: marks }];
  const data = chapters(rows, marks, [], docs, "", 90000);
  assert.deepEqual(
    data.map((c) => c.transcript),
    rows.map((x) => x.text),
  );
  assert.deepEqual(
    data.map((c) => c.ref),
    [undefined, "x:0", "x:1"],
  );
  assert.equal(data.at(-1).stop, "00:01:30.000");
});
test("Pure subtitles split on transitions and leave poor matches blank", () => {
  const rows = [
    { time: 0, text: "正则化" },
    { time: 70000, text: "接下来讨论聚类" },
  ];
  const data = chapters(
    rows,
    [],
    [],
    [{ id: "x", name: "课件", ext: "pdf", pages: [{ text: "进程控制块" }] }],
    "",
    90000,
  );
  assert.equal(data.length, 2);
  assert.ok(data.every((c) => !c.ref));
});
test("ASR uses token offsets when available", () => {
  const r = splitSpeech(
    { text: "甲。乙", tokens: ["甲", "。", "乙"], timestamps: [0, 0.4, 1] },
    2,
  );
  assert.equal(r.segments[1].time, 1000);
});
