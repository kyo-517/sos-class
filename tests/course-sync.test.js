import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { unzipSync, strFromU8 } from "fflate";
import { semesterRange } from "../src/replay.ts";
import { courseSpace, mediaName } from "../server/course.js";
import { semester } from "../server/semester.js";
import { importOne, courseFor } from "../server/ingest.js";
import { replayExport } from "../server/replay-export.js";
import { replayPages } from "../server/replay-doc.js";
import { items, empty } from "../src/core.ts";
import { buildKnowledgeGraph } from "../src/agent/knowledge.ts";
import { buildCourseFramework } from "../src/agent/framework.ts";

const course = "大学物理 A";
const s = { id: "physics", name: "物理/一班" };
const key = "2026-09-14第3节";
const room =
  "https://look.tongji.edu.cn/livingroom?course_id=22&sub_id=10&tenant_code=1";
const captions =
  "WEBVTT\n\n00:00:02.000 --> 00:00:34.000\n热传导方程描述温度随空间和时间的变化规律。\n";
function setup(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "sos-course-"));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  semester(home, s, { action: "sync", from: "2026-09-01", to: "2026-12-01" });
  const run = (action, data = {}) =>
    semester(home, s, { action, course, source: "1:22", ...data });
  run("heartbeat");
  assert.equal(run("catalog", { entries: [{ key }] }).next, key);
  return {
    home,
    run,
    file: path.join(home, "staging", s.id, mediaName(s.name) + key),
  };
}

