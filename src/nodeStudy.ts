import { cardQuiz, studyDeck, duplicate, diverse } from "./agent/deck.ts";
import {
  sameTopic,
  answerPoints,
  genericQuestion,
  extractFacts,
} from "./agent/facts.ts";
import { review, type Item, type State } from "./core.ts";
import { normalize } from "./retrieve.ts";
import { bookEntries, recordMistakes } from "./notebook.ts";
import { activeExamSignals } from "./agent/exam-signals.ts";
import type {
  KnowledgeNode,
  KnowledgeProgress,
  QuizQuestion,
  QuizSession,
} from "./agent/types.ts";
import {
  examLogistics,
  questionFromSignal,
  quizSession,
} from "./agent/tutor.ts";

export function mastery(mark?: KnowledgeProgress[string]) {
  return !mark
    ? "待学"
    : mark.wrong && !mark.level
      ? "错题"
      : mark.level >= 2
        ? "已掌握"
        : "复习中";
}

export function nodeResources(all: Item[], state: State, node: KnowledgeNode) {
  const refs = new Set(node.refs);
  const byKey = new Map(all.map((x) => [x.key, x]));
  const pages = new Set(all.filter((x) => refs.has(x.key)));
  const courses = new Set([...pages].map((x) => x.d.course));
  const title = normalize(node.title).trim();
  // Reverse the page links used by PracticeLinks, including recording chapters.
  if (!node.guide) {
    for (const x of pages) if (x.sourceKey) refs.add(x.sourceKey);
    for (const x of all) {
      if (
        refs.has(x.key) ||
        (x.sourceKey && refs.has(x.sourceKey)) ||
        (title.length >= 2 &&
          courses.has(x.d.course) &&
          normalize(x.title).trim() === title)
      )
        pages.add(x);
    }
  }
  const namesTopic = (text: string) =>
    title.length >= 2 && normalize(text).includes(title);
  const sameCourse = (keys: string[]) =>
    keys.some((key) => {
      const x = byKey.get(key);
      return x && courses.has(x.d.course);
    });
  const signalQuestions = activeExamSignals(state)
    .map(questionFromSignal)
    .filter(
      (q): q is QuizQuestion =>
        !!q && sameCourse(q.refs) && namesTopic(q.question),
    );
  const sources = [...pages];
  if (node.guide) {
    const order = new Map(node.refs.map((k, i) => [k, i]));
    sources.sort(
      (a, b) => (order.get(a.key) ?? Infinity) - (order.get(b.key) ?? Infinity),
    );
  }
  const relevant = new Set(
    sources
      .filter(
        (x) =>
          sameTopic(x.title, node.title) ||
          namesTopic(x.question || "") ||
          (node.refs.includes(x.key) &&
            !node.summaryEvidence?.includes(x.key) &&
            (node.refs.length === 1 || namesTopic(x.text))) ||
          (node.kind === "formula" && node.refs.includes(x.key)),
      )
      .map((x) => x.key),
  );
  const refsForNode = new Set(sources.map((x) => x.key));
  const cards = studyDeck(all, state).flatMap((card) => {
    if (node.guide && !card.card?.nodeId) return [];
    if (card.card?.nodeId && card.card.nodeId !== node.id) return [];
    const refs = card.card!.refs.filter((key) =>
      card.card?.nodeId === node.id ? refsForNode.has(key) : relevant.has(key),
    );
    if (!refs.length) return [];
    if (
      !card.card?.nodeId &&
      node.kind === "formula" &&
      node.formula &&
      !card.question.includes(node.title) &&
      !card.question.includes(node.formula.split("=")[0].trim()) &&
      !card.answer.includes(node.formula)
    )
      return [];
    const first = byKey.get(refs[0])!;
    return [
      {
        ...card,
        d: first.d,
        i: first.i,
        stamp: first.stamp,
        card: { ...card.card!, refs },
      },
    ];
  });
  const notes = sources
    .filter((x) => x.m.note?.trim())
    .sort((a, b) => Number(!!b.m.notePinned) - Number(!!a.m.notePinned));
  const mistakes = bookEntries(all, state, "错题")
    .filter((row) => {
      if (row.nodeId) return row.nodeId === node.id;
      if (row.page) return row.items.some((x) => pages.has(x));
      const task = row.quiz?.task;
      if (!task) return false;
      if (task.nodeId) return task.nodeId === node.id;
      return (
        row.items.some((x) => pages.has(x)) ||
        (sameCourse(task.refs) &&
          (normalize(task.topic).trim() === title ||
            (task.signalId &&
              (namesTopic(task.topic) || namesTopic(task.question)))))
      );
    })
    .sort(
      (a, b) => Number(a.reviewed) - Number(b.reviewed) || b.wrong - a.wrong,
    );
  return {
    sources,
    cards,
    notes,
    mistakes,
    signalQuestions,
    previous: state.agent?.nodeQuizzes?.[node.id],
  };
}

