import test from "node:test";
import assert from "node:assert/strict";
import { zipSync, strToU8 } from "fflate";
import { parse, tutor } from "../server/agent.js";
import { demo } from "../server/demo.js";
import { items, linked, plan, review, rank, empty } from "../src/core.ts";
import http from "node:http";

test("extracts formulas, headings and timestamped subtitles", async () => {
  const pages = await parse(
    Buffer.from("# 线性回归\ny = wx + b\n# 分类\n标签"),
    "md",
  );
  assert.equal(pages.length, 2);
  assert.deepEqual(pages[0].formula, ["y = wx + b"]);
  const subs = await parse(
    Buffer.from(
      "WEBVTT\n\n00:01.000 --> 00:02.500\n介绍\n\n00:04.500 --> 00:06.000\n讲解",
    ),
    "vtt",
  );
  assert.equal(subs[1].stamp, "00:04.500");
  const srt = await parse(
    Buffer.from("1\r\n00:00:01,100 --> 00:00:02,000\r\n字幕"),
    "srt",
  );
  assert.equal(srt[0].text, "字幕");
});
test("slides follow numeric order", async () => {
  const slide = (t) =>
    strToU8("<p:sld><a:p><a:r><a:t>" + t + "</a:t></a:r></a:p></p:sld>");
  const ppt = zipSync({
    "ppt/slides/slide10.xml": slide("最后一页"),
    "ppt/slides/slide2.xml": slide("第二页"),
  });
  assert.deepEqual(
    (await parse(ppt, "pptx")).map((x) => x.title),
    ["第二页", "最后一页"],
  );
});
test("retrieval, manual edges, wrong answer and schedule", () => {
  const { docs, state } = demo();
  const all = items(docs, state);
  assert.equal(rank(all, "链式法则")[0].title, "链式法则");
  assert.ok(
    linked(all, all[0], [[all[0].key, all.at(-1).key]]).includes(all.at(-1)),
  );
  assert.equal(plan(all, state, Date.now()).length, 12);
  assert.equal(review({}, false, 0).due, 600000);
  assert.equal(review({}, true, 0).due, 86400000);
  assert.equal(plan(items(docs, empty), empty, Date.now()).length, 12);
});
test("tutor supports a local compatible endpoint", async () => {
  const server = http.createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    res.end(
      JSON.stringify({
        choices: [
          { message: { content: JSON.parse(body).messages.at(-1).content } },
        ],
      }),
    );
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try {
    process.env.MODEL_URL = "http://127.0.0.1:" + server.address().port + "/v1";
    assert.equal(await tutor("当前页 9", []), "当前页 9");
  } finally {
    server.close();
  }
});