test("match complete course names, aliases and explicit workspaces without guessing between classes", () => {
  const a = { id: "a", name: "大学物理A" },
    math = { id: "m", name: "数学分析" };
  const spaces = [a, s, math, { id: "demo", name: "示例" }];
  assert.equal(courseSpace(spaces, course), a);
  assert.equal(courseSpace(spaces, course, s.id), s);
  assert.equal(courseSpace(spaces, course, s.name), s);
  assert.equal(courseSpace(spaces, "计算机数学基础 I"), math);
  assert.throws(() => courseSpace(spaces, "大学物理"));
  assert.throws(() => courseSpace(spaces, "示例"));
  assert.throws(
    () => courseSpace([...spaces, { ...a, id: "b" }], course),
    /同名/,
  );
  assert.equal(courseFor("物理_一班" + key + ".mp4", s.name), s.name);
  assert.equal(courseFor("物理_二班" + key + ".mp4", s.name), "");
  assert.equal(path.basename(mediaName("../../物理")), mediaName("../../物理"));
  assert.equal(mediaName("大学物理: A? <一>"), "大学物理_ A_ _一_");
  assert.equal(mediaName("  .. "), "_");
  assert.equal(mediaName(" "), "course");
});
test("a second teaching group cannot take over a connected queue", (t) => {
  const { run } = setup(t);
  assert.throws(() => run("heartbeat", { source: "1:23" }), /其他课程/);
  assert.throws(
    () => run("offset", { room: room.replace("22", "23"), key, total: 1024 }),
    /其他课程/,
  );
  assert.equal(run("heartbeat").next, key);
});
test("platform captions alongside MP4 wait for the complete video", (t) => {
  const { run, file } = setup(t);
  assert.equal(
    run("subtitles", { key, room, text: captions, withVideo: true }).done,
    false,
  );
  assert.ok(!fs.existsSync(file + ".vtt"));
  run("offset", { key, room, total: 1024 });
  assert.equal(
    run("chunk", {
      key,
      room,
      offset: 0,
      data: Buffer.alloc(1024).toString("base64"),
    }).done,
    true,
  );
  assert.equal(fs.readFileSync(file + ".mp4.captions", "utf8"), captions);
  assert.equal(run("status").rows[0].source, "平台字幕");
});
test("caption-only lessons keep original timing and export only their own assets", async (t) => {
  const { run, home, file } = setup(t);
  run("subtitles", { key, room, text: captions });
  const info = await importOne(home, s.id, file + ".vtt", [], empty, {}, true);
  assert.equal(info.room, room);
  const lesson = {
    id: "lesson",
    name: info.title,
    course: "课堂回放",
    ext: "lesson",
    compact: true,
    subtitled: true,
    pages: replayPages(info),
  };
  const all = items([lesson], empty);
  assert.match(all[0].transcript, /热传导方程/);
  assert.ok(
    buildCourseFramework(all, empty).modules.some((m) =>
      m.refs.includes(all[0].key),
    ),
  );
  const graph = buildKnowledgeGraph(all, empty);
  assert.ok(graph.nodes.some((node) => node.refs.includes(all[0].key)));
  const row = run("status").rows[0];
  assert.ok(row.indexed && row.subtitle);
  const zip = unzipSync(replayExport(home, s.id, row.base));
  assert.deepEqual(Object.keys(zip), ["字幕.vtt"]);
  assert.match(strFromU8(zip["字幕.vtt"]), /00:00:02.000 --> 00:00:34.000/);
  assert.throws(() => replayExport(home, s.id, "../" + row.base));
});
test("synced lessons export timed slide images beside their subtitles", (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "sos-export-"));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const id = "physics",
    base = "replay-0123456789abcdef0123-1761552000000",
    title = "物理_一班2026-09-14第3节",
    image = "12345678-1234-1234-1234-123456789abc";
  for (const folder of ["replays", "subtitles", "frames"])
    fs.mkdirSync(path.join(home, folder, id), { recursive: true });
  fs.writeFileSync(
    path.join(home, "replays", id, base + ".lesson.json"),
    JSON.stringify({
      title,
      compact: true,
      chapters: [
        {
          title: "热传导方程",
          start: "00:00:00.000",
          stop: "00:00:30.000",
          source: "画面切换",
          note: "热传导方程描述温度随空间和时间的变化规律。",
          transcript: "热传导方程描述温度随空间和时间的变化规律。",
        },
      ],
      details: {
        slides: [{ time: 12345, text: "热传导方程", image }],
      },
    }),
  );
  fs.writeFileSync(
    path.join(home, "subtitles", id, title + ".vtt"),
    "WEBVTT\n\n00:00:02.000 --> 00:00:34.000\n今天讲解热力学和传热。\n",
  );
  fs.writeFileSync(path.join(home, "frames", id, image + ".jpg"), "jpeg");
  const zip = unzipSync(replayExport(home, id, base));
  assert.deepEqual(Object.keys(zip).sort(), [
    "字幕.vtt",
    "课件/001_00-00-12.345.jpg",
    "课件时间轴.txt",
  ]);
  assert.equal(strFromU8(zip["课件/001_00-00-12.345.jpg"]), "jpeg");
  assert.equal(
    strFromU8(zip["课件时间轴.txt"]),
    "00:00:12.345\t001_00-00-12.345.jpg\t热传导方程",
  );
  const pages = replayPages(
    JSON.parse(
      fs.readFileSync(path.join(home, "replays", id, base + ".lesson.json")),
    ),
  );
  assert.equal(pages[0].image, image);
  const all = items(
    [
      {
        id: "slides",
        name: title,
        course: "课堂回放",
        ext: "lesson",
        compact: true,
        subtitled: true,
        pages,
      },
    ],
    empty,
  );
  assert.match(all[0].text, /热传导方程描述温度/);
  assert.ok(
    buildKnowledgeGraph(all, empty).nodes.some((node) =>
      node.refs.includes(all[0].key),
    ),
  );
});
test("extension checks the exact title and platform course number before opening a saved room", async () => {
  const context = vm.createContext({
    URL,
    chrome: {
      action: { onClicked: { addListener() {} } },
      runtime: { onMessage: { addListener() {} } },
    },
  });
  vm.runInContext(fs.readFileSync("extension/action.js", "utf8"), context);
  const tab = { url: room, title: course + " " + key };
  const msg = {
    course,
    action: "savedRoom",
    key,
    target: room.replace("22", "23"),
  };
  await assert.rejects(context.dispatch(msg, tab), /地址无效/);
  await assert.rejects(
    context.dispatch(msg, { ...tab, title: "大学物理 AB" + key }),
    /已变更/,
  );
});
test("the player sends timed text and still transfers a readable MP4", async () => {
  const actions = [];
  let capabilities = { media: true, transcribe: true };
  const track = {
    kind: "subtitles",
    mode: "disabled",
    cues: [{ startTime: 2, endTime: 34, text: "热力学" }],
  };
  const player = {
    currentSrc: "https://look.tongji.edu.cn/sample.mp4",
    duration: 35,
    textTracks: [track],
    pause() {},
    getBoundingClientRect() {
      return { width: 800 };
    },
  };
  const context = vm.createContext({
    URL,
    URLSearchParams,
    AbortSignal,
    location: new URL(room),
    btoa,
    document: { querySelectorAll: () => [player] },
    setTimeout: (cb) => cb(),
    fetch: async () =>
      new Response(new Uint8Array(1024), {
        status: 206,
        headers: { "Content-Range": "bytes 0-1023/1024" },
      }),
    chrome: {
      action: { onClicked: { addListener() {} } },
      runtime: {
        onMessage: { addListener() {} },
        sendMessage: async (msg) => {
          actions.push(msg);
          if (msg.action === "capabilities") return capabilities;
          return { offset: 0, accepted: true };
        },
      },
    },
  });
  vm.runInContext(fs.readFileSync("extension/action.js", "utf8"), context);
  const result = await context.downloadLesson(course, s.id, key, false);
  assert.equal(result.ok, true, result.error);
  assert.deepEqual(
    actions.map((m) => m.action),
    ["capabilities", "subtitles", "offset", "offer"],
  );
  assert.equal(actions[1].withVideo, true);
  assert.equal(actions[0].workspace, s.id);
  assert.match(actions[1].text, /00:00:02.000 --> 00:00:34.000/);
  assert.equal(track.mode, "disabled");
  actions.length = 0;
  capabilities = { media: false, transcribe: false };
  await context.downloadLesson(course, s.id, key, false);
  assert.deepEqual(
    actions.map((m) => m.action),
    ["capabilities", "subtitles"],
  );
  assert.ok(!actions[1].withVideo);
  actions.length = 0;
  player.textTracks = [];
  assert.match(
    (await context.downloadLesson(course, s.id, key, false)).error,
    /本地转写/,
  );
  assert.deepEqual(
    actions.map((m) => m.action),
    ["capabilities"],
  );
  player.textTracks = [track];
  actions.length = 0;
  player.currentSrc = "blob:https://look.tongji.edu.cn/sample";
  await context.downloadLesson(course, s.id, key, false);
  assert.deepEqual(
    actions.map((m) => m.action),
    ["subtitles"],
  );
  assert.ok(!actions[0].withVideo);
});

