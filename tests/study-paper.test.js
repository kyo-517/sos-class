import test from "node:test";
import assert from "node:assert/strict";
import { empty, items } from "../src/core.ts";
import { importPapers } from "../src/agent/paperImport.ts";
import { answerQuiz, quizSession } from "../src/agent/tutor.ts";
import {
  quizSupport,
  quizFocus,
  savePaper,
  findExamples,
  solveQuiz,
} from "../src/quizStudy.ts";
import {
  appendCardTurn,
  cardReply,
  cardTurn,
  cardHistory,
  looksUnfinished,
} from "../src/cardChat.ts";
import { formulaToLatex } from "../src/formula.ts";

const doc = (id, ...lines) => ({
  id,
  name: id,
  course: "课堂",
  ext: "pdf",
  pages: lines.map((text) => ({
    text,
    title: id,
    formula: [],
    question: "",
    answer: "",
  })),
});
const question = {
  label: "1(1)",
  topic: "三角形面积",
  question: "已知底和高，如何计算面积？",
  answer: "底与高的乘积除以二。",
  hint: "先拼一个平行四边形。",
  points: 10,
  rubric: "列式 6 分，计算 4 分。",
  origin: "课堂例题",
  source: "paper:0",
  solution: "answer:0",
  concepts: ["triangle"],
  examples: [{ key: "book:0", title: "例 3", why: "同样给出了高。" }],
  notes: ["note:0"],
};
const input = {
  version: 1,
  id: "one",
  title: "样卷",
  questions: [
    question,
    {
      ...question,
      label: "1(2)",
      question: "斜三角形如何作高？",
      answer: "另一题的独立答案",
      examples: [{ key: "book:1", title: "例 4", why: "另一题的独立对照" }],
    },
  ],
};
function setup() {
  const state = {
    ...empty,
    exam: { roles: { book: "教材" } },
    agent: {
      knowledge: {
        nodes: [{ id: "triangle", title: question.topic, refs: ["book:0"] }],
      },
      quiz: quizSession([], 1),
    },
  };
  const all = items(
    [
      doc("paper", "同页其他题干"),
      doc("answer", "同页其他解答"),
      doc("book", "例3 三角形面积", "例4 三角形面积的变式"),
      doc("note", "课堂笔记"),
    ],
    state,
  );
  state.agent.papers = importPapers(
    [input, { ...input, id: "two", title: "其他卷" }],
    all,
    state,
    20,
  );
  return { state, all, paper: state.agent.papers[0] };
}

test("paper import is atomic, validates pairings and math and preserves earlier sessions", () => {
  const { state, all, paper } = setup();
  const check = (patch) =>
    importPapers(
      [{ ...input, id: "third", questions: [{ ...question, ...patch }] }],
      all,
      state,
    );
  assert.equal(paper.questions[0].study.label, "1(1)");
  assert.equal(paper.questions[0].selfAssess, true);
  assert.equal(importPapers([input], all, state)[0], paper);
  assert.throws(
    () => importPapers([{ ...input, title: "改名" }], all, state),
    /冲突/,
  );
  assert.throws(() => check({ solution: "missing" }), /解答来源/);
  assert.throws(() => check({ concepts: ["missing"] }), /知识点/);
  assert.throws(() => check({ examples: [{ key: "note:0" }] }), /教材来源/);
  assert.throws(() => check({ answer: "未闭合的 $x" }), /分隔符/);
  assert.throws(() => check({ question: "$\\badtex$" }), /无法排版/);
  assert.equal(state.agent.papers.length, 2);
  assert.equal(formulaToLatex("-1/3", true).tex, "-1/3");
});

test("self rating only changes the initiating paper, retaining mistake history and the regular quiz", () => {
  const { paper, state } = setup();
  const result = answerQuiz(
    paper,
    "纸笔",
    25,
    { score: 0, correct: false, feedback: "复习" },
    true,
  );
  const next = savePaper(state, paper, result.session);
  assert.equal(next.agent.quiz, state.agent.quiz);
  assert.equal(next.agent.papers[1], state.agent.papers[1]);
  assert.equal(next.agent.papers[0].answers.length, 1);
  assert.equal(next.agent.quizMistakes[0].task.question, question.question);
  assert.equal(savePaper(next, paper, paper), next);
  assert.equal(state.agent.papers[0].answers.length, 0);
});

