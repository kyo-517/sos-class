import test from "node:test";
import assert from "node:assert/strict";
import { empty, items, review, plan } from "../src/core.ts";
import {
  nodeResources,
  nodeQuestions,
  startNodeQuiz,
  commitNodeQuiz,
} from "../src/nodeStudy.ts";
import { bookEntries } from "../src/notebook.ts";
import { studyDeck, duplicate } from "../src/agent/deck.ts";
import { extractFacts, genericQuestion } from "../src/agent/facts.ts";
import { parseQuestions, questionSources } from "../src/agent/questionSet.ts";
import { buildQuiz, gradeQuizAnswer, answerQuiz } from "../src/agent/tutor.ts";
import { concept } from "../server/agent.js";

const title = "学习任务的类型 Types of Learning Tasks";
const description =
  "• Supervised learning\n– Infer a function from labeled training data.\n• Unsupervised learning\n– Find hidden structure in unlabeled data.\n• Reinforcement learning\n– Learn a policy that maximizes rewards.";
const taxonomy =
  "Supervised learning Unsupervised learning\nclassification regression clustering dimensionality reduction\nDiscreteContinuous";
const page = (name, body) => ({
  title: name,
  text: name + "\n" + body,
  question: "如何解释「" + name + "」？请回忆本页的关键要点。",
  answer: body,
  formula: [],
});
const docs = [
  {
    id: "a",
    name: "讲义",
    course: "ML",
    ext: "pdf",
    pages: [page(title, description), page(title, taxonomy)],
  },
  {
    id: "b",
    name: "习题",
    course: "ML",
    ext: "pdf",
    pages: [
      page("学习任务类型 Types of learning task", taxonomy),
      page("线性回归", "线性回归用于预测目标变量。"),
    ],
  },
];
const all = items(docs, empty);
const node = {
  title,
  id: "types",
  refs: all.map((x) => x.key),
  summaryEvidence: ["b:1"],
  kind: "concept",
  summary: "",
};
const state = { ...empty, agent: { knowledge: { nodes: [node] } } };
test("legacy templates become distinct facts; repeated bilingual slides retain both citations", () => {
  const resources = nodeResources(all, state, node);
  assert.equal(resources.cards.length, 6);
  assert.equal(new Set(resources.cards.map((x) => x.card.angle)).size, 6);
  assert.ok(
    resources.cards.every(
      (x) => !genericQuestion(x.question) && !x.card.refs.includes("b:1"),
    ),
  );
  assert.deepEqual(
    resources.cards.find((x) => x.card.angle === "任务归类").card.refs,
    ["a:1", "b:0"],
  );
  const quiz = nodeQuestions(node, resources);
  assert.equal(quiz.length, 5);
  assert.ok(
    quiz.every((q) => !resources.cards.some((c) => c.question === q.question)),
  );
  const transfer = quiz.find((q) => q.question.includes("成交价"));
  assert.ok(gradeQuizAnswer(transfer, "回归、分类").correct);
  assert.ok(!gradeQuizAnswer(transfer, "分类、回归").correct);
  assert.ok(
    !gradeQuizAnswer(
      quiz.find((q) => q.answer === "监督学习"),
      "无监督学习",
    ).correct,
  );
  assert.ok(
    buildQuiz(all, state, { count: 8 }).questions.every(
      (q) => !genericQuestion(q.question),
    ),
  );
});
test("one concept's multiple recall targets have independent due dates and real sources", () => {
  const deck = studyDeck(all, state);
  const x = deck[1];
  assert.notEqual(x.key, deck[0].key);
  const next = { ...state, marks: { [x.key]: review({}, false, 100) } };
  const changed = items(docs, next);
  const rows = bookEntries(changed, next, "错题");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].question, x.question);
  assert.equal(rows[0].items[0].key, "a:0");
  assert.equal(studyDeck(changed, next)[0].m.wrong, undefined);
  assert.equal(plan(studyDeck(changed, next), next, 1000)[0].key, x.key);
  assert.equal(nodeResources(changed, next, node).mistakes.length, 1);
});
test("manual content wins; duplicates in another course and distinct calculations remain separate", () => {
  const same = [...docs, { ...docs[0], id: "z", course: "数据挖掘" }];
  const next = {
    ...empty,
    marks: {
      "a:0": { question: "标注信息有什么用途？", answer: "提供训练目标" },
    },
  };
  const cards = studyDeck(items(same, next), next);
  assert.equal(
    cards.find((x) => x.key === "a:0").question,
    "标注信息有什么用途？",
  );
  assert.ok(cards.some((x) => x.d.id === "z"));
  assert.ok(
    duplicate(
      { question: "请问，学习任务的类型？", answer: "三种" },
      { question: "学习任务类型", answer: "三种" },
    ),
  );
  assert.ok(
    !duplicate(
      { question: "计算 x=3 的结果", answer: "2" },
      { question: "计算 x=4 的结果", answer: "2" },
    ),
  );
});
test("unusable titles and ambiguous equations never generate a placeholder", () => {
  assert.equal(concept("目录", "目录").question, "");
  assert.equal(
    extractFacts({ text: "", title: "示例", formula: ["y = a = b"] }).length,
    0,
  );
  const facts = extractFacts(
    page(
      "页面置换",
      "当缺页发生时，系统调入缺失的页面。\n步骤：选取淘汰页 → 写回脏页 → 装入新页",
    ),
  );
  assert.ok(facts.some((f) => f.angle === "条件推断"));
  assert.ok(facts.some((f) => f.angle === "步骤"));
});
test("new rounds prefer an unseen angle after the previous set is solved", () => {
  const q = nodeQuestions(node, nodeResources(all, state, node));
  let next = startNodeQuiz(state, node.id, q, 100);
  q.forEach((task, i) => {
    next = commitNodeQuiz(
      next,
      node.id,
      answerQuiz(next.agent.nodeQuizzes.types, task.answer, 101 + i).session,
    );
  });
  const round = nodeQuestions(node, nodeResources(all, next, node));
  assert.ok(!q.some((task) => task.question === round[0].question));
});
test("optional model additions require real source quotes, unique tasks and gradable answers", () => {
  const sources = questionSources(node, all);
  const row = {
    question: "标签来自何处？",
    answer: "训练样本。",
    angle: "应用",
    source: 1,
    quote: "Infer a function from labeled training data.",
    test: {
      question: "如何为邮件分类器准备训练集？",
      answer: "为样本标注类别。",
      points: ["标注"],
    },
  };
  const parsed = parseQuestions(
    JSON.stringify([
      row,
      row,
      { ...row, source: 55 },
      { ...row, quote: "没有出现在课件里的虚构内容" },
    ]),
    node,
    sources,
    [],
  );
  assert.equal(parsed.length, 1);
  const next = {
    ...state,
    agent: { ...state.agent, practiceSets: { types: parsed } },
  };
  const resources = nodeResources(all, next, node);
  assert.ok(resources.cards.some((x) => x.question === row.question));
  assert.ok(
    nodeQuestions(node, resources).some(
      (x) => x.question === row.test.question,
    ),
  );
  assert.equal(
    parseQuestions(JSON.stringify([row]), node, sources, resources.cards)
      .length,
    0,
  );
});

