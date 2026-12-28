import test from "node:test";
import assert from "node:assert/strict";
import { empty, items } from "../src/core.ts";
import { extractFacts } from "../src/agent/facts.ts";
import { studyDeck } from "../src/agent/deck.ts";
import {
  flashSources,
  generatedFlashSet,
} from "../src/agent/flashGenerator.ts";
import { wholeDoc } from "../src/agent/quizScope.ts";
import { parseQuestions } from "../src/agent/questionSet.ts";
import { preserveFlashSets } from "../server/flash-state.js";

const page = (title, text) => ({
  title,
  text,
  formula: [],
  question: "",
  answer: "",
});
const doc = (...pages) => ({
  id: "a",
  course: "数据挖掘",
  name: "讲义",
  ext: "pdf",
  pages,
});
const header = "handout.md 2024-05-01";
const bad = [
  ["「handout.md 2024-05-01」有哪些优势？", "训练开销小"],
  ["课件中，哪一项对应“找到主要成”？", "适用场景"],
  [
    "「Sensitive to noise」和「Prefers spherical clusters」在任务要求上有什么区别？",
    "Limitations of MAX",
  ],
  ["当附近点够多：恭喜时，会发生什么？", "P 是核心点"],
  ["「聚类」有哪些优势？", "DBSCAN 36 / 48 2024-05-01 UNIVERSITY"],
  ["哪种算法适合大规模数据？", "适用场景"],
];

test("layout text, mismatched bullets, casual conditions and broken equations never supply recall targets", () => {
  for (const input of [
    page(header, header + "\n优点：简单，计算开销小。"),
    page(
      "聚类",
      "• Sensitive to noise and extreme values\n– Limitations of MAX\n• Prefers spherical clusters\n– DBSCAN 36 / 48 EXAMPLE UNIVERSITY",
    ),
    page("密度聚类", "当附近点够多：恭喜时，P 是核心点。"),
    page(
      "算法具体流程",
      "第1步：选一个样本\n适用场景：适用于超大规模数据集，找到主要成\n分。",
    ),
    page(
      "训练过程",
      "This is a function.\nThose are the network.\nThe model is trained by",
    ),
    {
      ...page("评价指标", "TP\nPrec = TP + FP\nTP\nRec = TP + FN"),
      formula: ["Prec = TP + FP", "Rec = TP + FN"],
    },
    { ...page("聚类", "如果条件满足，执行下一步。"), ocrDone: true },
  ])
    assert.deepEqual(extractFacts(input), [], input.text);
});

test("a named block after a header still works, but not an unrelated field or stale schedule", () => {
  const [question, answer] = bad[0];
  const original = {
    ...page(
      header,
      header +
        "\n优点：无关内容。\n1. 过滤法（Filter）\n原理：按统计指标打分，独立于\n后续学习器。\n例题\n优点：不应归给过滤法。",
    ),
    question,
    answer,
  };
  for (const autoQuestion of [undefined, question]) {
    const d = doc({ ...original, autoQuestion });
    const s = { ...empty, marks: { "a:0": { wrong: 1, due: 25 } } };
    const cards = studyDeck(items([d], s), s);
    assert.equal(cards.length, 1);
    assert.match(cards[0].question, /过滤法/);
    assert.equal(cards[0].answer, "按统计指标打分，独立于后续学习器。");
    assert.notEqual(cards[0].key, "a:0");
    assert.equal(cards[0].m.wrong, undefined);
    assert.equal(s.marks["a:0"].due, 25);
    const edited = {
      ...empty,
      marks: {
        "a:0": { question: "请说出此栏目名称。", answer: "适用场景", due: 7 },
      },
    };
    const own = studyDeck(items([d], edited), edited);
    assert.equal(own[0].answer, "适用场景");
    assert.equal(own[0].m.due, 7);
  }
});

test("cached and model-generated cards need more than a literal quote", () => {
  const text =
    "密度聚类将邻域内样本数达到阈值的点定义为核心点。统计邻域内样本时需要计入它自己。";
  const d = doc(page("密度聚类", text));
  const ranges = [wholeDoc(d)];
  const sources = flashSources(items([d], empty), empty, ranges);
  const test = {
    question: "阈值为 5，邻域内有 5 个点，满足核心点条件吗？",
    answer: "满足条件",
    points: ["满足"],
  };
  for (const [question, answer] of bad) {
    const row = {
      source: 1,
      topic: "密度聚类",
      angle: "知识理解",
      quote: text,
      question,
      answer,
      test,
    };
    const raw = JSON.stringify([row]);
    assert.throws(
      () => generatedFlashSet(raw, sources, ranges, 1, []),
      /新闪卡/,
    );
    assert.deepEqual(parseQuestions(raw, { id: "n" }, sources, []), []);
    const cached = doc({ ...page("聚类", ""), question, answer });
    assert.deepEqual(studyDeck(items([cached], empty), empty), []);
    const s = {
      ...empty,
      agent: {
        flashSets: [{ id: "bad", ranges, cards: [{ ...row, source: "a:0" }] }],
      },
    };
    assert(!studyDeck(items([d], s), s).some((c) => c.card.setId));
  }
});