export function nodeQuestions(
  node: KnowledgeNode,
  resources: ReturnType<typeof nodeResources>,
) {
  const questions: QuizQuestion[] = [];
  const seen = new Set<string>();
  function add(task: QuizQuestion) {
    const key = normalize(task.question).trim();
    if (
      !key ||
      genericQuestion(task.question) ||
      examLogistics(task) ||
      !task.answer.trim() ||
      seen.has(key) ||
      questions.some((x) => duplicate(x, task))
    )
      return;
    seen.add(key);
    questions.push({
      ...task,
      nodeId: node.id,
      id: node.id + "-" + questions.length,
      topic: node.title,
    });
  }
  const title = normalize(node.title).trim();
  const namesTopic = (text: string) =>
    title.length >= 2 && normalize(text).includes(title);
  // A page can cite several different concepts. Shared evidence alone isn't
  // sufficient to reuse a question for a formula or a neighboring concept.
  for (const row of resources.mistakes) {
    const task = row.quiz?.task;
    if (
      !row.reviewed &&
      task &&
      (task.nodeId === node.id || namesTopic(task.question))
    )
      add(task);
  }
  for (const task of resources.signalQuestions) add(task);
  const base = {
    id: "",
    topic: node.title,
    type: "short" as const,
    hint: "先回忆定义，再说明关键条件或用途。",
    refs: node.refs,
  };
  if (node.guide) {
    for (const task of diverse(resources.cards.map(cardQuiz))) add(task);
  } else if (node.kind === "formula" && node.formula) {
    for (const card of resources.cards)
      if (card.card?.nodeId === node.id) add(cardQuiz(card));
    const formula = node.formula.trim();
    const eq = formula.indexOf("=");
    const split =
      eq > 0 &&
      eq < formula.length - 1 &&
      !/[<>!_^{}\\]/.test(formula.slice(0, eq));
    const answer = split ? formula.slice(eq + 1).trim() : formula;
    add({
      ...base,
      question:
        (split
          ? "补全公式 $" + formula.slice(0, eq) + "=\\,?$ 的右侧。"
          : "写出「" + node.title + "」的公式。") +
        "请按原式输入，忽略空格，区分大小写。",
      answer,
      keyPoints: [answer],
      angle: "公式",
      exactFormula: true,
      hint: "留意符号的上下标和运算顺序。",
    });
  } else {
    const tasks = resources.cards
      .map(cardQuiz)
      .sort((a, b) => Number(!!b.nodeId) - Number(!!a.nodeId));
    for (const task of diverse(tasks)) add(task);
    const summary = node.summary?.trim();
    if (
      summary &&
      questions.length < 3 &&
      !/^暂无可靠|^当前只可靠/.test(summary) &&
      !tasks.some((x) => normalize(x.answer) === normalize(summary))
    ) {
      const facts = extractFacts({
        title: node.title,
        text: summary,
        formula: [],
      });
      for (const f of facts.slice(0, 3)) {
        add({
          ...base,
          question: f.question,
          angle: f.angle,
          answer: f.answer,
          keyPoints: answerPoints(f.answer),
        });
      }
    }
  }
  const previous = resources.previous;
  if (previous?.status === "finished") {
    const solved = new Set(
      previous.answers
        .filter((a) => a.correct)
        .map(
          (a) =>
            previous.questions.find((q) => q.id === a.questionId)?.question,
        ),
    );
    questions.sort(
      (a, b) => Number(solved.has(a.question)) - Number(solved.has(b.question)),
    );
  }
  return questions.slice(0, 5);
}

export function startNodeQuiz(
  state: State,
  nodeId: string,
  questions: QuizQuestion[],
  now = Date.now(),
): State {
  if (!questions.length || questions.some((q) => q.nodeId !== nodeId))
    return state;
  return {
    ...state,
    agent: {
      ...state.agent,
      nodeQuizzes: {
        ...state.agent?.nodeQuizzes,
        [nodeId]: quizSession(questions, now),
      },
    },
  };
}

// Commit the transition, mistake and knowledge mark together. Guard against
// delayed submits from an older session or an already-answered question.
export function commitNodeQuiz(
  state: State,
  nodeId: string,
  next: QuizSession,
): State {
  const agent = state.agent;
  const before = agent?.nodeQuizzes?.[nodeId];
  if (
    !before ||
    before.status !== "answering" ||
    before.id !== next.id ||
    next === before
  )
    return state;
  const sessions = { ...agent?.nodeQuizzes, [nodeId]: next };
  if (next.index === before.index && next.status === "finished")
    return { ...state, agent: { ...agent, nodeQuizzes: sessions } };
  const answer = next.answers.at(-1);
  const task = before.questions[before.index];
  if (
    !answer ||
    next.questions !== before.questions ||
    (next.status === "answering" && !next.questions[next.index]) ||
    before.answers.some(
      (a) => a.questionId === answer.questionId && !a.skipped,
    ) ||
    task?.nodeId !== nodeId ||
    task.id !== answer.questionId ||
    !agent?.knowledge?.nodes.some((n) => n.id === nodeId)
  )
    return state;
  const mark = agent.knowledgeProgress?.[nodeId];
  const stats = mark?.quizStats;
  const updated = {
    ...review(mark || {}, answer.correct, answer.at),
    quizWrong: (mark?.quizWrong || 0) + Number(!answer.correct),
    quizStats: {
      attempts: (stats?.attempts || 0) + 1,
      correct: (stats?.correct || 0) + Number(answer.correct),
      skipped: (stats?.skipped || 0) + Number(!!answer.skipped),
    },
  };
  return {
    ...state,
    agent: {
      ...agent,
      nodeQuizzes: sessions,
      quizMistakes: recordMistakes(agent.quizMistakes, next),
      knowledgeProgress: { ...agent.knowledgeProgress, [nodeId]: updated },
    },
  };
}
