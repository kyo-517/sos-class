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

import {
  atTime,
  captionLines,
  timeIndex,
  lessonVisuals,
  visualAt,
} from "../src/replayTimeline.ts";
import { replayFrames } from "../server/replay-doc.js";
import { items, empty } from "../src/core.ts";

test("replay captions preserve speech timestamps and skip standalone punctuation when seeking", () => {
  const lines = captionLines([
    { time: 4715420, end: 4717000, text: "下一句" },
    { time: 4713860, end: 4714000, text: " 当前句 " },
    { time: 4714000, text: "。" },
    { time: 4715420, end: 4718000, text: "补充" },
    { time: 4730000, text: "." },
    { time: 4715200, text: " " },
    { time: -1, text: "无效" },
  ]);
  assert.deepEqual(lines, [
    { time: 4713860, end: 4714000, index: 0, text: "当前句。" },
    { time: 4715420, end: 4718000, index: 1, text: "下一句 补充" },
  ]);
  assert.equal(atTime(lines, 4715420).index, 1);
  assert.equal(atTime(lines, 4715000).index, 0);
  assert.equal(atTime(lines, 4713859), undefined);
});

test("recording follows timestamps including backward seeks, duplicate anchors and missing chapter ends", () => {
  const entries = timeIndex({
    pages: [
      "00:00:00.000",
      "00:00:07.800",
      "00:00:04,420",
      "00:00:07.800",
      "bad",
    ].map((stamp) => ({ stamp })),
  });
  assert.equal(atTime(entries, 100000).index, 3);
  assert.equal(atTime(entries, 7799).index, 2);
  assert.equal(atTime(entries, 7800).index, 3);
  assert.equal(atTime(entries, 4420).index, 2);
  assert.equal(atTime(entries, 4419).index, 0);
  assert.equal(atTime(entries, -1), undefined);
  assert.equal(atTime([], 0), undefined);
});

test("a shared audio lesson follows PDF anchors, respects precise frame changes, and never shows a future capture", () => {
  const d = {
    id: "rec",
    ext: "lesson",
    pages: [
      { stamp: "00:00:00.000", sourceKey: "pdf:1", image: "one" },
      { stamp: "00:00:10.000", sourceKey: "pdf:2", image: "two" },
      { stamp: "00:00:20.000" },
    ],
    frames: [
      { time: 6500, image: "two" },
      { time: 5000, image: "one" },
    ],
  };
  const pdf = { id: "pdf", name: "slides", ext: "pdf", pages: [{}, {}, {}] };
  const t = lessonVisuals(d, [pdf], items([pdf], empty));
  assert.equal(visualAt(d, t, 0, 0).image, undefined);
  assert.equal(visualAt(d, t, 0, 0).anchor.page.key, "pdf:1");
  assert.equal(visualAt(d, t, 0, 5000).image, "one");
  assert.equal(visualAt(d, t, 0, 6500).image, "two");
  assert.equal(visualAt(d, t, 1, 10000).image, undefined);
  assert.equal(visualAt(d, t, 2, 20000).anchor.page.key, "pdf:2");
  assert.equal(visualAt(d, t, 0, 5100).image, "one");
  const image = "00000000-0000-0000-0000-000000000010";
  assert.deepEqual(
    replayFrames([
      { time: 1200, image, text: "不要返回此字段" },
      { time: -1, image },
      { time: 10, image: "invalid" },
    ]),
    [{ time: 1200, image }],
  );
});

test("older audio imports can match added course slides from captions; ungrounded fragments show the transcript", () => {
  const d = {
    id: "rec",
    ext: "lesson",
    pages: [
      { stamp: "00:00:00.000", transcript: "大家好我们现在上课" },
      {
        stamp: "00:00:30.000",
        transcript:
          "死锁的四个必要条件包括互斥、请求和保持、不可剥夺以及循环等待。",
      },
    ],
  };
  const ppt = {
    id: "ppt",
    ext: "pptx",
    name: "讲义",
    pages: [
      {
        title: "进程",
        text: "死锁的四个必要条件包括互斥、请求和保持、不可剥夺以及循环等待。",
      },
    ],
  };
  const t = lessonVisuals(d, [ppt], items([ppt], empty));
  assert.equal(visualAt(d, t, 0, 0).anchor, undefined);
  assert.equal(visualAt(d, t, 1, 30000).anchor.page.key, "ppt:0");
  assert.equal(visualAt(d, t, 1, 30000).anchor.estimated, true);
});
