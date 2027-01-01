import type { Doc, Item, State } from "../core.ts";
import { headings, omitted, role } from "../exam.ts";
import { librarySources } from "./studyLibrary.ts";
import type { QuizOptions, QuizRange } from "./types.ts";

export function availableQuizSource(x: Item, state: State) {
  return (
    !x.d.preview && role(x.d, state) !== "仅阅读" && !omitted(state, x.d, x.i)
  );
}

// A previously built graph can outlive an OCR edit or a change in scope.
export function quizNodes(pages: Map<string, Item>, state: State) {
  const library = state.agent?.studyLibrary;
  const live = library && librarySources([...pages.values()], state, library);
  return (state.agent?.knowledge?.nodes || []).filter(
    (n) => pages.has(n.refs[0]) && (!n.guide || live?.has(n.refs[0])),
  );
}

export function quizMaterial(doc: Doc, state: State) {
  return (
    ["pdf", "pptx", "docx", "md", "txt"].includes(doc.ext) &&
    ["课件", "教材", "补充资料", "往年题"].includes(role(doc, state))
  );
}

export function wholeDoc(d: Doc): QuizRange {
  return { docId: d.id, from: 0, to: d.pages.length - 1, label: d.name };
}

export function quizChapters(d: Doc, state: State): QuizRange[] {
  const explicit =
    state.exam?.outlines?.[d.id]?.length ||
    d.pages.some((p) => p.bookmarks?.length);
  const rows = headings(d, state)
    .filter(
      (h) =>
        explicit ||
        /^(?:第.{1,6}[章节讲]|§|chapter\s*\d|lec(?:ture)?\s*\d)/i.test(h.title),
    )
    .sort((a, b) => a.i - b.i);
  return rows.map((h, i) => {
    const end = rows.slice(i + 1).find((x) => x.i > h.i && x.depth <= h.depth);
    return {
      docId: d.id,
      from: h.i,
      to: (end?.i ?? d.pages.length) - 1,
      label: h.title,
    };
  });
}

export function quizPages(all: Item[], state: State, ranges?: QuizRange[]) {
  // Filter before studyDeck merges duplicate sources from different documents.
  return all.filter(
    (x) =>
      quizMaterial(x.d, state) &&
      !omitted(state, x.d, x.i) &&
      (!ranges ||
        ranges.some((r) => x.d.id === r.docId && x.i >= r.from && x.i <= r.to)),
  );
}

export function scopeLabel(options?: QuizOptions) {
  if (options?.ranges)
    return options.ranges.map((r) => r.label).join("、") || "未匹配到章节";
  if (options?.topic) return options.topic;
  return options?.mode === "materials"
    ? "全部课件与教材"
    : options?.mode === "signals"
      ? "课堂重点"
      : "综合练习";
}

export const quizRequest =
  /(?:生成|出|来).{0,20}(?:模拟题|练习题|测验题|[道个几两一二三四五六七八九十\d]题)|考考我|测试我|开始.{0,6}(?:模拟对答|复习对答|模拟测验)|换一组|再来一组/;
const number = (s: string) => {
  if (/^\d+$/.test(s)) return Number(s);
  const digit = (n: string) =>
    "零一二三四五六七八九".indexOf(n.replace("两", "二"));
  const [ten, unit] = s.split("十");
  return unit === undefined
    ? digit(ten)
    : (ten ? digit(ten) : 1) * 10 + (unit ? digit(unit) : 0);
};
const chapterNumber = (title: string) => {
  const match = title.match(
    /(?:第\s*([两一二三四五六七八九十\d]+)\s*[章讲]|(?:lec(?:ture)?|ch(?:apter)?)[\s_.-]*(\d+))/i,
  );
  return match ? number(match[1] || match[2]) : undefined;
};