test("explicit semester sync repairs a legacy audio gap but leaves completed recordings alone", async (t) => {
  const { home, run, file } = setup(t);
  const archive = path.join(home, "replays", s.id);
  const base = "replay-0123456789abcdef0123-1761552000000";
  const title = path.basename(file);
  fs.mkdirSync(archive, { recursive: true });
  const manifest = path.join(archive, base + ".lesson.json");
  const legacy = {
    title,
    room,
    compact: true,
    recording: false,
    chapters: [{ title: "连续性方程" }],
    details: { cues: [{ time: 0, text: "原字幕" }] },
  };
  fs.writeFileSync(manifest, JSON.stringify(legacy));
  const transfer = () => {
    run("offset", { key, room, total: 1024 });
    run("chunk", {
      key,
      offset: 0,
      data: Buffer.alloc(1024).toString("base64"),
    });
  };
  const sync = () =>
    semester(home, s, { action: "sync", from: "2026-09-01", to: "2026-12-01" });
  transfer();
  assert.equal(sync().next, undefined);
  fs.unlinkSync(file + ".mp4");
  assert.equal(run("heartbeat").next, undefined);
  assert.equal(sync().next, key);
  transfer();
  // Stand in for an already completed audio extraction on a retry.
  fs.writeFileSync(path.join(archive, base + ".m4a"), "audio");
  const restored = await importOne(
    home,
    s.id,
    file + ".mp4",
    [],
    empty,
    {},
    true,
  );
  assert.deepEqual(restored, { ...legacy, recording: true, mediaExt: "m4a" });
  fs.unlinkSync(file + ".mp4");
  assert.equal(sync().next, undefined);
  assert.equal(run("status").rows[0].recording, true);
});

