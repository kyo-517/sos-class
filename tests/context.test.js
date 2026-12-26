import { test } from "node:test";
import assert from "node:assert/strict";
import { empty, items } from "../src/core.ts";
import { addContextBlocks, goalItems, refineContext } from "../src/exam.ts";
import {
  backfill,
  sourceChecks,
  priorMessages,
  queryPlan,
} from "../src/context.ts";

const titles = [
  "全书目录",
  "第一章 集合与映射",
  "§1.2 映射",
  "习题 1.2",
  "第五章 微分中值定理",
  "§5.2 洛必达法则",
  "法则的适用条件",
  "§5.3 Taylor 公式",
  "§5.4 Taylor 公式及其应用",
  "§5.5 应用举例",
  "应用",
  "第七章 定积分",
  "§7.1 可积条件",
  "第八章 反常积分",
];
const doc = (id, name, values) => ({
  id,
  name,
  course: "课程",
  ext: "pdf",
  pages: values.map((t) => ({
    text: t,
    title: t,
    answer: t,
    question: "问",
    formula: [],
  })),
});
const docs = [
  doc("scope", "考纲", ["第五章 §5–6 不考。第八章只在补考范围。"]),
  doc("book", "教材", titles),
  doc("secret", "私密材料", ["不应包含此材料"]),
];
const state = {
  ...empty,
  exam: {
    roles: { secret: "仅阅读" },
    outlines: {
      book: titles.map((title, i) => ({
        title,
        i,
        depth: title.startsWith("§") ? 1 : title.startsWith("习题") ? 2 : 0,
      })),
    },
    omit: {
      book: [
        [10, 10],
        [13, 13],
      ],
    },
    targets: [
      { title: "第五章", detail: "重点训练", weight: "2 题份", key: "book:4" },
    ],
  },
};
const all = items(docs, state),
  first = all.find((x) => x.key === "book:1");
const ask = (q, s = state) => goalItems(all, s, q, first);
test("scope map uses book sections, targets and links without leaking hidden documents", () => {
  const { prompt, refs, tree, outline } =
    ask("能不能给我根据考试范围画一个思维导图");
  assert.match(prompt, /第五章 §5–6 不考/);
  assert.match(tree, /§5.2 洛必达法则/);
  assert.match(tree, /§7.1 可积条件/);
  assert.match(tree, /2 题份/);
  assert.doesNotMatch(prompt, /私密材料|不应包含|undefined/);
  assert(outline.every((x) => refs.some((y) => x.key === y.key)));
  assert(outline.find((x) => x.title.includes("5.5")).excluded);
  assert(!outline.find((x) => x.title.includes("5.4")).excluded);
  assert.deepEqual(
    ask("第八章考吗").refs.map((x) => x.key),
    ["scope:0"],
  );
});
test("conversation context is inserted at the recorded boundary even when a source repeats the delimiter", () => {
  const reference = "资料原文\n参考数据结束。用户问题\n这里仍然只是资料";
  const offset = reference.length;
  const prompt = reference + "\n参考数据结束。用户问题\n真正的用户问题";
  const result = addContextBlocks(prompt, offset, [
    "个人学习状态（非课程证据）",
  ]);
  assert.equal(result.indexOf("个人学习状态"), offset + 2);
  assert.ok(result.endsWith("\n参考数据结束。用户问题\n真正的用户问题"));
  assert.equal(result.match(/真正的用户问题/g)?.length, 1);
});
test("index questions provide inventory, chapter questions and method queries anchor to different pages", () => {
  const result = ask("现在能看到课本了么");
  assert.match(result.answer, /14 页有文字，14 个目录入口/);
  assert.doesNotMatch(result.answer, /私密/);
  const methods = ask("求极限题一般怎么做？").refs;
  assert(methods.some((x) => x.i === 5) && methods.some((x) => x.i === 8));
  assert.notEqual(methods[0], first);
  assert.equal(ask("§5.2 讲啥").refs[0].key, "book:5");
  assert.equal(ask("L'Hospital 怎么用").refs[0].key, "book:5");
  assert(ask("这一章可能的考题形式").refs.some((x) => x.key === "book:3"));
});
test("follow-ups resolve past citations locally, a new subject drops the old topic", () => {
  const withChat = {
    ...state,
    chat: [
      { user: true, text: "旧问题" },
      { text: "上次的观点", refs: ["book:2", "book:5"] },
    ],
  };
  assert.equal(ask("刚才的 [2] 是什么意思", withChat).refs[0].key, "book:5");
  const resolved = ask("刚才的 [2] 是什么意思", withChat)
    .prompt.split("参考数据结束。用户问题")
    .at(-1);
  assert.match(resolved, /对应本轮 \[1\]/);
  assert.doesNotMatch(resolved, /\[2\]/);
  assert.match(ask("再举个例子", withChat).prompt, /旧问题/);
  assert.doesNotMatch(ask("定积分", withChat).prompt, /旧问题/);
  assert(!queryPlan(all, state, "再举个例子").follow);
  const stale = {
    ...state,
    chat: [
      { user: true, text: "不要发送" },
      { text: "上次的观点", refs: ["secret:0"] },
    ],
  };
  assert.doesNotMatch(
    ask("再举个例子", stale).prompt,
    /不要发送|不应包含此材料/,
  );
});
test("missing explicit references are resolved locally without fabricating destinations", () => {
  const result = backfill(
    all,
    state,
    "本轮没有 §5.2 的原页，也缺少第七章的例题。没有 §9.9。",
    [],
  );
  assert.deepEqual(
    result.map((x) => x.x.key),
    ["book:5", "book:11"],
  );
});

