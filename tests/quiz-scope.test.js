import { test } from "node:test";
import assert from "node:assert/strict";
import { items, empty } from "../src/core.ts";
import {
  examLogistics,
  restoreQuiz,
  buildQuiz,
  answerQuiz,
  isQuizResponse,
} from "../src/agent/tutor.ts";
import {
  quizChapters,
  wholeDoc,
  quizOptionsFromText,
} from "../src/agent/quizScope.ts";
import { runDirectAgent } from "../src/agent/run.ts";
import {
  deferQuestion,
  nextPending,
  quizStatus,
  visitQuestion,
} from "../src/agent/quizNavigation.ts";
import {
  quizExcerpts,
  newQuizPrompt,
  generatedQuiz,
} from "../src/agent/quizGenerator.ts";

const doc = (id, name) => ({
  id,
  name,
  ext: "pdf",
  course: "课程",
  pages: Array.from({ length: 6 }, (_, i) => ({
    title: name + "概念" + i,
    text:
      "第" +
      i +
      "页" +
      name +
      "的定义。带有标签的样本由输入和期望输出组成，监督学习需要借助有标签样本进行训练。",
    question: `什么条件下可以应用${id}方法${i}？`,
    answer: `适用条件是${id}样本${i}能够满足独立假设。`,
    formula: [],
  })),
});
const docs = [
  doc("a", "ML_Lec2_线性回归_new"),
  doc("b", "ML_Lec3_分类"),
  doc("c", "第4章 决策树"),
];
const all = items(docs, empty);
test("scope is applied before deduplication, preserving only selected citations", () => {
  const copies = items([docs[0], { ...docs[0], id: "copy" }], empty);
  const state = { ...empty, exam: { omit: { copy: [[2, 2]] } } };
  const quiz = buildQuiz(copies, state, {
    ranges: [{ docId: "copy", from: 1, to: 3, label: "某章" }],
    count: 10,
  });
  assert.deepEqual(
    quiz.questions.flatMap((q) => q.refs),
    ["copy:1", "copy:3"],
  );
  assert.equal(buildQuiz(all, empty, { ranges: [] }).questions.length, 0);
  assert.equal(buildQuiz(all, empty, { mode: "signals" }).questions.length, 0);
});
test("nested chapters end at their next sibling rather than the next heading", () => {
  const state = {
    ...empty,
    exam: {
      outlines: {
        a: [
          { i: 0, depth: 0, title: "第一章" },
          { i: 1, depth: 1, title: "细节" },
          { i: 4, depth: 0, title: "第二章" },
        ],
      },
    },
  };
  assert.deepEqual(
    quizChapters(docs[0], state).map((r) => [r.from, r.to]),
    [
      [0, 3],
      [1, 3],
      [4, 5],
    ],
  );
});
test("agent understands named and numbered chapters, count, and live selection without falling back to unrelated questions", async () => {
  for (const input of [
    "按第二、三章给我出六道模拟题",
    "第2章到第3章出6个练习题",
    "第2和3章出6道题",
  ]) {
    const direct = await runDirectAgent({ all, state: empty, question: input });
    const tasks = direct.state.agent.quiz.questions;
    assert.equal(tasks.length, 6);
    assert.deepEqual(
      new Set(tasks.flatMap((q) => q.refs.map((k) => k[0]))),
      new Set(["a", "b"]),
    );
  }
  assert.equal(
    quizOptionsFromText(all, empty, "线性回归给我出三道模拟题").ranges[0].docId,
    "a",
  );
  const selection = {
    mode: "materials",
    ranges: [wholeDoc(docs[2])],
    count: 3,
  };
  const r = await runDirectAgent({
    all,
    state: empty,
    selection,
    question: "这几章给我出几个模拟题",
  });
  assert.equal(r.state.agent.quiz.questions.length, 3);
  assert.ok(
    r.state.agent.quiz.questions.every((q) => q.refs[0].startsWith("c:")),
  );
  const no = await runDirectAgent({
    all,
    state: r.state,
    question: "按第九章出两道模拟题",
  });
  assert.equal(no.state, r.state);
  assert.match(no.text, /未|没有/);
  assert.equal(
    isQuizResponse(r.state.agent.quiz, "第2、3章出三道模拟题"),
    false,
  );
});
test("multiple rounds rotate even unfinished and skipped sets; selected sources are balanced", () => {
  let state = empty;
  const seen = new Set();
  for (let i = 0; i < 3; i++) {
    const quiz = buildQuiz(all, state, {
      count: 5,
      ranges: docs.map(wholeDoc),
    });
    assert.equal(quiz.questions.length, 5);
    assert.equal(new Set(quiz.questions.map((q) => q.refs[0][0])).size, 3);
    for (const task of quiz.questions) {
      assert.ok(!seen.has(task.question));
      seen.add(task.question);
    }
    state = { ...empty, agent: { quiz: deferQuestion(quiz) } };
  }
});
test("deferring a task never grades it, review stays on the right question and answers are unique", () => {
  const quiz = buildQuiz(all, empty, { count: 3 });
  let s = deferQuestion(quiz);
  assert.equal(s.index, 1);
  assert.equal(s.answers.length, 0);
  assert.equal(quizStatus(s, 0), "已跳过");
  s = visitQuestion(s, 2);
  s = answerQuiz(s, "尝试", 11, undefined, true).session;
  assert.equal(s.index, 2);
  assert.equal(nextPending(s), 1);
  assert.equal(answerQuiz(s, "重复提交", 12, undefined, true).session, s);
  s = visitQuestion(s, 0);
  s = answerQuiz(s, "补答", 13, undefined, true).session;
  assert.equal(s.index, 0);
  assert.deepEqual(s.deferred, []);
  assert.equal(s.answers.length, 2);
  const old = answerQuiz(quiz, "跳过").session;
  const resumed = visitQuestion({ ...old, status: "finished" }, 0);
  const corrected = answerQuiz(resumed, "补答", 15, undefined, true).session;
  assert.equal(corrected.answers.length, 1);
  assert.equal(corrected.answers[0].skipped, undefined);
  assert.equal(corrected.answers[0].text, "补答");
});
test("generated tasks need selected verbatim evidence, distinct prompts and answer keys", () => {
  const ranges = [wholeDoc(docs[0])];
  const preview = buildQuiz(all, empty, { ranges, count: 4 });
  const sources = quizExcerpts(all, empty, ranges);
  const prompt = newQuizPrompt(
    sources,
    4,
    buildQuiz(all, empty, { ranges: [wholeDoc(docs[2])] }).questions,
  );
  assert.ok(!prompt.includes("决策树") && !prompt.includes("c方法"));
  const row = {
    source: 1,
    quote: "带有标签的样本由输入和期望输出组成",
    topic: "标签",
    angle: "应用",
    question: "用房价预测任务举例，哪些数据是学习时需要的？",
    answer: "输入和期望输出",
    points: ["输入", "期望输出"],
    hint: "想想样本组成",
  };
  const result = generatedQuiz(
    JSON.stringify([
      row,
      row,
      { ...row, question: "期末考试的题型有哪些？" },
      { ...row, source: 200, question: "题目二" },
      { ...row, quote: "这段引文不在给定的课件之中", question: "题目三" },
      { ...row, points: ["不存在"], question: "题目四" },
    ]),
    sources,
    preview,
  );
  assert.equal(result.questions.length, 1);
  assert.deepEqual(result.questions[0].refs, [sources[0].key]);
  assert.equal(result.questions[0].quote, row.quote);
});

