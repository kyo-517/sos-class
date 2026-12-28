import { test } from "node:test";
import assert from "node:assert/strict";
import { empty, items } from "../src/core.ts";
import {
  chatQuiz,
  isQuizResponse,
  quizSession,
  answerQuiz,
} from "../src/agent/tutor.ts";
import { runDirectAgent } from "../src/agent/run.ts";
import { goalItems } from "../src/exam.ts";

const original = "gbdt和随机森林的区别，讲讲";
const task = {
  id: "ridge",
  type: "short",
  topic: "正则化",
  question: "解释岭回归与 Lasso 的区别。",
  answer: "L2 与 L1",
  keyPoints: ["L1", "L2"],
  refs: ["other:0"],
  hint: "想想正则项。",
};
const quiz = quizSession([task, { ...task, id: "loss" }]);

test("questions are never graded as free-form quiz answers, including questions about the current topic", async () => {
  for (const input of [
    original,
    "岭回归和 Lasso 的区别",
    "这个 L1 与 L2 能再讲一遍吗",
    "L2 与 L1",
    "0.133",
    "不会",
    "那这两个2呢",
    "答非所问",
    "求导",
    "讲讲 boosting",
    "退出",
    "不知道",
    "选A",
  ]) {
    assert.equal(isQuizResponse(quiz, input), false, input);
  }
  assert.equal(
    await runDirectAgent({
      state: { ...empty, agent: { quiz } },
      all: [],
      question: original,
    }),
    null,
  );
  for (const input of ["L1 和 L2", "0", "A", "不确定，可能是 3？"])
    assert.equal(isQuizResponse(quiz, input, "submit"), true);
  for (const input of ["提示", "跳过", "结束模拟"])
    assert.equal(isQuizResponse(quiz, input), true);
  assert.equal(isQuizResponse(quiz, "   ", "submit"), false);
  assert.equal(
    isQuizResponse({ ...quiz, status: "finished" }, "A", "submit"),
    false,
  );
  const advanced = answerQuiz(quiz, "L1 和 L2").session;
  assert.equal(advanced.index, 1);
  assert.equal(advanced.answers.length, 1);
  assert.equal(
    isQuizResponse({ ...advanced, index: 0 }, "重复", "submit"),
    false,
  );
});

test("only the matching quiz and question shown by this chat can accept submissions", () => {
  const prompt = {
    text: task.question,
    agent: { intent: "quiz" },
    quizTurn: { sessionId: quiz.id, questionId: task.id },
  };
  const state = { ...empty, agent: { quiz }, chat: [prompt] };
  assert.equal(chatQuiz(state), quiz);
  assert.equal(chatQuiz({ ...state, chat: [] }), undefined);
  assert.equal(
    chatQuiz({ ...state, chat: [{ ...prompt, quizTurn: undefined }] }),
    undefined,
  );
  assert.equal(
    chatQuiz({
      ...state,
      chat: [
        prompt,
        { user: true, text: original },
        { text: "讲解", agent: { intent: "answer" } },
      ],
    }),
    quiz,
  );
  for (const patch of [
    { id: "other" },
    { index: 1 },
    { status: "finished" },
    { answers: [{ questionId: task.id }] },
  ]) {
    assert.equal(
      chatQuiz({ ...state, agent: { quiz: { ...quiz, ...patch } } }),
      undefined,
    );
  }
});