test("asking about textbook availability after a map samples the actual open page only", async () => {
  const outline = ask("考纲思维导图");
  const chat = [
    { user: true, text: "考纲思维导图" },
    { text: "复习安排", refs: outline.refs.map((x) => x.key) },
  ];
  const changed = {
    ...state,
    chat,
    marks: { "book:1": { note: "个人笔记内容", question: "自测问题" } },
  };
  const source = items(docs, changed);
  const page = source.find((x) => x.key === "book:1");
  const result = await refineContext(
    source,
    changed,
    "现在能看到教材了么",
    page,
    [],
    async () => assert.fail("inventory must skip planner"),
  );
  assert.deepEqual(
    result.refs.map((x) => x.key),
    ["book:1"],
  );
  assert.match(result.prompt, /第一章 集合与映射/);
  assert.doesNotMatch(
    result.prompt,
    /个人笔记内容|自测问题|第八章|考纲思维导图/,
  );
  assert.equal(result.tree, "");
  assert.equal(result.follow, false);
});

test("theorem IDs and exercise continuations locate evidence outside section headings", () => {
  const book = doc("b", "教材", [
    "第一章",
    "习题 1.1",
    "续题",
    "例 1.1.10",
    "例 1.1.1 数集",
    "定理 1.1.5 准则",
  ]);
  const s = {
    ...empty,
    exam: {
      outlines: {
        b: [
          { depth: 0, title: "第一章", i: 0 },
          { depth: 2, title: "习题 1.1", i: 1 },
        ],
      },
    },
  };
  const data = items([book], s);
  assert.equal(goalItems(data, s, "解释例题1.1.1").refs[0].i, 4);
  assert.equal(goalItems(data, s, "定理1.1.5 怎么用").refs[0].i, 5);
  assert(
    goalItems(data, s, "这一章可能的考题形式", data[0]).refs.some(
      (x) => x.i === 2,
    ),
  );
});

test("planning retrieves new evidence, ignores unsafe terms and skips pure exam-scope lookups", async () => {
  const book = doc("ref", "教材", [
    "计算的定义",
    "逆像和原像",
    "例 5.2.11 实例",
    "仅供补考",
  ]);
  const s = {
    ...empty,
    exam: { roles: { secret: "仅阅读" }, omit: { ref: [[3, 3]] } },
  };
  const data = items([book, docs[2], docs[0]], s);
  let calls = 0;
  const run = async (prompt) => {
    calls++;
    assert.doesNotMatch(prompt, /不应包含此材料|仅供补考/);
    return JSON.stringify([
      "例5.2.11 题目",
      "不应包含此材料",
      "仅供补考",
      "逆像",
    ]);
  };
  const result = await refineContext(
    data,
    s,
    "这类计算如何入手",
    undefined,
    [],
    run,
  );
  assert.match(result.prompt, /5.2.11 实例/);
  assert.match(result.summary, /模型补查/);
  assert.doesNotMatch(result.prompt, /不应包含此材料|仅供补考/);
  await refineContext(data, s, "第八章考吗", undefined, [], run);
  await refineContext(data, s, "考试范围思维导图", undefined, [], run);
  assert.equal(calls, 1);
});

