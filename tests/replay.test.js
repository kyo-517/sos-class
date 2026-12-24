import test from "node:test";
import assert from "node:assert/strict";
import { attachFrames, chapters, lessonFrame } from "../src/chapters.ts";
import {
  clean,
  parseSubtitles,
  toVtt,
  readTime,
  recentMonday,
  transferSummary,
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
test("class frames cover ongoing slides and preserve extra slide changes", () => {
  const slides = [
    { time: 10000, image: "first" },
    { time: 65000, image: "second" },
    { time: 70000, image: "third" },
  ];
  const framed = attachFrames(
    [
      { start: "00:00:00.000", stop: "00:01:00.000" },
      { start: "00:01:00.000", stop: "00:01:05.000" },
      { start: "00:01:05.000", stop: "00:01:12.000" },
    ],
    slides,
  );
  assert.deepEqual(
    framed.parts.map((part) => part.image),
    ["first", "first", "second"],
  );
  assert.deepEqual(
    framed.extra.map((slide) => slide.image),
    ["third"],
  );
  assert.equal(
    lessonFrame("00:01:00.000", "00:01:05.000", slides)?.image,
    "first",
  );
});
test("ASR uses token offsets when available", () => {
  const r = splitSpeech(
    { text: "甲。乙", tokens: ["甲", "。", "乙"], timestamps: [0, 0.4, 1] },
    2,
  );
  assert.equal(r.segments[1].time, 1000);
});

test("Transfer estimates exclude archived videos and distinguish partial files", () => {
  const result = transferSummary([
    { status: "已保存", bytes: 2e9, total: 2e9 },
    { status: "无回放" },
    { status: "下载中", bytes: 250e6, total: 1e9 },
    { status: "下载中", total: 500e6 },
  ]);
  assert.equal(result, "原片待传输 1.25 GB · 临时分片 250 MB · 入库后清理原片");
  assert.match(transferSummary([{ status: "下载中" }]), /统计中/);
});

test("Replay links preserve the source time and reject unrelated or signed URLs", async () => {
  const { replayLink } = await import("../src/replay.ts");
  const os = "http://192.168.181.238:8081/videos/lesson_video_0123abcd.mp4";
  const room =
    "https://look.tongji.edu.cn/livingroom?course_id=1&sub_id=2&tenant_code=3";
  assert.equal(replayLink(os, 72150), os + "#t=72");
  assert.equal(replayLink(room, 72150), room + "#sos-time=72");
  for (const url of [
    room + "&token=x",
    os + "?sig=x",
    os + "/../x",
    "https://example.org/",
    undefined,
  ])
    assert.equal(replayLink(url, 0), undefined);
});