export function quizOptionsFromText(
  all: Item[],
  state: State,
  input: string,
  current?: Item,
  selection?: QuizOptions,
): QuizOptions {
  const text = input
    .slice(0, 1000)
    .normalize("NFKC")
    .replace(/\s/g, "")
    .replace(/[章讲]([至到~—-])第?/g, "$1");
  const amount = text.match(
    /([两一二三四五六七八九十\d]+)[道个]?(?:模拟|练习|测验)?题/,
  );
  const last = selection || state.agent?.quiz?.options;
  const count = amount ? number(amount[1]) : 5;
  const docs = [...new Set(all.map((x) => x.d))].filter((d) =>
    quizMaterial(d, state),
  );
  const requests = new Set<number>();
  for (const match of text.matchAll(
    /第?([两一二三四五六七八九十\d]+(?:[、,和与到至~—-]第?[两一二三四五六七八九十\d]+)*)[章讲]/g,
  )) {
    let previous = 0;
    for (const part of match[1].matchAll(
      /([、,和与到至~—-]?)第?([两一二三四五六七八九十\d]+)/g,
    )) {
      const n = number(part[2]);
      if (!Number.isSafeInteger(n) || n < 1) return { count, ranges: [] };
      if (/[到至~—-]/.test(part[1])) {
        if (n < previous || n - previous > 100) return { count, ranges: [] };
        for (let i = previous; i < n; i++) requests.add(i);
      }
      requests.add(n);
      previous = n;
    }
  }
  if (requests.size) {
    const ranges: QuizRange[] = [];
    for (const n of requests) {
      const files = docs
        .filter((d) => chapterNumber(d.name) === n)
        .map(wholeDoc);
      const matches = files.length
        ? files
        : docs
            .flatMap((d) => quizChapters(d, state))
            .filter((r) => chapterNumber(r.label) === n);
      if (matches.length !== 1) return { count, ranges: [] };
      ranges.push(...matches);
    }
    return { count, ranges, mode: "materials" };
  }
  if (/本章|这章|这一章|本课件|这份课件/.test(text)) {
    if (!current || !docs.includes(current.d)) return { count, ranges: [] };
    const range =
      /章/.test(text) &&
      quizChapters(current.d, state).find(
        (r) => r.from <= current.i && r.to >= current.i,
      );
    return { count, ranges: [range || wholeDoc(current.d)], mode: "materials" };
  }
  if (
    /这几章|这些章|选定|勾选|选中|这些课件|换一组|再来一组|同样的?范围/.test(
      text,
    )
  ) {
    if (!last?.ranges && /章|选定|勾选|选中|这些课件/.test(text))
      return { count, ranges: [] };
    return { ...last, count: amount ? count : last?.count || count };
  }
  const named = docs.filter((d) => {
    const name = d.name.replace(/\s/g, "").toLowerCase();
    const subject = name
      .replace(
        /^.*?(?:lec(?:ture)?[._-]*\d+|第[一二三四五六七八九十\d]+[章讲])[-_.]*/,
        "",
      )
      .replace(/_new$/, "");
    return (
      name.length >= 2 &&
      (text.toLowerCase().includes(name) ||
        (subject.length >= 3 && text.toLowerCase().includes(subject)))
    );
  });
  if (named.length)
    return { count, mode: "materials", ranges: named.map(wholeDoc) };
  if (selection && !/考情|课堂重点|考考我|测试我/.test(text))
    return { ...selection, count: amount ? count : selection.count || count };
  const topic = text
    .match(/(?:考考我|测试我|模拟测验|出题)(?:关于|针对)?(.+)$/)?.[1]
    ?.replace(/[。！?？.]$/, "");
  return {
    count,
    mode: /课件|教材/.test(text)
      ? "materials"
      : /只.*(?:考情|重点)/.test(text)
        ? "signals"
        : "mixed",
    topic:
      topic && topic.length <= 30 && !/模拟题|练习题|测验/.test(topic)
        ? topic
        : "",
  };
}
