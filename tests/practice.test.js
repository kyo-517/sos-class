import test from "node:test";
import assert from "node:assert/strict";
import { practiceLinks } from "../src/practice.ts";
import { bookEntries, filterEntries, recordMistakes } from "../src/notebook.ts";
import { empty, items } from "../src/core.ts";

const page = {
  title: "随机森林",
  question: "随机森林的关键是什么？",
  answer: "集成学习",
  text: "",
  formula: [],
};
const docs = [
  {
    id: "lec",
    name: "分类方法",
    course: "机器学习",
    pages: [page, { ...page, title: "决策树" }],
  },
  {
    id: "sub",
    name: "回放",
    course: "机器学习",
    pages: [
      { ...page, title: "期末重点", stamp: "12:30", sourceKey: "lec:0" },
      { ...page, title: "考前提示", stamp: "12:50" },
    ],
  },
  { id: "other", name: "无关资料", course: "另一门课", pages: [page] },
];
const all = items(docs, empty);
const task = {
  ...page,
  topic: "比较随机森林和决策树",
  signalId: "s",
  refs: ["sub:0", "lec:0", "missing"],
  id: "q",
};
test("source pages precede recordings, deduplicate refs and stay within course", () => {
  const nodes = [
    { id: "wrong", title: "随机森林", refs: ["other:0"] },
    { id: "tree", title: "决策树", refs: ["lec:1"] },
    { id: "forest", title: "随机森林", refs: ["lec:0"] },
  ];
  const links = practiceLinks(all, nodes, task);
  assert.deepEqual(
    links.sources.map((x) => x.key),
    ["lec:0", "sub:0"],
  );
  assert.deepEqual(
    links.nodes.map((x) => x.id),
    ["forest", "tree"],
  );
  assert.deepEqual(
    links.related.map((x) => x.key),
    ["lec:1"],
  );
  assert.deepEqual(
    practiceLinks(all, nodes, { ...task, refs: ["missing"] }).nodes,
    [],
  );
});
test("exam hints can link back to matching lecture titles before graph creation", () => {
  const links = practiceLinks(all, [], { ...task, refs: ["sub:1"] });
  assert.deepEqual(
    links.related.map((x) => x.key),
    ["lec:0", "lec:1"],
  );
});
test("quiz mistakes survive new sessions, deduplicate repeated saves and preserve review status", () => {
  const quiz = (at, correct = false) => ({
    questions: [task],
    answers: [{ at, correct, questionId: "q" }],
  });
  let rows = recordMistakes([], quiz(1));
  rows[0].reviewed = true;
  assert.equal(recordMistakes(rows, quiz(1))[0].reviewed, true);
  rows = recordMistakes(rows, quiz(2));
  assert.equal(rows[0].wrong, 2);
  assert.equal(rows[0].reviewed, false);
  rows = recordMistakes(rows, quiz(3, true));
  assert.equal(rows[0].reviewed, true);
  assert.equal(rows[0].wrong, 2);
  assert.equal(recordMistakes(rows, { answers: [] }).length, 1);
});
test("notebook filters notes by contents, source and page and keeps pinned notes first", () => {
  const state = {
    ...empty,
    marks: {
      "lec:0": { note: "bagging" },
      "lec:1": { note: "Gini 指数", notePinned: true },
      "other:0": { note: "Gini" },
    },
  };
  const rows = bookEntries(items(docs, state), state, "笔记");
  const filter = { tab: "笔记", query: "", course: "机器学习", doc: "lec" };
  assert.deepEqual(
    filterEntries(rows, filter).map((r) => r.page.key),
    ["lec:1", "lec:0"],
  );
  assert.deepEqual(
    filterEntries(rows, { ...filter, query: "gini 第2页" }).map(
      (r) => r.page.key,
    ),
    ["lec:1"],
  );
});

test("replay comparisons find bilingual lecture titles and their graph nodes", () => {
  const slides = [
    { ...page, title: "随机森林 Random forests" },
    { ...page, title: "梯度提升树 Gradient Boosting Decision Tree (GBDT)" },
  ];
  const pool = items(
    [
      { ...docs[0], course: "课件", pages: slides },
      { ...docs[1], course: "课堂回放" },
      docs[2],
    ],
    empty,
  );
  const nodes = slides.map((p, i) => ({
    id: String(i),
    title: p.title,
    kind: "concept",
    refs: ["lec:" + i],
  }));
  const result = practiceLinks(pool, nodes, {
    ...task,
    topic: "随机森林与 GBDT 的区别",
    refs: ["sub:1"],
  });
  assert.deepEqual(
    result.related.map((x) => x.key),
    ["lec:0", "lec:1"],
  );
  assert.deepEqual(
    result.nodes.map((n) => n.id),
    ["0", "1"],
  );
});