test("one-click sync creates one workspace, pins its teaching group and handles semester boundaries", (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "sos-term-"));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const spaces = [];
  const create = (name) => {
    const ws = { id: "new", name };
    spaces.push(ws);
    return ws;
  };
  const target = courseSpace(spaces, course, "", create);
  assert.equal(courseSpace(spaces, course, "", create), target);
  assert.throws(() => courseSpace(spaces, course, "typo", create));
  assert.throws(() => courseSpace(spaces, "A".repeat(61), "", create));
  assert.equal(spaces.length, 1);
  assert.deepEqual(semesterRange(new Date(2027, 0, 8, 9)), {
    from: "2026-09-01",
    to: "2027-01-07",
  });
  const request = {
    action: "sync",
    source: "1:22",
    course,
    ...semesterRange(new Date(2028, 7, 31, 18)),
  };
  assert.equal(request.from, "2028-02-01");
  assert.equal(request.to, "2028-08-31");
  assert.equal(semester(home, target, request).scan, true);
  assert.throws(
    () => semester(home, target, { ...request, source: "1:23" }),
    /其他课程/,
  );
  const first = "2028-02-02第1-2节";
  assert.equal(
    semester(home, target, {
      ...request,
      action: "catalog",
      entries: [{ key: first }],
    }).next,
    first,
  );
  assert.equal(semester(home, target, request).next, first);
});

test("picker rechecks the selected timetable entry, title and teaching group before connecting", async () => {
  let player = { url: room, title: course + key };
  let injected = 0;
  let label = course;
  const context = vm.createContext({
    URL,
    document: {
      querySelectorAll() {
        return [
          {
            querySelector(sel) {
              return sel === ".course_name"
                ? { innerText: label }
                : new URL(room);
            },
          },
        ];
      },
    },
    chrome: {
      action: { onClicked: { addListener() {} } },
      runtime: { onMessage: { addListener() {} } },
      tabs: {
        create: async () => ({ id: 5 }),
        update() {},
        get: async () => player,
      },
      scripting: {
        async executeScript({ func, args, files }) {
          if (files) {
            assert.equal(files[0], "semester.js");
            injected++;
            return [];
          }
          return [{ result: await func(...args) }];
        },
      },
    },
  });
  vm.runInContext(fs.readFileSync("extension/action.js", "utf8"), context);
  const pick = (url = "https://look.tongji.edu.cn/?sos_import=1") =>
    context.dispatch(
      { action: "pickCourse", course, index: 0 },
      { id: 2, url },
    );
  await assert.rejects(pick("https://example.org/"), /课表/);
  label = "大学物理 AB";
  await assert.rejects(pick(), /未找到/);
  label = course;
  player.title = "大学物理 AB" + key;
  await assert.rejects(pick(), /不符/);
  player = { url: room.replace("22", "23"), title: course + key };
  await assert.rejects(pick(), /不符/);
  assert.equal(injected, 0);
  player.url = room;
  assert.equal((await pick()).ok, true);
  assert.equal(injected, 1);
  assert.equal(context.sosSelectedCourse.name, "大学物理A");
});