test("a comparison retrieves both definitions before extra hits for the dominant concept", () => {
  const page = (title, text = title) => ({
    title,
    text,
    formula: [],
    question: "",
    answer: "",
  });
  const forest = page(
    "随机森林算法",
    "随机森林对样本进行有放回采样，得到不同训练集，并在分裂时随机选择特征。各树独立拟合，最后汇总预测结果。",
  );
  const algorithm = page(
    "梯度提升树 (GBDT)",
    "Each GBDT tree fits the negative gradient of the current loss.",
  );
  const doc = {
    id: "d",
    name: "集成学习",
    course: "机器学习",
    ext: "pdf",
    pages: [...Array(12).fill(forest), page("GBDT"), algorithm],
  };
  const hidden = {
    ...doc,
    id: "x",
    name: "其他",
    pages: [page("GBDT", "Private ".repeat(80))],
  };
  const state = { ...empty, exam: { roles: { d: "课件", x: "仅阅读" } } };
  const all = items([doc, hidden], state);
  for (const input of [original, "随机森林与 GBDT 有什么区别？"]) {
    const result = goalItems(all, state, input);
    assert.ok(result.refs.slice(0, 2).some((x) => x.text === algorithm.text));
    assert.ok(result.refs.slice(0, 2).some((x) => x.text === forest.text));
    assert.doesNotMatch(result.prompt, /Private/);
  }
});

import { workspaceSave } from "../server/flash-state.js";

test("a second tab cannot restore a bad grade or drop newer chat and flashcard progress", () => {
  const old = { ...empty, agent: { quiz } };
  const fixed = workspaceSave({ ...old, chat: [{ text: "answer" }] }, old);
  assert(fixed._revision);
  assert.equal(workspaceSave(old, fixed), undefined);
  const next = workspaceSave(
    { ...fixed, agent: { ...fixed.agent, flashSets: [{ id: "fresh" }] } },
    fixed,
  );
  assert.notEqual(next._revision, fixed._revision);
  assert.equal(workspaceSave({ ...fixed, chat: [] }, next), undefined);
  const cleared = workspaceSave(
    { ...next, chat: [], agent: { ...next.agent, flashSets: [] } },
    next,
  );
  assert.deepEqual(cleared.chat, []);
  assert.deepEqual(cleared.agent.flashSets, []);
});

import { prepareTurn } from "../src/conversation.ts";

test("help uses the displayed task and its sources without submitting or quoting a hidden answer", async () => {
  const doc = {
    id: "other",
    name: "线性模型",
    course: "机器学习",
    ext: "pdf",
    pages: ["正则项的定义", "旧阅读页内容"].map((text) => ({
      title: text,
      text,
      formula: [],
      question: "",
      answer: "",
    })),
  };
  const prompt = {
    text: "上一题的评分",
    local: true,
    refs: ["other:1", "other:0"],
    agent: { intent: "quiz" },
    quizTurn: { sessionId: quiz.id, questionId: task.id },
  };
  const state = { ...empty, agent: { quiz }, chat: [prompt] };
  const all = items([doc], state);
  const opts = { allowReuse: true, recall: async () => [] };
  for (const question of [
    "这题怎么想？",
    "本题哪里要用 L1？",
    "能不能给点思路",
    "不会",
  ]) {
    const { result, quizHelp } = await prepareTurn(
      all,
      state,
      question,
      all[1],
      opts,
    );
    assert(quizHelp);
    assert.deepEqual(
      result.refs.map((x) => x.key),
      task.refs,
    );
    assert(result.prompt.includes(task.question));
    assert(result.prompt.includes("正则项的定义"));
    assert.doesNotMatch(result.prompt, /旧阅读页内容|上一题的评分|L2 与 L1/);
    assert.equal(result.answer, task.hint);
    assert.equal(result.follow, false);
  }
  for (const question of [
    original,
    "先不说这题，讲讲随机森林",
    "帮我解释本页",
  ]) {
    const { result, quizHelp } = await prepareTurn(
      all,
      state,
      question,
      all[1],
      opts,
    );
    assert(!quizHelp);
    assert(!result);
  }
  const blocked = { ...state, exam: { roles: { other: "仅阅读" } } };
  const { result } = await prepareTurn(
    all,
    blocked,
    "本题怎么想",
    all[1],
    opts,
  );
  assert.equal(result.refs.length, 0);
  assert.doesNotMatch(result.prompt, /岭回归|正则项|旧阅读页/);
  assert.equal(quiz.answers.length, 0);
});
