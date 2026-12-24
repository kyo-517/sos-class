import { test } from "node:test";
import assert from "node:assert/strict";
import { empty, items } from "../src/core.ts";
import { goalItems } from "../src/exam.ts";
import { backfill, queryPlan } from "../src/context.ts";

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
