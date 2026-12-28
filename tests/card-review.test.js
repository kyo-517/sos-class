import test from "node:test";
import assert from "node:assert/strict";
import { items, empty, plan } from "../src/core.ts";
import { studyDeck, cardThreadId } from "../src/agent/deck.ts";
import { extractFacts } from "../src/agent/facts.ts";
import { cardLinks } from "../src/cardLinks.ts";
import {
  appendCardTurn,
  cardHistory,
  cardReply,
  cardTurn,
} from "../src/cardChat.ts";
import {
  flashSources,
  flashPrompt,
  generatedFlashSet,
} from "../src/agent/flashGenerator.ts";
import { applyRating, rateCard } from "../src/flashcards.ts";
import { wholeDoc } from "../src/agent/quizScope.ts";

const page = (title, text) => ({
  title,
  text,
  formula: [],
  question: "",
  answer: "",
});
const doc = (id, pages, course = "机器学习") => ({
  id,
  name: id,
  course,
  pages,
  ext: "pdf",
});
const example = page(
  "决策树学习举例 Learning Decision Tree Example",
  [
    "Attributes",
    "1. Alternate: is another place to eat within walking distance?",
    "2. Hungry: is the customer hungry?",
    "3. Patrons: current number of customers (None, Some, Full)",
    "4. Price: price range ($, $$, $$$)",
    "Goal predicate: Will wait?",
  ].join("\n"),
);
const taxonomy = page(
  "lec1 预备知识",
  "Supervised learning Unsupervised learning\nclassification regression clustering dimensionality reduction\nDiscrete Continuous",
);
const concepts = page(
  "学习任务类型 Types of Learning Tasks",
  "Unsupervised learning includes clustering and dimensionality reduction.",
);
const notes = doc("notes", [taxonomy]);
const slides = doc(
  "slides",
  [
    concepts,
    page("聚类 Clustering", "Clustering is a grouping method."),
    page("监督学习", "有标注的数据"),
    page("降维方法", "Dimensionality reduction"),
  ],
  "课件",
);
const graph = [
  {
    id: "types",
    title: "学习任务的类型 Types of Learning Tasks",
    refs: ["slides:0"],
    kind: "concept",
  },
  { id: "supervised", title: "监督学习", refs: ["slides:2"], kind: "concept" },
  {
    id: "clustering",
    title: "聚类 Clustering",
    refs: ["slides:1"],
    kind: "concept",
  },
];
const state = {
  ...empty,
  agent: { knowledge: { nodes: graph } },
  trail: ["slides:2"],
  chat: [
    { user: true, text: "昨天的阅读问题" },
    { text: "昨天的对话", refs: ["slides:2"] },
  ],
};
const all = items([notes, slides], state);
const card = studyDeck(all, state).find((c) => c.card.angle === "任务归类");
const focus = {
  card,
  id: cardThreadId(card),
  revealed: true,
  links: cardLinks(all, state, card),
  index: 0,
};

test("example fields, dangling English and numeric fragments do not become recall targets", () => {
  assert.deepEqual(extractFacts(example), []);
  assert.deepEqual(
    extractFacts({
      ...example,
      title: "训练样本",
      text: example.text.replace("Attributes", ""),
    }),
    [],
  );
  assert.deepEqual(
    extractFacts(
      page(
        "决策树",
        "Boolean attributes are there, given that\n第1轮：取第1份做验证集，其余合并做训练集。",
      ),
    ),
    [],
  );
  const real = page(
    "熵",
    "Hungry: is the customer hungry?\nEntropy is the measure of randomness.",
  );
  const s = { ...empty, marks: { "d:0": { due: 2, wrong: 1 } } };
  const deck = studyDeck(items([doc("d", [real])], s), s);
  assert.equal(deck.length, 1);
  assert.match(deck[0].question, /Entropy/);
  assert.notEqual(deck[0].key, "d:0");
  assert.equal(deck[0].m.wrong, undefined);
  const custom = {
    ...empty,
    marks: { "d:0": { question: "哪个是输入特征？", answer: "Hungry" } },
  };
  assert.equal(
    studyDeck(items([doc("d", [example])], custom), custom)[0].answer,
    "Hungry",
  );
});

