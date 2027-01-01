import type { Item, State } from "../core.ts";
import { availableQuizSource, quizNodes } from "./quizScope.ts";
import { role } from "../exam.ts";
import { verifyMathText } from "./libraryImport.ts";
import { quizSession } from "./tutor.ts";
import type { PaperStudy, QuizQuestion, QuizSession } from "./types.ts";

type PaperInput = {
  version: 1;
  id: string;
  title: string;
  questions: (PaperStudy &
    Pick<QuizQuestion, "question" | "answer" | "topic" | "hint"> & {
      source: string;
      solution: string;
    })[];
};

function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw Error(message);
}

function field(value: string, label: string, max = 120) {
  check(
    typeof value === "string" && value.trim() && value.length <= max,
    label + " 缺失或超长",
  );
  return verifyMathText(value.trim(), label);
}

// One batch is checked in full before any paper is installed. Question and
// solution pages are separate from the examples used for teaching.
export function importPapers(
  input: unknown,
  all: Item[],
  state: State,
  now = Date.now(),
) {
  check(
    Array.isArray(input) && input.length && input.length <= 50,
    "请提供试卷数组（1–50 套）",
  );
  const pages = new Map(
    all.filter((x) => availableQuizSource(x, state)).map((x) => [x.key, x]),
  );
  const nodes = new Set(quizNodes(pages, state).map((n) => n.id));
  const ids = new Set<string>();
  const papers = [...(state.agent?.papers || [])];
  for (const row of input as PaperInput[]) {
    check(
      row?.version === 1 &&
        typeof row.id === "string" &&
        /^[\w-]{1,80}$/.test(row.id) &&
        !ids.has(row.id),
      "试卷版本或编号有误，或同批编号重复",
    );
    ids.add(row.id);
    const title = field(row.title, "卷名");
    check(
      Array.isArray(row.questions) &&
        row.questions.length &&
        row.questions.length <= 200,
      title + " 需要 1–200 题",
    );
    const labels = new Set<string>();
    const questions = row.questions.map((q, i): QuizQuestion => {
      const at = title + " 第 " + (i + 1) + " 项";
      const label = field(q?.label, at + " 题号", 20);
      check(
        !labels.has(label) && Number.isFinite(q.points) && q.points > 0,
        at + " 题号重复或分值有误",
      );
      labels.add(label);
      check(
        pages.has(q.source) && pages.has(q.solution),
        at + " 题面或解答来源不可用",
      );
      check(
        Array.isArray(q.notes) && q.notes.every((k) => pages.has(k)),
        at + " 笔记不可用",
      );
      check(
        Array.isArray(q.concepts) && q.concepts.every((k) => nodes.has(k)),
        at + " 知识点不存在或主来源不可用",
      );
      check(Array.isArray(q.examples), at + " 需要教材对照列表");
      const examples = q.examples.map((e) => {
        const x = pages.get(e?.key);
        check(x && role(x.d, state) === "教材", at + " 教材来源不可用");
        return {
          key: x.key,
          title: field(e.title, at + " 例题"),
          why: field(e.why, at + " 对照说明", 800),
        };
      });
      return {
        id: row.id + "-" + label,
        type: "short",
        selfAssess: true,
        question: field(q.question, at + " 题干", 6000),
        topic: field(q.topic, at + " 考点"),
        hint: field(q.hint, at + " 提示", 1000),
        answer: field(q.answer, at + " 解答", 12000),
        keyPoints: [],
        refs: [q.source, q.solution],
        study: {
          label,
          points: q.points,
          origin: field(q.origin, at + " 题源"),
          rubric: field(q.rubric, at + " 评分建议", 1200),
          concepts: q.concepts,
          examples,
          notes: q.notes,
        },
      };
    });
    const old = papers.find((p) => p.paper?.id === row.id);
    if (old) {
      check(
        old.paper?.title === title &&
          JSON.stringify(questions) === JSON.stringify(old.questions),
        title + " 与已有试卷编号冲突，请为新版另设编号",
      );
      continue;
    }
    const session: QuizSession = quizSession(questions, now);
    session.id = "paper-" + row.id + "-" + session.id;
    session.paper = { id: row.id, title };
    papers.push(session);
  }
  return papers;
}
