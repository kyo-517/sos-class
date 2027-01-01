import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { execFile } from "node:child_process";
import { empty, items, isGuideCard, plan } from "../src/core.ts";
import { nodeQuestions, nodeResources } from "../src/nodeStudy.ts";
import { studyDeck } from "../src/agent/deck.ts";
import {
  buildKnowledgeGraph,
  knowledgeRevision,
  knowledgeEvidence,
} from "../src/agent/knowledge.ts";
import {
  studySourceBatch,
  validateLibrary,
} from "../src/agent/libraryImport.ts";

const page = (title, text) => ({
  title,
  text,
  formula: [],
  question: "",
  answer: "",
});
const book = {
  id: "b",
  course: "微积分",
  name: "微积分教材",
  ext: "pdf",
  pages: [
    page(
      "第 1 页",
      "引理1.1.1（费马引理）可导函数在区间内部的极值点处导数为零。",
    ),
    page(
      "第 2 页",
      "定理1.1.2（罗尔定理）闭区间上连续、开区间内可导、端点值相等。证明利用费马引理。",
    ),
    page("连续性", "函数的连续性有很多等价条件。"),
    page("一致连续性", "函数的一致连续性有很多等价条件。"),
  ],
};
const lecture = {
  id: "v",
  course: "微积分",
  name: "课堂录音",
  ext: "lesson",
  pages: [
    "真是被他给忽悠了",
    "我今天把那书借来了",
    "好啊，那我们再接着看",
    "期末不考",
    "被排除的定理",
  ].map((title) => ({
    ...page(title, "字幕主题 " + title),
    transcript: title,
    stamp: "00:00:01",
  })),
};
const docs = [lecture, book];
const all = items(docs, empty);
const sample = () => ({
  version: 1,
  entry: "rolle",
  nodes: [
    {
      id: "fermat",
      title: "费马引理",
      section: "微分中值定理",
      kind: "concept",
      formula: "f'(c)=0",
      refs: ["b:0"],
      keywords: ["驻点"],
      guide: {
        conditions: "内点取极值，且在这一点可导。",
        use: "求可导函数的内部极值候选点。",
        proofTask: "内点可导极大值为何是驻点？",
        proof: "左右差商一侧非负，一侧非正。极限相等，只能为零。",
        question: "$x^2$ 在哪里取最小值？",
        solution: "$x=0$ 时取到下界零。",
      },
    },
    {
      id: "rolle",
      title: "罗尔定理",
      section: "微分中值定理",
      kind: "formula",
      formula: "\\exists c\\in(a,b),\\quad f'(c)=0",
      refs: ["b:1", "b:0"],
      keywords: ["Rolle"],
      guide: {
        conditions: "闭区间连续、内部可导且端点等高。",
        use: "由两个零点得到导数零点。",
        proofTask: "如何从费马引理推出罗尔定理？",
        proof: "常数函数显然。否则最值之一在内部取得，应用费马引理。",
        question: "$|x|$ 在 $[-1,1]$ 上能用此定理吗？",
        solution: "零点不可导，条件不满足。",
      },
    },
  ],
  edges: [
    {
      from: "rolle",
      to: "fermat",
      type: "prerequisite",
      label: "证明用到",
      reverseLabel: "用来证明",
    },
  ],
  evidence: {
    "b:0": "可导函数在区间内部的极值点处导数为零",
    "b:1": "闭区间上连续、开区间内可导、端点值相等",
  },
});

