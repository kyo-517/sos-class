import type { Item, State } from "./core.ts";
import type { QuizQuestion, QuizSession } from "./agent/types.ts";
import { availableQuizSource, quizNodes } from "./agent/quizScope.ts";
import { role } from "./exam.ts";
import { practiceLinks } from "./practice.ts";
import { rank, normalize, words } from "./retrieve.ts";
import { recordMistakes } from "./notebook.ts";
import type { CardFocus } from "./cardChat.ts";

export const findExamples =
  "请找教材里类似的例题，比较条件和解法，指出相关知识点，先不揭晓本题答案。";
export const solveQuiz =
  "请逐步解答本题，解释每一步用到的条件，并指出容易漏掉的得分点。";

function candidates(pages: Item[], task: QuizQuestion) {
  const topic = normalize(task.topic);
  const terms = words(topic).filter((w) => w.length >= 2);
  const books = pages.filter(
    (x) => /(?:例(?:题)?\s*\d|example\s*\d)/i.test(x.text) && !x.stamp,
  );
  if (!terms.length) return [];
  return rank(books, task.topic + " " + task.question)
    .filter((x) => {
      const text = normalize(x.text);
      return (
        text.includes(topic) ||
        terms.filter((t) => text.includes(t)).length >=
          Math.max(2, Math.ceil(terms.length / 2))
      );
    })
    .slice(0, 2)
    .map((page) => ({
      page,
      title: "教材例题候选",
      why: "按本题考点匹配，请对照原页确认题设和方法。",
    }));
}

export function quizSupport(all: Item[], state: State, task: QuizQuestion) {
  const pages = all.filter((x) => availableQuizSource(x, state));
  const byKey = new Map(pages.map((x) => [x.key, x]));
  const sources = task.refs.flatMap((k) => byKey.get(k) ?? []);
  if (!sources.length || sources.length !== task.refs.length) return;
  const study = task.study;
  const nodes = quizNodes(byKey, state);
  const concepts = study
    ? study.concepts.flatMap((id) => nodes.find((n) => n.id === id) ?? [])
    : practiceLinks(pages, nodes, task).nodes;
  const notes = study?.notes.flatMap((k) => byKey.get(k) ?? []) || [];
  let examples =
    study?.examples.flatMap((e) => {
      const page = byKey.get(e.key);
      return page && role(page.d, state) === "教材"
        ? [{ page, title: e.title, why: e.why }]
        : [];
    }) || [];
  if (!examples.length)
    examples = candidates(
      pages.filter((x) => role(x.d, state) === "教材"),
      task,
    );
  // Another paper can index a different textbook example of the same
  // primary concept. Reuse only the locator, never another paper's answer
  // or the comparison written for its particular question.
  const primary = concepts[0];
  const related =
    primary &&
    state.agent?.papers
      ?.flatMap((p) => p.questions)
      .find((q) => {
        const e = q.study?.examples[0];
        const page = e && byKey.get(e.key);
        return (
          q !== task &&
          page &&
          role(page.d, state) === "教材" &&
          q.study?.concepts[0] === primary.id &&
          q.refs.every((k) => byKey.has(k)) &&
          !examples.some((other) => other.page === page)
        );
      })?.study?.examples[0];
  const similar =
    related && primary
      ? {
          page: byKey.get(related.key)!,
          title: related.title,
          why:
            "同一知识点「" +
            primary.title +
            "」的另一处教材对照。请比较两题的已知条件。",
        }
      : undefined;
  return { sources, notes, examples, concepts, similar };
}

export type QuizSupport = NonNullable<ReturnType<typeof quizSupport>>;

export function quizFocus(quiz: QuizSession, support: QuizSupport): CardFocus {
  const task = quiz.questions[quiz.index];
  const examples = support.similar
    ? [...support.examples, support.similar]
    : support.examples;
  return {
    id: "quiz:" + quiz.id + ":" + task.id,
    index: quiz.index,
    quiz: { task, examples },
    card: {
      ...support.sources[0],
      question: task.question,
      answer: task.answer,
    },
    revealed: true,
    links: {
      sources: support.sources,
      related: [...examples.map((e) => e.page), ...support.notes],
      concepts: support.concepts.map((node) => ({ node, title: node.title })),
    },
  };
}

export function savePaper(
  state: State,
  previous: QuizSession,
  next: QuizSession,
): State {
  const papers = state.agent?.papers;
  if (!papers?.includes(previous)) return state;
  return {
    ...state,
    agent: {
      ...state.agent,
      papers: papers.map((p) => (p === previous ? next : p)),
      quizMistakes: recordMistakes(state.agent?.quizMistakes, next),
    },
  };
}