test("card terms find real bilingual pages and graph concepts across import folders", () => {
  assert.ok(card.key.startsWith("fact:"));
  const links = focus.links;
  assert.equal(links.sources[0].key, "notes:0");
  assert.ok(links.concepts.some((c) => c.node?.id === "types"));
  assert.ok(links.concepts.some((c) => c.node?.id === "clustering"));
  assert.ok(!links.concepts.some((c) => c.node?.id === "supervised"));
  assert.ok(links.concepts.some((c) => c.title === "无监督学习"));
  assert.ok(links.related.some((p) => p.key === "slides:0"));
  assert.ok(!links.related.some((p) => p.key === "slides:2"));
  const plain = cardLinks(all, empty, card);
  assert.ok(plain.concepts.some((c) => c.page?.key === "slides:1"));
  assert.equal(new Set(plain.related).size, plain.related.length);
});

test("unrelated courses and read-only slides never supply card evidence", () => {
  const other = doc("elsewhere", [concepts], "另一门课");
  const pool = items([notes, other], empty);
  assert.deepEqual(cardLinks(pool, empty, card).related, []);
  const restricted = { ...state, exam: { roles: { slides: "仅阅读" } } };
  const turn = cardTurn(restricted, focus, "为什么？", true);
  assert.deepEqual(
    turn.refs.map((x) => x.key),
    ["notes:0"],
  );
  assert.throws(
    () =>
      cardTurn(
        { ...state, exam: { roles: { notes: "仅阅读" } } },
        focus,
        "为什么？",
        true,
      ),
    /仅阅读/,
  );
  assert.throws(
    () =>
      cardTurn(
        state,
        { ...focus, links: { ...focus.links, sources: [] } },
        "本页",
        true,
      ),
    /出处/,
  );
});

test("chat follows a specific fact, independent of the last reader page, late replies and memory preference", () => {
  const turn = cardTurn(state, focus, "讲解本页", true);
  assert.match(turn.prompt, /聚类与降维/);
  assert.match(turn.prompt, /参考答案.*无监督学习/);
  assert.match(turn.prompt, /\[1\].*notes.*第 1 页/);
  assert.doesNotMatch(turn.prompt, /昨天的对话|有标注的数据/);
  assert.deepEqual(turn.history, []);
  const reply = cardReply(focus, turn, "聚类可以按相似程度分组 [1] [99]");
  assert.match(reply.text, /出处待核对/);
  const updated = appendCardTurn(state, focus, "讲解本页", reply);
  assert.equal(updated.chat, state.chat);
  assert.equal(updated.events, state.events);
  assert.equal(updated.marks, state.marks);
  assert.equal(cardTurn(updated, focus, "举个例子", true).history.length, 2);
  const independent = cardTurn(updated, focus, "为什么？", false);
  assert.deepEqual(independent.history, []);
  assert.match(independent.prompt, /聚类与降维/);
  const other = studyDeck(all, state).find((c) => c.card.angle === "判断依据");
  assert.deepEqual(
    cardHistory(updated, { ...focus, id: cardThreadId(other) }),
    [],
  );
  assert.notEqual(cardThreadId({ ...card, answer: "修改过的答案" }), focus.id);
  const hidden = { ...focus, revealed: false };
  assert.deepEqual(cardHistory(updated, hidden), []);
  const hint = cardTurn(updated, hidden, "提示", true);
  assert.match(hint.prompt, /不能直接/);
  assert.doesNotMatch(cardReply(hidden, hint, "").text, /无监督学习/);
});