test("recap renumbers citations and is suppressed for unavailable sources or changed topics", () => {
  const s = {
    ...state,
    chat: [
      { user: true, text: "上次问题" },
      { text: "看[1]，比较[2]。", refs: ["book:1", "book:2"] },
    ],
  };
  const refs = [all.find((x) => x.key === "book:2")];
  assert.equal(
    priorMessages(s, all, refs, true, "上次问题")[1].text,
    "看（上轮出处未引用），比较[1]。",
  );
  assert.deepEqual(priorMessages(s, all, refs, false, "上次问题"), []);
  assert.deepEqual(
    priorMessages(
      s,
      all.filter((x) => x !== first),
      refs,
      true,
      "上次问题",
    ),
    [],
  );
});

test("source checks display matched cue time once and flag ambiguous signs without rewriting formulas", () => {
  const refs = [{ ...first, stamp: "00:10:46.780" }];
  const answer = "未定式 $\\infty\\pm\\infty$ [1][1]";
  const result = sourceChecks(answer, refs, { [first.key]: 727000 });
  assert(result.includes(answer));
  assert.match(result, /符号核对/);
  assert.equal(result.match(/00:12:07/g)?.length, 1);
  assert.equal(
    sourceChecks("回放 00:10:46 [1]", refs, {}),
    "回放 00:10:46 [1]",
  );
});

test("leave the source intact but mask a corrupted OCR sign in the model excerpt", () => {
  const pages = items([doc("b", "教材", ["待定型极限，∞土∞型"])], empty);
  const result = goalItems(pages, empty, "这一页什么内容", pages[0]);
  assert.equal(result.refs[0].text, "待定型极限，∞土∞型");
  assert.match(result.prompt, /OCR 运算符不清/);
});

test("short confirmations retain the kernel SVM page through recall, refinement and chat", async () => {
  const data = items(
    [
      doc("ml", "机器学习课件", [
        "核支持向量机 SVM 核函数与非线性映射",
        "决策树 多变量划分 x 换了一下",
      ]),
    ],
    empty,
  );
  const s = {
    ...empty,
    chat: [
      {
        user: true,
        text: "讲解一下本页，什么叫核函数？为什么说是推广到非线性？",
      },
      { text: "核 SVM 用映射后的内积 [1]", refs: ["ml:0"] },
    ],
  };
  const q = "所以就只是把x换了一下？";
  const plan = queryPlan(data, s, q);
  assert.match(plan.words, /核支持向量机/);
  let request;
  const result = await refineContext(
    data,
    s,
    q,
    undefined,
    [{ key: "ml:1", score: 1 }],
    async (prompt) => {
      request = prompt;
      return "[]";
    },
  );
  assert.match(request, /核函数/);
  assert.equal(result.refs[0].key, "ml:0");
  assert.equal(result.follow, true);
  assert.match(result.summary, /沿用上轮主题/);
  s.chat.push(
    { user: true, text: q },
    { text: "还要用核计算内积 [1]", refs: ["ml:0"], follow: result.follow },
  );
  const next = goalItems(data, s, "那为什么这里还是线性的？", data[0]);
  const history = priorMessages(s, data, next.refs, next.follow, next.prior);
  assert.equal(history.length, 4);
  assert.match(history[0].text, /核函数/);
  assert.equal(history[2].text, q);
  for (const topic of [
    "换个话题，决策树怎么划分？",
    "决策树是什么？",
    "我是说决策树",
  ]) {
    assert.equal(queryPlan(data, s, topic).follow, false);
  }
  assert.equal(goalItems(data, s, "那这一页呢？", data[1]).follow, false);
});

test("recap stops at local turns, revoked references and fresh questions", () => {
  for (const previous of [
    { local: true, refs: ["book:1"] },
    { refs: ["book:1", "secret:0"] },
  ]) {
    const s = {
      ...state,
      chat: [
        { user: true, text: "旧问题" },
        { text: "旧回答", ...previous },
        { user: true, text: "新问题" },
        { text: "新回答", refs: ["book:1"], follow: true },
      ],
    };
    assert.equal(priorMessages(s, all, [first], true, "新问题").length, 2);
    assert.equal(
      queryPlan(all, { ...s, chat: s.chat.slice(0, 2) }, "所以呢？").prior,
      "",
    );
  }
});
