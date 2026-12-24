import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { items, empty } from "../src/core.ts";
import { hybrid } from "../src/hybrid.ts";
import { goalItems } from "../src/exam.ts";
import { courseFor, importOne } from "../server/ingest.js";
import { semester, paired } from "../server/semester.js";
const fixture = (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "sos-agent-"));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  return home;
};
const d = (id, title, p = {}) => ({
  id,
  name: title,
  ext: p.stamp ? "lesson" : "pdf",
  pages: [{ title, text: title, formula: [], ...p }],
});
test("local expansion, graph neighbors and timed evidence respect private roles", () => {
  const state = { ...empty, exam: { roles: { secret: "仅阅读" } } };
  const all = items(
    [
      d("a", "死锁产生条件"),
      d("b", "老师举例", { stamp: "00:03:00", sourceKey: "a:0" }),
      d("secret", "死锁"),
    ],
    state,
  );
  const q = "大家互相等着走不了";
  assert.deepEqual(
    hybrid(all, state, q).list.map((x) => x.key),
    ["a:0", "b:0"],
  );
  const hits = [
    { key: "secret:0", score: 0.91, text: "secret" },
    { key: "b:0", score: 0.85, text: "两个同学", time: 190000 },
  ];
  const { refs, prompt } = goalItems(all, state, q, undefined, hits);
  assert.ok(refs.every((r) => r.d.id !== "secret"));
  assert.match(prompt, /00:03:10/);
  assert.match(prompt, /两个同学/);
  assert.equal(hybrid(all, state, "另一种说法", hits).list[0].key, "b:0");
});
test("course-specific routing and bridge pairing", (t) => {
  assert.equal(courseFor("计算机数学基础I2026-09-17第7-8节.mp4"), "数学分析");
  assert.equal(courseFor("机器学习2026-09-14第7-8节 (1).mp4"), "机器学习");
  assert.equal(courseFor("其他机器学习2026-09-14第7-8节.mp4"), "");
  const home = fixture(t);
  fs.writeFileSync(
    path.join(home, "extension.json"),
    JSON.stringify({ id: "b".repeat(32) }),
  );
  assert.ok(
    !paired(home, { headers: { origin: "https://look.tongji.edu.cn" } }),
  );
  assert.ok(
    paired(home, {
      headers: { origin: "chrome-extension://" + "b".repeat(32) },
    }),
  );
});
test("semester queue preserves offset, ignores out-of-range dates, and stages just once", (t) => {
  const home = fixture(t),
    s = { id: "math", name: "数学分析" };
  const run = (action, o = {}) => semester(home, s, { action, ...o });
  const key = "2026-09-17第7-8节";
  const range = { from: "2026-09-01", to: "2026-12-23" };
  run("sync", range);
  const list = run("catalog", {
    entries: [
      { key },
      { key: "2026-10-01第7-8节", missing: true },
      { key: "2026-12-24第7-8节" },
    ],
  });
  assert.equal(list.next, key);
  assert.throws(() => run("offset", { key: "../tmp", total: 2048 }));
  assert.throws(() => run("offset", { key: "2026-12-24第7-8节", total: 2048 }));
  assert.equal(run("offset", { key, total: 2048 }).offset, 0);
  const data = Buffer.alloc(1024).toString("base64");
  assert.equal(run("chunk", { key, data, offset: 0 }).offset, 1024);
  assert.throws(() => run("chunk", { key, data, offset: 0 }));
  run("pause");
  assert.throws(() => run("chunk", { key, data, offset: 1024 }));
  run("sync", range);
  assert.equal(run("offset", { key, total: 2048 }).offset, 1024);
  assert.equal(run("chunk", { key, data, offset: 1024 }).done, true);
  assert.equal(run("status").rows.length, 2);
  assert.equal(run("status").next, undefined);
  assert.equal(
    fs.statSync(path.join(home, "staging", s.id, s.name + key + ".mp4")).size,
    2048,
  );
});
test("caption path retains original and creates linked VTT once without media", async (t) => {
  const home = fixture(t);
  const file = path.join(home, "示例.vtt");
  fs.writeFileSync(
    file,
    "WEBVTT\n\n00:00:02.000 --> 00:00:15.000\n今天讲解死锁的产生原因与必要条件。\n",
  );
  const doc = d("a", "死锁的产生原因与必要条件");
  const a = await importOne(home, "math", file, [doc], empty, {}, true);
  const b = await importOne(home, "math", file, [doc], empty, {}, true);
  assert.equal(a.chapters[0].ref, "a:0");
  assert.deepEqual(JSON.parse(JSON.stringify(a)), b);
  assert.equal(a.recording, false);
  assert.ok(fs.existsSync(file));
  assert.match(
    fs.readFileSync(path.join(home, "subtitles", "math", "示例.vtt"), "utf8"),
    /00:00:02.000/,
  );
  assert.equal(fs.readdirSync(path.join(home, "replays", "math")).length, 1);
});
import { align } from "../server/align.js";
test("prefer a spoken theorem number over similar filler and leave weak links open", () => {
  const parts = [
    {
      title: "猜测",
      ref: "b:0",
      transcript: "定理2.3.3，讨论严格单调增加的数列与差的比值。",
    },
    {
      start: "00:00:00.000",
      title: "猜测",
      ref: "b:0",
      transcript: "我们大家先来看看。",
    },
  ];
  align(parts, [
    d("a", "定理2.3.3（Stolz 定理）"),
    d("b", "我们大家今天准备研究的内容"),
  ]);
  assert.equal(parts[0].ref, "a:0");
  assert.equal(parts[1].ref, undefined);
});
