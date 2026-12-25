import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { once } from "node:events";
import { addStudyData, studioAsset, studioDir } from "../server/studio.js";
import {
  collectionProgress,
  empty,
  items,
  plan,
  rank,
  readingProgress,
  linked,
  review,
  reviewCard,
} from "../src/core.ts";
import {
  goalItems,
  localResult,
  outlinePrompt,
  readTargets,
} from "../src/exam.ts";
import { excerpt } from "../src/retrieve.ts";
import { countLabel, docFace } from "../src/docMeta.ts";

function doc(id, name, ext, text) {
  return {
    id,
    name,
    ext,
    course: "Test",
    pages: text.map((t) => ({
      title: t.slice(0, 30),
      text: t,
      answer: t,
      question: "问",
      formula: [],
    })),
  };
}
test("chapter scope questions use only scope and normalize numerals", () => {
  const docs = [
    doc("s", "考试范围", "txt", ["•第一章考。•第八章只在补考范围。"]),
    doc("b", "教材", "pdf", ["第八章习题"]),
  ];
  const all = items(docs, empty);
  for (const q of ["第八章考吗", "第8章考吗"]) {
    const { refs, prompt } = goalItems(all, empty, q, all[1]);
    assert.deepEqual(
      refs.map((x) => x.key),
      ["s:0"],
    );
    assert.ok(!prompt.includes("第八章习题"));
    const local = localResult(refs, q, empty);
    assert.match(local, /第八章只在补考范围/);
    assert.doesNotMatch(local.split("\n").at(-1), /第一章/);
  }
});
test("course retrieval follows links, excludes read-only, and takes excerpts at the match", () => {
  const docs = [
    doc("c", "课件", "pdf", ["第二章缓存"]),
    doc("l", "课堂", "lesson", ["读取缓存"]),
    doc("other", "附录", "md", ["私有 Get_Blk"]),
    doc("r", "往年题", "pdf", ["试卷第1题", "试卷第2题"]),
  ];
  const state = {
    ...empty,
    links: [["c:0", "l:0"]],
    exam: { roles: { other: "仅阅读" }, omit: { r: [[0, 0]] } },
  };
  const all = items(docs, state);
  const { refs, prompt } = goalItems(all, state, "本页涉及哪些往年题", all[0]);
  assert.deepEqual(
    refs.slice(0, 2).map((x) => x.key),
    ["c:0", "l:0"],
  );
  assert.ok(refs.some((x) => x.key === "r:1"));
  assert.ok(!prompt.includes("私有") && !prompt.includes("试卷第1题"));
  assert.equal(rank(all, "getblk")[0].key, "other:0");
  assert.match(
    excerpt("无关".repeat(1300) + "GetBlk 函数", "GetBlk", 80),
    /GetBlk/,
  );
  const list = outlinePrompt(all, state);
  assert.ok(
    !list.prompt.includes("私有") && !list.prompt.includes("试卷第1题"),
  );
  assert.throws(() =>
    readTargets('[{"title":"标题","detail":"练习","ref":999}]', list.refs),
  );
});
test("time-aligned deck pages connect to the correct recording, quiz and review queue", () => {
  const files = [
    doc("p", "S07", "pdf", ["课件第1页", "课件第2页"]),
    {
      ...doc("rec", "课堂", "lesson", ["课堂第一段", "课堂第二段"]),
      base: "audio",
    },
  ];
  Object.assign(files[1].pages[0], { stamp: "00:00:00", endStamp: "00:01:00" });
  Object.assign(files[1].pages[1], { stamp: "00:01:00", endStamp: "00:02:00" });
  addStudyData(files, {
    title: "OS",
    lessons: [
      {
        n: 107,
        num: 7,
        base: "audio",
        total: 120000,
        slides: [
          [61000, "img", 2],
          [61500, "img2", 2],
          [125000, "late", 1],
        ],
        sections: [[30000, 0, "", [], 1]],
      },
    ],
    cards: [{ ...files[0].pages[0], track: 107, atMs: 30000 }],
  });
  const all = items(files, empty);
  assert.deepEqual(all[1].moments, [
    { time: 61000, track: 107, kind: "slide" },
  ]);
  assert.equal(all[0].moments[0].kind, "section");
  assert.equal(linked(all, all[1], [])[0].key, "rec:1");
  assert.equal(linked(all, all[3], [])[0].key, "p:1");
  assert.equal(plan(all, empty, Date.now())[0].key, "studio-quiz:0");
  const state = {
    ...empty,
    marks: { "studio-quiz:0": review({}, false, Date.now() - 610000) },
  };
  assert.equal(
    plan(items(files, state), state, Date.now())[0].key,
    "studio-quiz:0",
  );
});
test("media seeks support suffix and bounded ranges and reject invalid input", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sos-media-"));
  fs.writeFileSync(path.join(dir, "01.m4a"), "abcdefgh");
  const server = http.createServer((req, res) =>
    studioAsset(req, res, dir, "01.m4a"),
  );
  t.after(() => {
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const url = "http://127.0.0.1:" + server.address().port;
  for (const [range, status, text] of [
    ["bytes=1-3", 206, "bcd"],
    ["bytes=-2", 206, "gh"],
    ["bytes=8-", 416, ""],
    ["bytes=0-1,4-5", 416, ""],
  ]) {
    const response = await fetch(url, { headers: { range } });
    assert.equal(response.status, status);
    assert.equal(await response.text(), text);
  }
  assert.equal(
    (await fetch(url, { method: "HEAD" })).headers.get("content-length"),
    "8",
  );
  assert.throws(() => studioDir(dir, "../x"));
  assert.throws(() => studioAsset({}, {}, dir, "../01.m4a"));
});
test("imported captions are suggested only with a strong match", () => {
  const files = [
    doc("a", "教材", "md", ["进程调度算法", "浮点运算"]),
    doc("sub", "字幕", "vtt", ["本次介绍进程调度算法"]),
  ];
  files[1].pages[0].stamp = "00:05:21.000";
  const all = items(files, empty);
  assert.ok(goalItems(all, empty, "这页", all[0]).refs.includes(all[2]));
  assert.ok(!goalItems(all, empty, "这页", all[1]).refs.includes(all[2]));
});
test("class transcripts stay readable without becoming automatic flashcards", () => {
  const lesson = doc("lesson", "第一讲", "lesson", [
    "首先我们来思考几个问题，什么样的东西算是内核？",
  ]);
  lesson.pages[0].stamp = "00:00:00.600";
  const captions = doc("captions", "第一讲字幕", "vtt", [
    "接下来看页表怎样完成地址转换？",
  ]);
  const slides = doc("slides", "课件", "pdf", [
    "第一页用于证明课件本身仍然可以作为学习内容。",
    "第二页用于证明课件页面仍然可以正常进入闪卡复习队列。",
  ]);
  const state = {
    ...empty,
    progress: {
      lesson: { p: 0, at: 1, seen: [0] },
      captions: { p: 0, at: 1, seen: [0] },
    },
  };
  const all = items([lesson, captions, slides], state);
  assert.deepEqual(
    all.filter(reviewCard).map((x) => x.key),
    ["slides:0", "slides:1"],
  );
  assert.deepEqual(
    plan(all, state, Date.now()).map((x) => x.key),
    ["slides:1"],
  );

  const edited = {
    ...state,
    marks: {
      "lesson:0": {
        question: "内核的作用是什么？",
        answer: "管理处理器、内存与设备等资源。",
      },
    },
  };
  assert.ok(
    plan(items([lesson, captions, slides], edited), edited, Date.now()).some(
      (x) => x.key === "lesson:0",
    ),
  );
});
test("material faces distinguish subtitle-only files from recordings", () => {
  const captionOnly = {
    ...doc("c", "第一讲", "lesson", ["讲解"]),
    subtitled: true,
    recording: false,
  };
  assert.equal(docFace(captionOnly).label, "仅字幕");
  assert.equal(countLabel(captionOnly), "1 个片段");
  const rawCaption = doc("v", "第一讲字幕", "vtt", ["讲解"]);
  assert.deepEqual(docFace(rawCaption), {
    key: "captions",
    label: "仅字幕",
    detail: "逐条字幕",
  });
  const replay = {
    ...captionOnly,
    recording: true,
    pages: [{ ...captionOnly.pages[0], image: "frame-id" }],
  };
  assert.deepEqual(docFace(replay), {
    key: "replay",
    label: "回放 + 字幕",
    detail: "含课堂画面",
  });
  assert.equal(docFace(doc("p", "课件", "pptx", ["页"])).label, "PPT 课件");
});
test("reading overview counts unique valid pages and aggregates material states", () => {
  const first = doc("a", "课件甲", "pdf", ["一", "二", "三"]);
  const second = doc("b", "课件乙", "md", ["一", "二"]);
  const third = doc("c", "课件丙", "md", ["一"]);
  const state = {
    ...empty,
    progress: {
      a: { p: 2, at: 2, seen: [0, 0, 1, -1, 99] },
      b: { p: 1, at: 1, seen: [0, 1, 1] },
    },
  };

  assert.deepEqual(readingProgress(state, first), {
    read: 2,
    total: 3,
    percent: 67,
    state: "reading",
    lastPage: 2,
  });
  assert.equal(readingProgress(state, second).state, "done");
  assert.deepEqual(readingProgress(state, third), {
    read: 0,
    total: 1,
    percent: 0,
    state: "unread",
    lastPage: undefined,
  });

  assert.deepEqual(collectionProgress(state, [first, second, third]), {
    materials: 3,
    done: 1,
    reading: 1,
    unread: 1,
    read: 4,
    total: 6,
    percent: 67,
    state: "reading",
  });
  assert.equal(collectionProgress(state, []).state, "unread");
  assert.equal(
    collectionProgress(
      {
        ...state,
        progress: {
          a: { p: 2, at: 2, seen: [0, 1, 2] },
          b: { p: 1, at: 1, seen: [0, 1] },
          c: { p: 0, at: 1, seen: [0] },
        },
      },
      [first, second, third],
    ).state,
    "done",
  );
});