test("headings identify the methods, with a single ordered comparison and no fragment cards", () => {
  const slide = page(
    "参数更新",
    "1. 批量梯度下降(BGD)\n怎么做：用全部训练数据计算梯度\n优点：更新稳定\n2. 随机梯度下降(SGD)\n怎么做：用一个样本计算梯度\n优点：速度快\n简单来说就是多类别的回归\n机制：在每一次划分前进行评估（或",
  );
  const deck = studyDeck(items([{ ...docs[0], pages: [slide] }], empty), empty);
  assert.equal(deck.length, 4);
  assert.equal(deck.filter((c) => c.card.test).length, 1);
  assert.ok(deck.every((c) => c.question.includes("梯度下降")));
  const task = buildQuiz(
    items([{ ...docs[0], pages: [slide] }], empty),
    empty,
  ).questions.find((q) => q.ordered);
  assert.ok(gradeQuizAnswer(task, "SGD、BGD").correct);
  assert.ok(!gradeQuizAnswer(task, "BGD、SGD").correct);
});

test("general practice also rotates previously solved prompts", () => {
  const first = buildQuiz(all, state, { count: 1 });
  const quiz = answerQuiz(first, first.questions[0].answer).session;
  assert.ok(quiz.answers[0].correct);
  const next = buildQuiz(
    all,
    { ...state, agent: { ...state.agent, quiz } },
    { count: 1 },
  );
  assert.notEqual(next.questions[0].question, first.questions[0].question);
});