test("mixed courses ignore subtitle chatter, pull named theorems from text and link only explicit use", () => {
  const graph = buildKnowledgeGraph(all, empty);
  assert.deepEqual(
    graph.nodes.map((x) => x.title).sort(),
    ["费马引理", "罗尔定理", "连续性", "一致连续性"].sort(),
  );
  assert.equal(graph.edges.length, 1);
  const [edge] = graph.edges;
  assert.equal(graph.nodes.find((n) => n.id === edge.from).title, "罗尔定理");
  assert.equal(graph.nodes.find((n) => n.id === edge.to).title, "费马引理");
  assert.equal(edge.label, "用到");
  const changed = all.map((x) => ({
    ...x,
    text: x.text.replace("证明利用", "另见"),
  }));
  assert.notEqual(
    knowledgeRevision(all, empty),
    knowledgeRevision(changed, empty),
  );
  assert.equal(buildKnowledgeGraph(changed, empty).edges.length, 0);
  assert.equal(
    buildKnowledgeGraph(
      items([{ ...lecture, pages: lecture.pages.slice(0, 4) }], empty),
      empty,
    ).nodes.length,
    0,
  );
});

test("reviewed cards on scanned pages remain eligible for the daily plan and spaced review", () => {
  const scanned = all.map((x) => ({ ...x, ocrDone: true }));
  const library = validateLibrary(sample(), scanned, empty);
  const state = {
    ...empty,
    agent: { studyLibrary: library },
    studio: { goal: 2 },
  };
  const deck = studyDeck(scanned, state);
  const today = plan(deck, state, Date.now());
  assert.equal(today.length, 2);
  assert.ok(today.every(isGuideCard));
  const repeat = {
    ...state,
    marks: { [today[0].key]: { due: 1 } },
    studio: { goal: 0 },
  };
  assert.deepEqual(
    plan(studyDeck(scanned, repeat), repeat, Date.now()).map((x) => x.key),
    [today[0].key],
  );
});

test("checked guides restore deterministically with their original source order, drills and marks", () => {
  const data = sample();
  data.agent = { knowledgeProgress: { rolle: { level: 10 } } };
  data.nodes[0].external = { url: "https://example.com" };
  const library = validateLibrary(data, all, empty);
  assert.equal(library.agent, undefined);
  assert.equal(library.nodes[0].external, undefined);
  const state = {
    ...empty,
    agent: { studyLibrary: library },
    marks: { "guide:rolle:证明": { level: 3 } },
  };
  const graph = buildKnowledgeGraph(all, state, 1);
  assert.deepEqual(
    buildKnowledgeGraph(
      all,
      { ...state, agent: { ...state.agent, knowledge: graph } },
      1,
    ),
    graph,
  );
  assert.equal(graph.entry, "rolle");
  assert.equal(graph.edges[0].reverseLabel, "用来证明");
  const node = graph.nodes[1];
  const resources = nodeResources(all, state, node);
  assert.deepEqual(
    resources.sources.map((x) => x.key),
    node.refs,
  );
  assert.deepEqual(
    knowledgeEvidence(node, all, state).map((x) => x.item.key),
    node.refs,
  );
  assert.deepEqual(
    nodeQuestions(node, resources)
      .filter((q) => q.selfAssess)
      .map((q) => q.angle),
    ["条件", "应用", "证明"],
  );
  assert.equal(resources.cards[2].m.level, 3);
  assert.equal(
    studyDeck(all, state).filter((c) => c.key.startsWith("guide:")).length,
    6,
  );
  const omitted = { ...state, exam: { omit: { b: [[1, 1]] } } };
  const filtered = buildKnowledgeGraph(all, omitted);
  assert.notEqual(filtered.revision, graph.revision);
  assert.equal(filtered.entry, "fermat");
  assert.equal(filtered.edges.length, 0);
  assert.equal(knowledgeEvidence(node, all, omitted).length, 0);
  assert.equal(
    studyDeck(all, omitted).filter((c) => c.key.startsWith("guide:")).length,
    3,
  );
  assert.deepEqual(buildKnowledgeGraph(all, state, 1), graph);
});