test("exam format, textbook and memorization advice stay out of quizzes", () => {
  const meta = [
    "老师明确提到的考试题型包括哪些？（多选）",
    "判断：这门课有指定教材，复习时应以推荐教材而不是课件为主要依据。",
    "判断：既然课程覆盖很多机器学习公式，考试复习时应优先逐字背诵所有复杂推导和复杂公式。",
    "本课程的期末考试是开卷还是闭卷？",
  ];
  const d = doc("policy", "课程介绍");
  meta.forEach((question, i) => (d.pages[i].question = question));
  const cards = buildQuiz(items([d], empty), empty, { count: 6 });
  assert.equal(cards.questions.length, 2);
  for (const question of [
    "用考试成绩预测是否及格，属于分类还是回归？",
    "简答题：什么是过拟合？",
  ])
    assert.equal(examLogistics({ question, answer: "分类" }), false);
  const signals = [
    "考试题型：单选、多选、判断、简答",
    "简答题可能有简单计算，不要求背特别复杂的公式",
    "以课件为主要复习依据",
    "简答题候选：随机森林与 GBDT 的区别",
    "画 ROC 曲线",
  ].map((title, i) => ({
    title,
    kind: [
      "question_type",
      "question_type",
      "review_basis",
      "candidate_question",
      "candidate_topic",
    ][i],
    id: String(i),
    evidence: [{ key: "a:0" }],
  }));
  const state = { ...empty, agent: { examSignals: { signals } } };
  const quiz = buildQuiz(all, state, { mode: "signals", count: 5 });
  assert.equal(quiz.questions.length, 2);
  assert.deepEqual(
    quiz.questions.map((q) => q.signalId),
    ["3", "4"],
  );
  assert.equal(state.agent.examSignals.signals.length, 5);
  const legacy = {
    ...quiz,
    options: undefined,
    questions: meta
      .slice(0, 2)
      .map((question, i) => ({
        ...quiz.questions[i],
        question,
        answer: "错误",
        id: "bad" + i,
        signalId: String(i),
      })),
  };
  const restored = restoreQuiz(
    { ...state, agent: { ...state.agent, quiz: legacy } },
    () => all,
  );
  assert.deepEqual(restored.agent.quiz.questions, quiz.questions);
});

test("restoring an old quiz keeps submitted work, current card and scope, even when the range runs out", () => {
  const quiz = buildQuiz(all, empty, {
    ranges: [{ docId: "a", from: 0, to: 1 }],
    count: 4,
  });
  const bad = {
    ...quiz.questions[0],
    id: "bad",
    question: "老师明确提到的考试题型包括哪些？",
  };
  const saved = {
    ...quiz,
    questions: [bad, ...quiz.questions],
    deferred: ["bad", quiz.questions[1].id],
    index: 2,
    answers: [{ questionId: quiz.questions[0].id, text: "原回答" }],
  };
  const previous = { ...empty, agent: { quiz: saved } };
  const next = restoreQuiz(previous, () => all);
  assert.deepEqual(next.agent.quiz.questions, quiz.questions);
  assert.equal(next.agent.quiz.index, 1);
  assert.deepEqual(next.agent.quiz.answers, saved.answers);
  assert.deepEqual(next.agent.quiz.deferred, [quiz.questions[1].id]);
  assert.equal(
    restoreQuiz(next, () => all),
    next,
  );
  saved.status = "finished";
  assert.equal(
    restoreQuiz(previous, () => all),
    previous,
  );
});
