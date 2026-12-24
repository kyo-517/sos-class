import type { Branch } from "../context.ts";
import type { Doc, Item, State } from "../core.ts";
import { headings, isScope, omitted, role } from "../exam.ts";
import { normalize } from "../retrieve.ts";
import type {
  CourseFramework,
  FrameworkModule,
  LearningProfile,
} from "./types.ts";

const boilerplate =
  /^(?:第\s*\d+\s*页|slide\s*\d+|page\s*\d+|封面|目录|谢谢|thank)/i;
const markOf = (item: Item, state: State) => state.marks[item.key] || item.m;
const isWrong = (item: Item, state: State) => {
  const mark = markOf(item, state);
  return !!mark.wrong && !mark.level;
};

export function frameworkRevision(docs: Doc[], state?: State) {
  const raw =
    docs
      .map((d) =>
        [
          d.id,
          d.created,
          d.pages.length,
          d.pages.filter((p) => p.ocrDone).length,
        ].join(":"),
      )
      .sort()
      .join("|") +
    "|" +
    JSON.stringify([
      state?.exam?.roles,
      state?.exam?.outlines,
      state?.exam?.targets?.map((x) => [
        x.key,
        x.title,
        x.detail,
        x.practice,
        x.weight,
      ]),
      state?.exam?.omit,
    ]);
  let hash = 2166136261;
  for (let i = 0; i < raw.length; i++) {
    hash ^= raw.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36) + ":" + docs.length;
}

const roleRank = (value: string) =>
  (
    ({
      考纲: 0,
      复习要求: 1,
      教材: 2,
      课件: 3,
      补充资料: 4,
      往年题: 5,
      课堂回放: 6,
    }) as Record<string, number>
  )[value] ?? 9;

function summaryOf(item: Item) {
  const lines = item.text
    .split(/\n|[。！？]/)
    .map((line) => line.trim())
    .filter(
      (line) =>
        line.length >= 8 &&
        !boilerplate.test(line) &&
        normalize(line) !== normalize(item.title),
    );
  const body = lines[0] || item.context || item.d.name;
  return body.replace(/\s+/g, " ").slice(0, 92);
}

function docHeadings(d: Doc, state: State) {
  const rows = headings(d, state);
  return rows
    .filter((h) => h.depth <= 1 && d.pages[h.i])
    .map((h) => ({
      ...h,
      title: (
        state.marks[d.id + ":" + h.i]?.title ||
        d.pages[h.i].title ||
        h.title
      )
        .replace(/\s+/g, " ")
        .trim(),
    }))
    .filter(
      (h) =>
        h.title.length >= 2 &&
        h.title.length <= 72 &&
        !boilerplate.test(h.title),
    );
}