test("a selected chapter generates only quoted, distinct cards, and those stay linked to the same scope", () => {
  const materials = [
    doc("trees", [example, concepts]),
    doc("other", [taxonomy]),
  ];
  const pages = items(materials, empty);
  const ranges = [{ docId: "trees", from: 0, to: 0, label: "示例" }];
  const sources = flashSources(pages, empty, ranges);
  assert.deepEqual(
    sources.map((s) => s.key),
    ["trees:0"],
  );
  assert.doesNotMatch(flashPrompt(sources, 3, [card]), /Unsupervised learning/);
  const good = {
    topic: "决策树",
    source: 1,
    quote: "Alternate: is another place to eat within walking distance?",
    question: "什么是这棵决策树要预测的结果？",
    answer: "是否等位。",
    hint: "区分输入和输出。",
  };
  const batch = generatedFlashSet(
    JSON.stringify([
      { ...good, source: 2 },
      { ...good, quote: "an unrelated quote" },
      { ...good, question: "请说出英文名？" },
      good,
      good,
      {
        ...good,
        question: "举一个这棵树可以使用的输入特征。",
        answer: "餐厅有多少顾客。",
      },
    ]),
    sources,
    ranges,
    5,
    [],
  );
  assert.equal(batch.cards.length, 2);
  const s = { ...empty, agent: { flashSets: [batch] } };
  const deck = studyDeck(pages, s).filter((c) => c.card.setId === batch.id);
  assert.equal(deck.length, 2);
  assert.notEqual(deck[0].key, deck[1].key);
  assert.equal(plan(deck, s, 1).length, 2);
  const next = applyRating(s, rateCard(deck[0], false, 1));
  assert.equal(next.marks[deck[0].key].wrong, 1);
  assert.equal(next.marks["trees:0"], undefined);
  const links = cardLinks(pages, s, deck[0]);
  const turn = cardTurn(
    s,
    { ...focus, card: deck[0], links: { ...links, related: pages.slice(1) } },
    "详细解答",
    true,
  );
  assert.deepEqual(
    turn.refs.map((x) => x.key),
    ["trees:0"],
  );
  assert.doesNotMatch(turn.prompt, /Unsupervised learning/);
  assert.ok(
    !studyDeck(pages, { ...s, exam: { roles: { trees: "仅阅读" } } }).some(
      (c) => c.card.setId,
    ),
  );
  const changed = items([doc("trees", [concepts])], s);
  assert.ok(!studyDeck(changed, s).some((c) => c.card.setId));
  assert.throws(
    () => generatedFlashSet(JSON.stringify([good]), sources, ranges, 2, deck),
    /新闪卡/,
  );
});

test("selected ranges are interleaved and weak pages get priority without sending private notes", () => {
  const d = doc(
    "many",
    Array.from({ length: 24 }, (_, i) => ({
      ...taxonomy,
      title: "知识点" + i,
    })),
  );
  const s = { ...empty, marks: { "many:23": { wrong: 1, note: "私人笔记" } } };
  const pages = items([d, slides], s);
  const sources = flashSources(pages, s, [wholeDoc(d), wholeDoc(slides)]);
  assert.equal(sources[0].key, "many:23");
  assert.match(sources[1].key, /^slides:/);
  assert.equal(sources.length, 20);
  assert.doesNotMatch(flashPrompt(sources, 5, []), /私人笔记/);
  assert.throws(() => flashSources(pages, s, []), /范围/);
});

test("scoped cards link the worked example before broad matches and stay in the chosen pages", () => {
  const first = page(
    "交叉验证 Cross validation",
    "Average the validation scores from the training folds.",
  );
  const solution = page(
    "确定树的最优大小",
    "Repeat training on each fold and compare the average validation error.",
  );
  const slides = doc("决策树", [
    page("独立", "范围外"),
    first,
    solution,
    page("决策树分类", "决策树基本概念"),
  ]);
  const elsewhere = doc("贝叶斯分类", [page("独立", "独立假设")]);
  const set = {
    id: "cv",
    ranges: [{ docId: slides.id, from: 1, to: 3, label: "选中页" }],
    requested: 1,
    cards: [
      {
        source: slides.id + ":1",
        topic: "选择最大深度",
        quote: first.text,
        question: "如何用独立的验证折为决策树选择深度？",
        answer: "选择平均验证误差最小的深度。",
        angle: "模型选择",
      },
    ],
  };
  const s = {
    ...empty,
    agent: {
      flashSets: [set],
      knowledge: {
        nodes: [
          {
            id: "unrelated",
            title: "独立",
            refs: ["贝叶斯分类:0"],
            kind: "concept",
          },
          {
            id: "mixed",
            title: "选择最大深度",
            refs: ["决策树:0", "决策树:1"],
            kind: "concept",
          },
        ],
      },
    },
  };
  const pool = items([elsewhere, slides], s);
  const generated = studyDeck(pool, s).find((c) => c.card.setId === set.id);
  const links = cardLinks(pool, s, generated);
  assert.deepEqual(
    links.related.map((p) => p.key),
    ["决策树:2"],
  );
  assert.ok(links.concepts.some((c) => c.page?.key === "决策树:2"));
  assert.ok(links.concepts.every((c) => c.page?.d === slides && c.page.i >= 1));
  const next = cardTurn(
    s,
    { ...focus, card: generated, links },
    "选完怎么办？",
    true,
  );
  assert.match(next.prompt, /average validation error/);
  assert.doesNotMatch(next.prompt, /贝叶斯|范围外|决策树基本概念/);
});

