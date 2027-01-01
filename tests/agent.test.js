import test from "node:test";
import assert from "node:assert/strict";
import { zipSync, strToU8 } from "fflate";
import { parse, tutor } from "../server/agent.js";
import { verifyModel } from "../server/model.js";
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
  const requests = [];
  const server = http.createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    requests.push(JSON.parse(body));
    res.end(
      JSON.stringify({
        model: "local-model-2026",
        choices: [
          {
            message: {
              content: [
                { type: "text", text: "当前页 " },
                { type: "text", text: "9" },
              ],
            },
            finish_reason: "stop",
          },
        ],
      }),
    );
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try {
    const result = await tutor("当前页 9", [], {
      base: "http://127.0.0.1:" + server.address().port + "/v1",
      name: "provider-alias",
      key: "",
    });
    assert.deepEqual(result, { text: "当前页 9", model: "local-model-2026" });
    assert.equal(requests[0].model, "provider-alias");
    assert.ok(
      requests[0].messages[0].content.includes("不要使用 Markdown 标题"),
    );
    assert.ok(!("enable_thinking" in requests[0]));
  } finally {
    server.close();
  }
});
test("tutor follows common compatible-endpoint differences without vendor coupling", async () => {
  const requests = [];
  const server = http.createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    const payload = JSON.parse(body);
    requests.push(payload);
    if ("max_tokens" in payload) {
      res.statusCode = 400;
      res.setHeader("Content-Type", "application/json");
      return res.end(
        JSON.stringify({
          error: {
            message:
              "Unsupported parameter: 'max_tokens'. Use 'max_completion_tokens' instead.",
          },
        }),
      );
    }
    res.end(
      JSON.stringify({
        choices: [{ message: { content: "OK" }, finish_reason: "stop" }],
      }),
    );
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try {
    const result = await tutor("测试", [], {
      base: "http://127.0.0.1:" + server.address().port + "/v1",
      name: "reasoning-model",
      key: "",
    });
    assert.equal(result.text, "OK");
    assert.equal(result.model, "reasoning-model");
    assert.equal(requests.length, 2);
    assert.ok("max_tokens" in requests[0]);
    assert.ok("max_completion_tokens" in requests[1]);
    assert.ok(!("max_tokens" in requests[1]));
  } finally {
    server.close();
  }
});
test("model errors describe any provider without leaking vendor-specific guidance", async () => {
  const server = http.createServer(async (req, res) => {
    for await (const chunk of req) void chunk;
    res.statusCode = 429;
    res.setHeader("Content-Type", "application/json");
    res.end(
      JSON.stringify({
        error: { code: "insufficient_quota", message: "billing limit reached" },
      }),
    );
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try {
    await assert.rejects(
      tutor("测试", [], {
        base: "http://127.0.0.1:" + server.address().port + "/v1",
        name: "another-model",
        key: "",
      }),
      (error) => /额度不足/.test(error.message) && !/百炼/.test(error.message),
    );
  } finally {
    server.close();
  }
});
test("connection test falls back to chat when a compatible gateway has no models endpoint", async () => {
  const requests = [];
  const server = http.createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    requests.push({ method: req.method, url: req.url, body });
    if (req.method === "GET" && req.url === "/v1/models") {
      res.statusCode = 404;
      return res.end();
    }
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ choices: [{ message: { content: "OK" } }] }));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try {
    const message = await verifyModel({
      base: "http://127.0.0.1:" + server.address().port + "/v1",
      name: "chat-only-model",
      key: "",
    });
    assert.equal(message, "连接成功，模型已返回响应");
    assert.equal(requests.length, 2);
    assert.equal(requests[1].method, "POST");
    assert.equal(JSON.parse(requests[1].body).model, "chat-only-model");
  } finally {
    server.close();
  }
});

