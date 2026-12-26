import { studyDeck } from "./agent/deck.ts";
import type { Item, State } from "./core.ts";
import type { QuizQuestion, QuizAnswer, QuizSession } from "./agent/types.ts";

export type QuizMistake = {
  task: QuizQuestion;
  answer: QuizAnswer;
  wrong: number;
  reviewed: boolean;
};
export function recordMistakes(
  previous: QuizMistake[] = [],
  quiz?: QuizSession,
) {
  if (!quiz) return previous;
  let rows = previous;
  for (const answer of quiz.answers) {
    const task = quiz.questions.find((q) => q.id === answer.questionId);
    if (!task) continue;
    const old = rows.find(
      (r) =>
        (!r.task.nodeId || !task.nodeId || r.task.nodeId === task.nodeId) &&
        r.task.question === task.question &&
        r.task.refs.join("|") === task.refs.join("|"),
    );
    if ((old && old.answer.at >= answer.at) || (!old && answer.correct))
      continue;
    rows = [
      {
        task:
          old?.task.nodeId && !task.nodeId
            ? { ...task, nodeId: old.task.nodeId }
            : task,
        answer,
        wrong: (old?.wrong || 0) + Number(!answer.correct),
        reviewed: answer.correct,
      },
      ...rows.filter((r) => r !== old),
    ];
  }
  return rows;
}

export type BookFilter = {
  view: 4;
  tab: string;
  query: string;
  course: string;
  doc: string;
  selected: string;
  reviewed: boolean;
  order: string;
};
export type Entry = {
  id: string;
  title: string;
  items: Item[];
  page?: Item;
  nodeId?: string;
  quiz?: QuizMistake;
  question: string;
  answer: string;
  wrong: number;
  reviewed: boolean;
  due?: number;
};

export function bookEntries(all: Item[], state: State, tab: string) {
  const rows: Entry[] = [];
  const byKey = new Map(all.map((x) => [x.key, x]));
  const refs = (keys: string[]) =>
    keys.map((k) => byKey.get(k)).filter((x) => x !== undefined);
  const deck = tab === "错题" ? studyDeck(all, state) : [];
  const represented = new Set(deck.map((x) => x.key));
  for (const page of tab === "错题"
    ? [...deck, ...all.filter((x) => x.m.wrong && !represented.has(x.key))]
    : all) {
    if (
      !(tab === "笔记"
        ? page.m.note?.trim()
        : tab === "勾画"
          ? page.m.strokes?.length
          : page.m.wrong)
    )
      continue;
    rows.push({
      id: "page:" + page.key,
      title: page.title || page.d.name,
      items: page.card ? refs(page.card.refs) : [page],
      page,
      question: page.question,
      answer: page.answer,
      wrong: page.m.wrong || 0,
      reviewed: !!page.m.level,
      due: page.m.due,
    });
  }
  if (tab !== "错题") return rows;
  for (const node of state.agent?.knowledge?.nodes || []) {
    const mark = state.agent?.knowledgeProgress?.[node.id];
    if (!mark?.wrong) continue;
    // Individual quiz misses already have their own question and answer rows.
    const manualWrong = mark.wrong - (mark.quizWrong || 0);
    if (manualWrong <= 0) continue;
    rows.push({
      id: "node:" + node.id,
      title: node.title,
      items: refs(node.refs),
      nodeId: node.id,
      question: node.cue || node.title,
      answer: node.summary,
      wrong: manualWrong,
      reviewed: !!mark.level,
      due: mark.due,
    });
  }
  for (const quiz of recordMistakes(
    state.agent?.quizMistakes,
    state.agent?.quiz,
  )) {
    const { task } = quiz;
    rows.push({
      id: "quiz:" + JSON.stringify([task.nodeId, task.question, task.refs]),
      title: task.topic,
      items: refs(task.refs),
      quiz,
      question: task.question,
      answer: task.answer,
      wrong: quiz.wrong,
      reviewed: quiz.reviewed,
    });
  }
  return rows;
}

export function filterEntries(rows: Entry[], f: BookFilter) {
  const words = f.query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const result = rows.filter((r) => {
    if (f.tab === "错题" && r.reviewed !== f.reviewed) return false;
    if (
      (f.course || f.doc) &&
      !r.items.some(
        (x) =>
          (!f.course || x.d.course === f.course) &&
          (!f.doc || x.d.id === f.doc),
      )
    )
      return false;
    const text = [
      r.title,
      r.question,
      r.answer,
      r.page?.m.note,
      r.quiz?.answer.text,
      ...r.items.flatMap((x) => [
        x.d.course,
        x.d.name,
        x.stamp || "第" + (x.i + 1) + "页",
      ]),
    ]
      .join(" ")
      .toLowerCase();
    return words.every((w) => text.includes(w));
  });
  if (f.order === "错误最多") result.sort((a, b) => b.wrong - a.wrong);
  if (f.order === "标题")
    result.sort((a, b) => a.title.localeCompare(b.title, "zh"));
  if (f.order === "到期优先")
    result.sort((a, b) => (a.due ?? Infinity) - (b.due ?? Infinity));
  if (f.tab === "笔记")
    result.sort(
      (a, b) => Number(!!b.page?.m.notePinned) - Number(!!a.page?.m.notePinned),
    );
  return result;
}