test("a scoped acronym in parentheses finds the definition under a shortened lecture heading", () => {
  const primary = page(
    "聚合算法",
    "Choose the closest clusters and update the proximity matrix.",
  );
  const definition = page(
    "Cluster Similarity",
    "Cluster Similarity: MIN or Single Link\nSimilarity of two clusters is based on the two most similar (closest) points in the different clusters.",
  );
  const slides = doc("聚类", [
    primary,
    page("聚合算法", "Start with individual points and a proximity matrix."),
    definition,
    { ...definition },
  ]);
  const saved = {
    id: "cluster",
    ranges: [{ docId: slides.id, from: 0, to: 2 }],
    cards: [
      {
        source: "聚类:0",
        topic: "层次聚类",
        quote: primary.text,
        question: "单链接（MIN）如何更新距离？",
        answer: "选跨簇点对距离的最小值。",
        angle: "步骤",
      },
    ],
  };
  const s = { ...empty, agent: { flashSets: [saved] } };
  const pool = items([slides], s);
  const generated = studyDeck(pool, s).find((c) => c.card.setId === saved.id);
  const links = cardLinks(pool, s, generated);
  assert.equal(links.related[0].key, "聚类:2");
  assert(!links.related.some((p) => p.key === "聚类:3"));
  const turn = cardTurn(
    s,
    { ...focus, card: generated, links },
    "为什么取较小值？",
    true,
  );
  assert.equal(turn.refs[0].key, "聚类:0");
  assert.match(turn.prompt, /two most similar/);
});

test("a contrast follow-up resolves the previous acronym only in selected pages and only with memory", () => {
  const primary = page(
    "评价方法",
    "Choose the criterion according to whether reference labels are available.",
  );
  const related = page(
    "AMI",
    "Adjusted mutual information (AMI)\nThis measure accounts for chance agreement between different partitions when reference labels are available.",
  );
  const slides = doc("validation", [primary, related, { ...related }]);
  const set = {
    id: "v",
    ranges: [{ docId: slides.id, from: 0, to: 1 }],
    cards: [
      {
        source: "validation:0",
        topic: "外部评价",
        quote: primary.text,
        question: "这个例子是否需要真实标签？",
        answer: "需要",
        angle: "判断",
      },
    ],
  };
  const s = { ...empty, agent: { flashSets: [set] } };
  const pool = items([slides], s);
  const generated = studyDeck(pool, s).find((c) => c.card.setId === set.id);
  const current = {
    ...focus,
    id: cardThreadId(generated),
    card: generated,
    revealed: true,
    links: { sources: [pool[0]], related: [], concepts: [] },
  };
  const q = "其他指标呢？";
  const first = cardTurn(s, current, q, true, pool);
  const updated = appendCardTurn(
    s,
    current,
    q,
    cardReply(current, first, "还可以考虑调整互信息（AMI）。"),
  );
  const more = (state, remember) =>
    cardTurn(state, current, "如果改用调整互信息呢？", remember, pool);
  assert.deepEqual(
    more(updated, true).refs.map((x) => x.key),
    ["validation:0", "validation:1"],
  );
  assert.deepEqual(
    more(updated, false).refs.map((x) => x.key),
    ["validation:0"],
  );
  const reduced = {
    ...updated,
    agent: {
      flashSets: [{ ...set, ranges: [{ docId: slides.id, from: 0, to: 0 }] }],
    },
  };
  assert.deepEqual(
    more(reduced, true).refs.map((x) => x.key),
    ["validation:0"],
  );
});