export function buildCourseFramework(
  all: Item[],
  state: State,
  now = Date.now(),
): CourseFramework {
  const docs = [...new Set(all.map((x) => x.d))];
  const revision = frameworkRevision(docs, state);
  const candidates: {
    item: Item;
    rank: number;
    title: string;
    summary: string;
  }[] = [];
  const targets = state.exam?.targets || [];

  // Existing reviewed targets are the highest-confidence learning path.
  for (const [i, target] of targets.entries()) {
    const item = all.find((x) => x.key === (target.key || target.practice));
    if (!item) continue;
    candidates.push({
      item,
      rank: -20 + i,
      title: target.title,
      summary: [target.weight, target.detail]
        .filter(Boolean)
        .join(" · ")
        .slice(0, 92),
    });
  }

  const usable = docs
    .map((d) => ({ d, items: all.filter((x) => x.d === d) }))
    .filter(({ d, items }) => items.length && role(d, state) !== "仅阅读")
    .sort(
      (a, b) =>
        roleRank(role(a.d, state)) - roleRank(role(b.d, state)) ||
        a.d.name.localeCompare(b.d.name, "zh-CN", { numeric: true }),
    );
  // Syllabus pages normally describe rules rather than topics. Use them as a
  // spine only when no targets or structured content sources are available.
  const structured = usable.filter(
    ({ d }) =>
      !isScope(role(d, state)) &&
      role(d, state) !== "往年题" &&
      d.ext !== "vtt" &&
      d.ext !== "srt",
  );
  const spine = targets.length ? [] : structured.length ? structured : usable;
  for (const { d, items } of spine) {
    const byKey = new Map(items.map((x) => [x.key, x]));
    const limit = role(d, state) === "教材" ? 16 : 12;
    for (const h of docHeadings(d, state).slice(0, limit)) {
      const item = byKey.get(d.id + ":" + h.i);
      if (!item || omitted(state, d, h.i)) continue;
      candidates.push({
        item,
        rank: roleRank(role(d, state)) * 100 + h.i,
        title:
          h.title
            .replace(
              /^第\s*[一二三四五六七八九十百\d]+\s*[章节讲篇部]\s*[：:、.\-\s]*/,
              "",
            )
            .trim() || h.title,
        summary: summaryOf(item),
      });
    }
  }

  // A single long document without detected headings still gets useful entry
  // points. Prefer the first pages from each unrepresented source.
  if (!candidates.length) {
    for (const { items } of usable) {
      for (const item of items.slice(0, 12))
        candidates.push({
          item,
          rank: roleRank(role(item.d, state)) * 100 + item.i,
          title: item.title,
          summary: summaryOf(item),
        });
    }
  }

  const seen = new Set<string>();
  const modules: FrameworkModule[] = [];
  for (const row of candidates.sort((a, b) => a.rank - b.rank)) {
    const id = normalize(row.title).replace(/[\s：:、，,。·\-—_()（）]/g, "");
    if (id.length < 2 || seen.has(id)) continue;
    seen.add(id);
    const same = all
      .filter(
        (x) =>
          x.key !== row.item.key &&
          normalize(x.title) === normalize(row.item.title),
      )
      .slice(0, 2)
      .map((x) => x.key);
    modules.push({
      id: "m" + modules.length,
      title: row.title.slice(0, 64),
      summary: row.summary,
      key: row.item.key,
      refs: [row.item.key, ...same],
      role: role(row.item.d, state),
      order: modules.length,
    });
    if (modules.length >= 20) break;
  }

  const represented = new Set(modules.map((m) => m.key?.split(":")[0]));
  const uncovered = docs
    .filter(
      (d) =>
        role(d, state) !== "仅阅读" &&
        !represented.has(d.id) &&
        (role(d, state) === "往年题" ||
          role(d, state) === "课堂回放" ||
          role(d, state) === "补充资料"),
    )
    .map((d) => d.name);
  const course = docs
    .map((d) => d.course)
    .filter((name) => name && name !== "课堂回放")
    .sort(
      (a, b) =>
        docs.filter((d) => d.course === b).length -
        docs.filter((d) => d.course === a).length,
    )[0];
  return {
    version: 1,
    title: course || "本课程学习框架",
    revision,
    createdAt: now,
    modules,
    uncovered,
  };
}

export function frameworkOutline(
  framework: CourseFramework,
  all: Item[],
  state: State,
): Branch[] {
  const by = new Map(all.map((x) => [x.key, x]));
  return [
    {
      title: framework.title + " · 学习路径",
      key: "",
      depth: 0,
      excluded: false,
      detail: `${framework.modules.length} 个学习单元，按资料顺序组织；错题和到期内容优先复习。`,
    },
    ...framework.modules.map((module, i) => {
      const item = module.key ? by.get(module.key) : undefined;
      const stateLabel = item
        ? isWrong(item, state)
          ? "错题"
          : (item.m.due || 0) <= Date.now() && item.m.due
            ? "到期"
            : item.seen
              ? "已读"
              : "待学"
        : "待补充";
      return {
        title: `${i + 1}. ${module.title} · ${stateLabel}`,
        key: module.key || "",
        depth: 1,
        excluded: false,
        detail: module.summary,
      };
    }),
  ];
}

export function describeFramework(
  framework: CourseFramework,
  all: Item[],
  state: State,
  profile: LearningProfile,
) {
  const by = new Map(all.map((x) => [x.key, x]));
  const refs = framework.modules
    .flatMap((m) => m.refs)
    .filter((key) => by.has(key));
  const n = new Map(refs.map((key, i) => [key, i + 1]));
  const lines = framework.modules.map((module, i) => {
    const item = module.key ? by.get(module.key) : undefined;
    const badge = item
      ? isWrong(item, state)
        ? "错题优先"
        : item.seen
          ? "已读"
          : "待学"
      : "待补充";
    return `${i + 1}. **${module.title}** · ${badge}${module.key && n.has(module.key) ? ` [${n.get(module.key)}]` : ""}\n${module.summary}`;
  });
  const intro =
    `已按当前资料生成 **${framework.modules.length} 个学习单元**。` +
    (profile.progress.total
      ? `当前已读 ${profile.progress.percent}%，错题 ${profile.activeWrong} 项。`
      : "") +
    (profile.weak.length
      ? "建议先处理带“错题优先”的单元。"
      : "建议按顺序先建立主线，再用错题补漏。");
  const uncovered = framework.uncovered.length
    ? `\n\n另有 ${framework.uncovered.length} 份补充/真题/回放资料暂未强行并入主线：${framework.uncovered.slice(0, 3).join("、")}${framework.uncovered.length > 3 ? " 等" : ""}。`
    : "";
  return { text: [intro, ...lines].join("\n\n") + uncovered, refs };
}