test("reject bad evidence, malformed content, weak links and broken topology before saving", () => {
  for (const [edit, why] of [
    [(d) => (d.nodes[0].title = "真是被他给忽悠了"), /标题/],
    [(d) => (d.nodes[0].guide.proof = "暂无可靠的解释"), /proof/],
    [(d) => (d.nodes[1].guide.solution = "$x=1"), /分隔符/],
    [(d) => (d.nodes[0].formula = "a="), /公式/],
    [(d) => (d.nodes[0].formula = "\\nonexistentcommand{x}"), /公式/],
    [(d) => (d.nodes[0].id = "rolle"), /重复/],
    [(d) => (d.evidence["b:0"] = "引文并不存在于教材的原文之中"), /引文/],
    [(d) => (d.edges[0].label = "共同关键词"), /正向关系/],
    [(d) => (d.edges[0].label = "相关知识点"), /请写明具体/],
    [(d) => delete d.edges[0].reverseLabel, /反向关系/],
    [(d) => (d.edges[0].to = "missing"), /未知节点/],
    [
      (d) => d.edges.push({ ...d.edges[0], from: "fermat", to: "rolle" }),
      /重复连线/,
    ],
    [(d) => (d.edges = []), /没有与其他/],
  ]) {
    const input = sample();
    edit(input);
    assert.throws(() => validateLibrary(input, all, empty), why);
  }
  const hidden = { ...empty, exam: { roles: { b: "仅阅读" } } };
  assert.throws(() => validateLibrary(sample(), all, hidden), /来源/);
  assert.ok(
    studySourceBatch(all, hidden).pages.every((p) => p.role === "课堂回放"),
  );
  assert.equal(studySourceBatch(all, empty).pages[0].key, "b:0");
  assert.throws(() => studySourceBatch(all, empty, -1), /offset/);
});

test("CLI checks and MCP save use one contract, preserve unrelated state, export and reproduce", async (t) => {
  let state = {
    ...empty,
    _revision: 2,
    chat: [{ text: "保留" }],
    agent: { knowledgeProgress: { rolle: { level: 2 } } },
  };
  let writes = 0;
  const server = createServer(async (req, res) => {
    const path = req.url.split("?")[0];
    if (path === "/api/state" && req.method === "POST") {
      let body = "";
      for await (const chunk of req) body += chunk;
      state = JSON.parse(body);
      writes++;
    }
    const response = {
      "/api/spaces": { spaces: [{ id: "isolated", name: "测试课" }] },
      "/api/docs": { docs },
      "/api/state": state,
    }[path];
    if (!response) res.statusCode = 404;
    res.end(JSON.stringify(response || { error: "unexpected path" }));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const env = {
    ...process.env,
    SOS_CLASS_URL: "http://127.0.0.1:" + server.address().port,
  };
  const run = (args, stdin) =>
    new Promise((resolve, reject) => {
      const child = execFile(
        process.execPath,
        ["tools/agent.mjs", ...args],
        { env },
        (err, stdout) => {
          if (err) reject(new Error(stdout || err.message));
          else resolve(JSON.parse(stdout));
        },
      );
      child.stdin.end(stdin ? JSON.stringify(stdin) + "\n" : "");
    });
  const call = (action, library) =>
    run(["mcp"], {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: {
        name: "study_library",
        arguments: { course: "测试课", action, library },
      },
    }).then((r) => r.result);
  const input = sample();
  const report = await run(
    [
      "study_library",
      JSON.stringify({ course: "测试课", action: "check", library: "-" }),
    ],
    input,
  );
  assert.equal(report.saved, false);
  assert.equal(report.cards, 6);
  assert.equal((await call("save", { ...input, edges: [] })).isError, true);
  assert.equal(writes, 0);
  const stored = await call("save", input);
  assert.equal(JSON.parse(stored.content[0].text).saved, true);
  assert.equal(writes, 1);
  assert.equal(state._revision, 2);
  assert.equal(state.agent.knowledgeProgress.rolle.level, 2);
  assert.equal(state.chat[0].text, "保留");
  const backup = await run([
    "study_library",
    JSON.stringify({ course: "测试课", action: "export" }),
  ]);
  assert.deepEqual(backup, input);
  const restored = {
    ...empty,
    agent: { studyLibrary: validateLibrary(backup, all, empty) },
  };
  assert.deepEqual(
    buildKnowledgeGraph(all, restored, state.agent.knowledge.createdAt),
    state.agent.knowledge,
  );
});