test("question chat uses the matching example, never sends other questions on a shared page, and isolates history", () => {
  const { paper, state, all } = setup();
  const focus = quizFocus(paper, quizSupport(all, state, paper.questions[0]));
  const turn = cardTurn(state, focus, findExamples, true, all);
  assert.match(turn.prompt, /同样给出了高/);
  assert.doesNotMatch(turn.prompt, /同页其他|另一题的独立/);
  const reply = cardReply(focus, turn, "");
  assert.match(reply.text, /例 3/);
  assert.match(reply.text, /例 4/);
  assert.ok(!reply.text.includes(question.answer));
  assert.equal(reply.refs[2], "book:0");
  const saved = appendCardTurn(state, focus, findExamples, reply);
  assert.equal(cardHistory(saved, focus).length, 2);
  const another = quizFocus(
    { ...paper, index: 1 },
    quizSupport(all, state, paper.questions[1]),
  );
  assert.deepEqual(cardHistory(saved, another), []);
  assert.deepEqual(saved.agent, state.agent);
  const answer = cardTurn(saved, focus, solveQuiz, true, all);
  assert.ok(cardReply(focus, answer, "").text.includes(question.answer));
  assert.match(cardReply(focus, answer, "引用 [99]").text, /出处待核对/);
});

test("quiz links and prompts recheck removed, excluded and read-only evidence", () => {
  const { paper, state, all } = setup();
  const task = paper.questions[0];
  const focus = quizFocus(paper, quizSupport(all, state, task));
  state.exam.roles.note = "仅阅读";
  state.exam.omit = { book: [[0, 1]] };
  const support = quizSupport(all, state, task);
  assert.deepEqual(support.notes, []);
  assert.deepEqual(support.examples, []);
  assert.deepEqual(support.concepts, []);
  assert.doesNotMatch(
    cardTurn(state, focus, solveQuiz, true, all).prompt,
    /同样给出了高|课堂笔记/,
  );
  state.exam.roles.answer = "仅阅读";
  assert.equal(quizSupport(all, state, task), undefined);
  assert.throws(() => cardTurn(state, focus, solveQuiz, true, all), /不可用/);
  assert.throws(() => importPapers([input], all, state), /不可用/);
});

test("an ordinary quiz can find candidate examples without a paper or graph", () => {
  const { state, all } = setup();
  const task = { ...question, refs: ["paper:0"] };
  const support = quizSupport(all, { ...state, agent: {} }, task);
  assert.equal(support.examples[0].title, "教材例题候选");
  assert.equal(
    quizSupport(all, state, { ...task, topic: "无关主题" }).examples.length,
    0,
  );
});

test("paper links require a live primary source even before the graph rebuilds", () => {
  const { state, all, paper } = setup();
  const task = paper.questions[0];
  const check = () => importPapers([{ ...input, id: "new" }], all, state);
  const node = state.agent.knowledge.nodes[0];
  state.exam.omit = { book: [[0, 0]] };
  assert.throws(check, /知识点/);
  state.exam.omit = {};
  node.guide = {};
  state.agent.studyLibrary = {
    evidence: { "book:0": "已经被修正的旧版教材识别内容" },
  };
  assert.throws(check, /知识点/);
  assert.deepEqual(quizSupport(all, state, task).concepts, []);
  all.find((x) => x.key === "book:0").text =
    state.agent.studyLibrary.evidence["book:0"];
  assert.equal(check().length, 3);
  assert.deepEqual(quizSupport(all, state, task).concepts, [node]);
});

test("a simpler explanation can revisit a selected question without forwarding later answers", () => {
  const { paper, state, all } = setup();
  const focus = quizFocus(paper, quizSupport(all, state, paper.questions[0]));
  const turn = cardTurn(state, focus, "为什么", true, all);
  const first = appendCardTurn(
    state,
    focus,
    "为什么",
    cardReply(focus, turn, "先画图。"),
  );
  const second = appendCardTurn(
    first,
    focus,
    "怎么算",
    cardReply(focus, turn, "设 $x", true),
  );
  const third = appendCardTurn(
    second,
    focus,
    "后来",
    cardReply(focus, turn, "最后。"),
  );
  const cut = cardHistory(third, focus)[3];
  assert.equal(cut.truncated, true);
  assert.ok(looksUnfinished(cut));
  for (const text of ["还需要，", "条件；", "代入得 $Y", "求和后 $1+"])
    assert.ok(looksUnfinished({ text }));
  assert.ok(!looksUnfinished({ text: "解得 $x=3$。" }));
  const repeat = (remember) =>
    cardTurn(third, focus, "怎么算", remember, all, cut);
  assert.deepEqual(
    repeat(true).history.map((m) => m.text),
    ["为什么", "先画图。"],
  );
  assert.deepEqual(repeat(false).history, []);
  assert.doesNotMatch(repeat(true).prompt, /后来|最后。|先画图。/);
  assert.throws(() => cardTurn(third, focus, "后来", true, all, cut), /找不到/);
  assert.equal(cardHistory(third, focus).length, 6);
});
