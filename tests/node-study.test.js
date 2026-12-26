import test from "node:test";
import assert from "node:assert/strict";
import { empty, items } from "../src/core.ts";
import {
  nodeResources,
  nodeQuestions,
  commitNodeQuiz,
  startNodeQuiz,
  mastery,
} from "../src/nodeStudy.ts";
import { answerQuiz, gradeQuizAnswer } from "../src/agent/tutor.ts";
import { bookEntries } from "../src/notebook.ts";
import { practiceLinks } from "../src/practice.ts";

const page = {
  title: "随机森林",
  question: "随机森林如何输出分类结果？",
  answer: "多数投票",
  text: "",
  formula: [],
};
const other = {
  ...page,
  title: "决策树",
  question: "如何选择分裂点？",
  answer: "信息增益",
};
const docs = [
  { id: "book", course: "学习", ext: "pdf", pages: [page, other] },
  {
    id: "audio",
    course: "学习",
    ext: "lesson",
    pages: [
      { ...page, title: "课堂回放", stamp: "00:10", sourceKey: "book:0" },
    ],
  },
  { id: "unrelated", course: "其他", ext: "pdf", pages: [page] },
];
const forest = {
  id: "forest",
  title: "随机森林",
  kind: "concept",
  refs: ["book:0"],
  summary: "随机森林是一种集成学习算法。",
};
const tree = {
  id: "tree",
  title: "决策树",
  kind: "concept",
  refs: ["book:1"],
  summary: "决策树是一种树形模型。",
};
const state = {
  ...empty,
  marks: {
    "book:0": { note: "课堂重点" },
    "audio:0": { note: "补充重点" },
    "unrelated:0": { note: "不相关", wrong: 1 },
  },
  agent: {
    knowledge: { nodes: [forest, tree] },
    quiz: { id: "general", questions: [], answers: [] },
  },
};
const all = items(docs, state);
const build = (n = forest, s = state) =>
  nodeQuestions(n, nodeResources(all, s, n));
const start = () => startNodeQuiz(state, forest.id, build(), 100);
function submit(s, input, time) {
  const result = answerQuiz(s.agent.nodeQuizzes.forest, input, time);
  return commitNodeQuiz(s, "forest", result.session);
}

test("node resources retain references to notes, cards and linked recordings without crossing courses", () => {
  const resources = nodeResources(all, state, forest);
  assert.deepEqual(
    resources.notes.map((x) => x.key),
    ["book:0", "audio:0"],
  );
  assert.deepEqual(
    resources.cards.map((x) => x.key),
    ["book:0"],
  );
  assert.equal(resources.mistakes.length, 0);
  const quiz = build();
  assert.equal(quiz.length, 2);
  assert.ok(
    quiz.every(
      (q) => q.nodeId === "forest" && q.refs.every((key) => key === "book:0"),
    ),
  );
  assert.equal(
    practiceLinks(all, [tree, forest], quiz[0]).nodes[0].id,
    "forest",
  );
});

test("targeted quiz excludes adjacent evidence, foreign signals, and unrelated fallback cards", () => {
  const n = {
    ...forest,
    refs: ["book:0", "book:1"],
    summaryEvidence: ["book:1"],
  };
  const signal = {
    title: "随机森林与 GBDT 对比",
    evidence: [{ key: "unrelated:0" }],
    id: "s",
  };
  const s = {
    ...state,
    agent: { ...state.agent, examSignals: { signals: [signal] } },
  };
  assert.deepEqual(build(n, s), build(n, state));
  const local = { ...signal, evidence: [{ key: "audio:0" }] };
  assert.equal(
    build(n, {
      ...s,
      agent: { ...s.agent, examSignals: { signals: [local] } },
    })[0].signalId,
    "s",
  );
  assert.ok(!build(n).some((q) => q.question === other.question));
  assert.deepEqual(
    build({ ...tree, refs: [], summary: "暂无可靠的自动解释。" }),
    [],
  );
});
test("each submitted answer advances exactly one node once, retaining the regular quiz", () => {
  const initial = start();
  assert.equal(submit(initial, "提示", 110), initial);
  const first = submit(initial, "多数投票", 120);
  const mark = first.agent.knowledgeProgress.forest;
  assert.equal(mastery(mark), "复习中");
  assert.equal(mark.due, 120 + 86400000);
  assert.equal(
    commitNodeQuiz(first, "forest", first.agent.nodeQuizzes.forest),
    first,
  );
  const second = submit(first, forest.summary, 150);
  assert.equal(mastery(second.agent.knowledgeProgress.forest), "已掌握");
  assert.equal(second.agent.knowledgeProgress.forest.quizStats.correct, 2);
  assert.equal(second.agent.knowledgeProgress.tree, undefined);
  assert.equal(second.agent.quiz, state.agent.quiz);
  const restart = startNodeQuiz(second, "forest", build(), 200);
  assert.equal(
    commitNodeQuiz(restart, "forest", first.agent.nodeQuizzes.forest),
    restart,
  );
  assert.equal(
    submit(restart, "退出模拟", 220).agent.knowledgeProgress,
    second.agent.knowledgeProgress,
  );
});
test("skips and errors schedule review with one mistake per question and no duplicate node", () => {
  const first = submit(start(), "跳过", 120);
  const mark = first.agent.knowledgeProgress.forest;
  assert.equal(mark.due, 120 + 600000);
  assert.equal(mark.quizStats.skipped, 1);
  assert.equal(mastery(mark), "错题");
  assert.equal(nodeResources(all, first, forest).mistakes.length, 1);
  assert.equal(nodeResources(all, first, tree).mistakes.length, 0);
  const second = submit(first, "回答错误", 130);
  assert.equal(second.agent.knowledgeProgress.forest.wrong, 2);
  assert.equal(
    bookEntries(all, second, "错题").filter((x) => x.quiz).length,
    2,
  );
  const retry = startNodeQuiz(second, "forest", build(forest, second), 200);
  const answered = submit(
    retry,
    retry.agent.nodeQuizzes.forest.questions[0].answer,
    250,
  );
  assert.equal(
    nodeResources(all, answered, forest).mistakes.filter((x) => x.reviewed)
      .length,
    1,
  );
});
test("formula exercises don't use the page's concept question or ignore letter case", () => {
  const formula = {
    ...forest,
    id: "formula",
    kind: "formula",
    title: "能量公式",
    formula: "E=mc^2",
  };
  const [question] = build(formula);
  assert.equal(question.answer, "mc^2");
  assert.ok(gradeQuizAnswer(question, "$m c^2$").correct);
  assert.ok(!gradeQuizAnswer(question, "MC^2").correct);
});
