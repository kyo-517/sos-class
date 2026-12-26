import { reviewCard, type Item, type State } from "../core.ts";
import {
  canonical,
  extractFacts,
  genericQuestion,
  answerPoints,
  type Fact,
} from "./facts.ts";
import type { QuizQuestion } from "./types.ts";

function tag(s: string) {
  let result = 2166136261;
  for (let i = 0; i < s.length; i++)
    result = Math.imul(result ^ s.charCodeAt(i), 16777619);
  return (result >>> 0).toString(36);
}
function grams(text: string) {
  const set = new Set<string>();
  for (let i = 0; i < text.length - 1; i++) set.add(text.slice(i, i + 2));
  return set;
}
function similar(a: string, b: string) {
  if (a === b) return true;
  if (
    Math.min(a.length, b.length) < 9 ||
    Math.min(a.length, b.length) < Math.max(a.length, b.length) * 0.76
  )
    return false;
  const left = grams(a),
    right = grams(b);
  let count = 0;
  for (const g of left) if (right.has(g)) count++;
  return (2 * count) / (left.size + right.size) >= 0.83;
}
function identity(q: string) {
  return canonical(
    q
      .replace(/^(请问|请简述|请说明|请解释|请回答|请)/, "")
      .replace(/如何定义|是什么|什么是/g, "定义"),
  );
}
export function duplicate(
  a: { question: string; answer: string },
  b: { question: string; answer: string },
) {
  const x = identity(a.question),
    y = identity(b.question);
  if (/[=<>≤≥]/.test(a.question + b.question))
    return (
      a.question.replace(/\s/g, "") === b.question.replace(/\s/g, "") &&
      a.answer === b.answer
    );
  if (x === y) return true;
  if (
    (a.question.match(/\d+/g) || []).join() !==
    (b.question.match(/\d+/g) || []).join()
  )
    return false;
  const left = canonical(a.answer),
    right = canonical(b.answer);
  return (
    (similar(x, y) && similar(left, right)) ||
    (left.length >= 14 && left === right && x.length >= 8 && y.length >= 8)
  );
}

const factCache = new WeakMap<Item["d"]["pages"][number], Fact[]>();
function candidates(x: Item) {
  if (!reviewCard(x)) return [];
  if (
    (x.m.question?.trim() || !genericQuestion(x.question)) &&
    x.answer?.trim() &&
    (!x.autoQuestion ||
      x.autoQuestion !== x.question ||
      x.m.question ||
      x.m.answer)
  ) {
    return [
      {
        angle: x.m.question ? "自测" : "课件题",
        question: x.question,
        answer: x.answer,
      },
    ];
  }
  if (x.stamp && !x.m.question) return [];
  const original = x.d.pages[x.i];
  const cached =
    original && !x.m.ocr && !x.m.title && !x.m.formula && !x.m.keyPoints;
  if (cached && factCache.has(original)) return factCache.get(original)!;
  const facts = extractFacts({
    ...x,
    text: [x.text, ...(x.m.keyPoints || [])].join("\n"),
  });
  if (cached) factCache.set(original, facts);
  return facts;
}

// Page items keep their original keys for the reader. Each extra recall target
// has its own scheduling identity; citations always refer to real pages.
const decks = new WeakMap<
  Item[],
  { marks: State["marks"]; sets: unknown; cards: Item[] }
>();
export function studyDeck(all: Item[], state: State): Item[] {
  const cached = decks.get(all);
  const sets = state.agent?.practiceSets;
  if (cached?.marks === state.marks && cached.sets === sets)
    return cached.cards;
  const cards: Item[] = [];
  const exact = new Map<string, Item>(),
    answers = new Map<string, Item[]>(),
    topics = new Map<string, Item[]>();
  const supplements = new Map<string, Fact[]>();
  for (const fact of Object.values(sets || {}).flat())
    supplements.set(fact.source, [
      ...(supplements.get(fact.source) || []),
      fact,
    ]);
  const ordered = all.slice().sort((a, b) => priority(b) - priority(a));
  function priority(x: Item) {
    return (
      Number(!!x.m.question) * 4 + Number(!!x.m.wrong) * 2 + Number(!!x.m.due)
    );
  }
  for (const x of ordered) {
    const facts = candidates(x);
    const extra = (supplements.get(x.key) || []).filter(
      (f) =>
        f.quote &&
        x.text.replace(/\s/g, "").includes(f.quote.replace(/\s/g, "")),
    );
    for (const [index, fact] of [...facts.slice(0, 10), ...extra].entries()) {
      const group = x.d.course + "\n";
      const id =
        group +
        (fact.exactFormula || /[=<>≤≥]/.test(fact.question)
          ? fact.question.replace(/\s/g, "") + "=" + fact.answer
          : identity(fact.question));
      const signature = group + canonical(fact.answer);
      const peers = answers.get(signature) || [];
      const topic = group + canonical(x.title) + "|" + fact.angle;
      const related = topics.get(topic) || [];
      const existing =
        exact.get(id) ||
        peers.find((peer) => duplicate(peer, fact)) ||
        related.find((peer) => duplicate(peer, fact));
      if (existing) {
        if (!existing.card!.refs.includes(x.key))
          existing.card!.refs.push(x.key);
        continue;
      }
      const key =
        index === 0 && !fact.nodeId
          ? x.key
          : "fact:" + tag(id) + ":" + tag(signature);
      const card: Item = {
        ...x,
        key,
        m: key === x.key ? x.m : state.marks[key] || {},
        question: fact.question,
        answer: fact.answer,
        card: { ...fact, refs: [x.key] },
      };
      cards.push(card);
      exact.set(id, card);
      peers.push(card);
      answers.set(signature, peers);
      related.push(card);
      topics.set(topic, related);
    }
  }
  // Priority chooses the retained copy, not the order the student sees.
  const sourceOrder = new Map(all.map((x, i) => [x.key, i]));
  cards.sort(
    (a, b) =>
      sourceOrder.get(a.card!.refs[0])! - sourceOrder.get(b.card!.refs[0])!,
  );
  decks.set(all, { marks: state.marks, sets, cards });
  return cards;
}
export function cardQuiz(x: Item): QuizQuestion {
  const fact = x.card,
    test = fact?.test;
  return {
    id: "card-" + tag(x.key),
    topic: x.title,
    nodeId: fact?.nodeId,
    type: "short",
    angle: fact?.angle,
    question: test?.question || x.question,
    answer: test?.answer || x.answer,
    keyPoints: test?.points || answerPoints(x.answer),
    exactFormula: fact?.exactFormula,
    ordered: !fact?.nodeId && !!test?.question.includes("按顺序"),
    hint: fact?.exactFormula
      ? "按课件原式输入，保留符号的大小写。"
      : test
        ? "先找出描述中的条件和目标，再与概念对应。"
        : "从题目中的对象、约束和结论入手。",
    refs: fact?.refs || [x.key],
  };
}
export function diverse<T extends { angle?: string }>(rows: T[]) {
  const counts = new Map<string, number>();
  return rows
    .map((row) => {
      const angle = row.angle || "其他";
      const order = counts.get(angle) || 0;
      counts.set(angle, order + 1);
      return { row, order };
    })
    .sort((a, b) => a.order - b.order)
    .map((x) => x.row);
}
