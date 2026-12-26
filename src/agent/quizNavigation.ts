import type { QuizSession } from "./types.ts";

export function quizStatus(quiz: QuizSession, i: number) {
  const q = quiz.questions[i];
  const row = quiz.answers.find((a) => a.questionId === q.id);
  if (row && !row.skipped) return row.correct ? "正确" : "待复习";
  return row?.skipped || quiz.deferred?.includes(q.id) ? "已跳过" : "未答";
}

export function nextPending(quiz: QuizSession, includeSkipped = true) {
  const indices = quiz.questions.map(
    (_, i) => (i + quiz.index + 1) % quiz.questions.length,
  );
  return (
    indices.find((i) => quizStatus(quiz, i) === "未答") ??
    (includeSkipped
      ? indices.find((i) => quizStatus(quiz, i) === "已跳过")
      : undefined)
  );
}

export function visitQuestion(quiz: QuizSession, index: number): QuizSession {
  if (!Number.isInteger(index) || !quiz.questions[index]) return quiz;
  return { ...quiz, status: "answering", index, updatedAt: Date.now() };
}

export function deferQuestion(quiz: QuizSession): QuizSession {
  if (quiz.status !== "answering" || quizStatus(quiz, quiz.index) !== "未答")
    return quiz;
  const deferred = [...(quiz.deferred || []), quiz.questions[quiz.index].id];
  const next = { ...quiz, deferred };
  return visitQuestion(next, nextPending(next, false) ?? quiz.index);
}