test("full explanatory pages beat diagram captions without overriding review priorities", () => {
  const captions = Array.from({ length: 23 }, () =>
    page(
      "目录",
      "第 1 章 机器学习 第 2 章 机器学习 第 3 章 机器学习 第 4 章 机器学习 第 5 章 机器学习 第 6 章 机器学习",
    ),
  );
  const d = doc(
    ...captions,
    page(
      "密度聚类",
      "如果邻域内的样本数量满足指定的最小样本数要求，那么这个点就是一个核心点。统计邻域内样本时需要计入它自己。",
    ),
  );
  const s = { ...empty, marks: { "a:0": { wrong: 1 } } };
  const sources = flashSources(items([d], s), s, [wholeDoc(d)]);
  assert.deepEqual(
    sources.slice(0, 2).map((x) => x.key),
    ["a:0", "a:23"],
  );
});

test("a stale workspace save cannot drop its first flash batch or restore other conversations", () => {
  const set = { id: "one", cards: [] };
  const old = {
    agent: { flashSets: [set] },
    cardChats: {
      "flash:one:0:thread": [{ text: "本题" }],
      "a:0:other": [{ text: "已清空" }],
    },
    marks: { "flash:one:0": { wrong: 1 }, "a:0": { due: 1 } },
    chat: [{ text: "旧对话" }],
  };
  const next = {
    ...empty,
    marks: { "a:0": { due: 2 } },
    agent: { knowledge: {} },
  };
  const saved = preserveFlashSets(next, old);
  assert.deepEqual(saved.agent.flashSets, [set]);
  assert.deepEqual(saved.chat, []);
  assert.deepEqual(saved.marks, {
    "a:0": { due: 2 },
    "flash:one:0": { wrong: 1 },
  });
  assert.deepEqual(Object.keys(saved.cardChats), ["flash:one:0:thread"]);
  for (const s of [
    empty,
    { ...next, agent: { flashSets: [] } },
    { ...next, agent: { flashSets: [set] }, cardChats: {} },
  ])
    assert.equal(preserveFlashSets(s, old), s);
});

test("related evidence prefers a worked explanation over a caption that repeats the acronym", async () => {
  const { cardLinks } = await import("../src/cardLinks.ts");
  const text =
    "PCA maximizes the variance of projected data and minimizes squared reconstruction error.";
  const d = doc(
    page("主成分分析", text),
    page("1st PCA axis", "1st PCA axis"),
    page(
      "PCA 重构",
      "The squared reconstruction error decreases when the retained variance increases.",
    ),
  );
  const set = {
    id: "pca",
    ranges: [wholeDoc(d)],
    cards: [
      {
        source: "a:0",
        quote: text,
        topic: "PCA 投影与重构",
        question: "PCA 保留更多方差会如何影响重构误差？",
        answer: "平方重构误差会减小。",
        angle: "判断",
      },
    ],
  };
  const state = { ...empty, agent: { flashSets: [set] } };
  const all = items([d], state);
  const card = studyDeck(all, state).find((c) => c.card?.setId);
  const links = cardLinks(all, state, card);
  assert.deepEqual(
    links.related.map((x) => x.key),
    ["a:2"],
  );
  assert.ok(!links.concepts.some((c) => /axis/.test(c.title)));
});

test("reparsed OCR cards use stable fact keys, keeping existing schedules on their matching pages", () => {
  const scanned = (subject) => {
    const p = page(
      header,
      header + "\n" + subject + "\n原理：依据模型在验证集上的表现筛选特征。",
    );
    const fact = extractFacts(p)[0];
    return doc({
      ...p,
      ocrDone: true,
      question: fact.question,
      autoQuestion: fact.question,
      answer: fact.answer,
    });
  };
  const first = scanned("包裹法");
  const card = studyDeck(items([first], empty), empty)[0];
  assert.notEqual(card.key, "a:0");
  const reviewed = { ...empty, marks: { [card.key]: { due: 45 } } };
  assert.equal(studyDeck(items([first], reviewed), reviewed)[0].m.due, 45);
  const replacement = studyDeck(
    items([scanned("前向搜索")], reviewed),
    reviewed,
  )[0];
  assert.notEqual(card.key, replacement.key);
  assert.equal(replacement.m.due, undefined);
  const legacy = { ...empty, marks: { "a:0": { due: 20 } } };
  assert.equal(studyDeck(items([first], legacy), legacy)[0].m.due, 20);
});