test("Qwen flash batches reserve space for JSON without changing normal chat", async () => {
  const requests = [];
  const server = http.createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    const payload = JSON.parse(body);
    requests.push(payload);
    if (requests.length === 2 && payload.enable_thinking === false) {
      res.statusCode = 422;
      return res.end(
        JSON.stringify({ error: { message: "Unsupported enable_thinking" } }),
      );
    }
    res.end(JSON.stringify({ choices: [{ message: { content: "[]" } }] }));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try {
    const config = {
      base: "http://127.0.0.1:" + server.address().port + "/v1",
      name: "qwen4-max",
      key: "",
    };
    await tutor("追问", [], config);
    await tutor("出题", [], config, 5500, undefined, "flashcards");
    await tutor("复核", [], config, 4000, undefined, "flashcards");
    await tutor(
      "出题",
      [],
      { ...config, name: "provider-alias" },
      5500,
      undefined,
      "flashcards",
    );
    assert.deepEqual(
      requests.map((r) => r.enable_thinking),
      [undefined, false, undefined, false, undefined],
    );
  } finally {
    server.close();
  }
});

test("GLM-5.4 lowers reasoning effort for card batches and retries unsupported options", async () => {
  const requests = [];
  const server = http.createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    requests.push(JSON.parse(body));
    if (requests.length === 2) {
      res.statusCode = 400;
      return res.end(
        JSON.stringify({ error: { message: "unsupported reasoning_effort" } }),
      );
    }
    res.end(JSON.stringify({ choices: [{ message: { content: "[]" } }] }));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try {
    const config = {
      base: "http://127.0.0.1:" + server.address().port + "/v1",
      name: "glm-5.4",
    };
    await tutor("追问", [], config);
    await tutor("出题", [], config, 7200, undefined, "flashcards");
    await tutor(
      "复核",
      [],
      { ...config, name: "ZHIPU/GLM-5.4" },
      4000,
      undefined,
      "flashcards",
    );
    assert.deepEqual(
      requests.map((r) => r.reasoning_effort),
      [undefined, "low", undefined, "low"],
    );
    assert.ok(requests.every((r) => !("enable_thinking" in r)));
    assert.deepEqual(
      requests.map((r) => r.max_tokens),
      [2400, 7200, 7200, 4000],
    );
  } finally {
    server.close();
  }
});

test("explanations retry a length cutoff once, never splice broken math or repeat structured calls", async (t) => {
  const requests = [];
  const replies = [];
  const server = http.createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    requests.push(JSON.parse(body));
    const [content, finish_reason] = replies.shift() ?? ["unexpected", "stop"];
    if (content === null) {
      res.statusCode = 429;
      return res.end("{}");
    }
    res.end(JSON.stringify({
      choices: [{ message: { content, reasoning_content: "hidden" }, finish_reason }],
    }));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => server.close());
  const config = {
    base: "http://127.0.0.1:" + server.address().port + "/v1",
    name: "glm-5.4",
  };
  const ask = (purpose = "explanation") =>
    tutor("为什么这样做？", [], config, 8000, undefined, purpose);
  replies.push(["所以 $Y", "length"], ["完整的 $Y$。", "stop"]);
  assert.deepEqual(await ask(), { text: "完整的 $Y$。", model: config.name });
  assert.equal(requests.length, 2);
  assert.equal(requests[0].max_tokens, 8000);
  assert.equal(requests[0].reasoning_effort, "low");
  assert.match(requests[1].messages[0].content, /超过了长度/);
  assert.doesNotMatch(JSON.stringify(requests[1]), /所以|hidden/);
  replies.push(["第一段未完", "length"], ["仍未", "length"]);
  assert.equal((await ask()).truncated, true);
  assert.equal(requests.length, 4);
  replies.push(["保留正文", "length"], [null]);
  assert.deepEqual(await ask(), { text: "保留正文", model: config.name, truncated: true });
  replies.push(["", "length"], ["完整正文", "stop"]);
  assert.equal((await ask()).text, "完整正文");
  replies.push(["[]", "length"]);
  assert.equal((await ask("flashcards")).text, "[]");
  assert.equal(requests.length, 9);
  replies.push(["", "length"], ["", "length"]);
  await assert.rejects(ask(), /未返回可读正文/);
  assert.equal(requests.length, 11);
});
