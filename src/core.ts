export type Page = {
  title: string;
  text: string;
  answer: string;
  question: string;
  formula: string[];
  stamp?: string;
  endStamp?: string;
  sourceKey?: string;
  image?: string;
};
export type Doc = {
  id: string;
  course: string;
  name: string;
  ext: string;
  pages: Page[];
  created?: number;
  base?: string;
};
export type Space = { id: string; name: string; root: string };
export type Stroke = { color: string; width: number; points: number[][] };
export type Mark = {
  title?: string;
  note?: string;
  wrong?: number;
  level?: number;
  due?: number;
  strokes?: Stroke[];
  ocr?: string;
  question?: string;
  answer?: string;
};
export type Message = { user?: boolean; text: string; refs?: string[] };
export type State = {
  progress: Record<string, { p: number; at: number; seen: number[] }>;
  marks: Record<string, Mark>;
  events: { type: string; at: number; fresh?: boolean }[];
  chat: Message[];
  links: string[][];
};
export const empty: State = {
  progress: {},
  marks: {},
  events: [],
  chat: [],
  links: [],
};
export type Item = Page & {
  key: string;
  d: Doc;
  i: number;
  m: Mark;
  seen: boolean;
};
export function items(docs: Doc[], state: State): Item[] {
  return docs.flatMap((d) =>
    d.pages.map((p, i) => {
      const key = d.id + ":" + i,
        m = state.marks[key] || {};
      return {
        ...p,
        key,
        d,
        i,
        m,
        seen: !!state.progress[d.id]?.seen.includes(i),
        text: m.ocr || p.text,
        title: m.title || m.ocr?.split("\n")[0].slice(0, 50) || p.title,
        answer: m.answer || m.ocr || p.answer,
        question: m.question || p.question,
      };
    }),
  );
}
export const searchable = (x: Item) =>
  [x.title, x.d.course, x.d.name, x.text, x.question, x.answer, x.m.note]
    .join("\n")
    .toLowerCase();
const tokens = (s: string) => [
  ...new Set(
    s
      .toLowerCase()
      .match(/[a-z0-9]+|[\u3400-\u9fff](?=[\u3400-\u9fff])|[^\s]/g)
      ?.flatMap((c, i, a) =>
        /[\u3400-\u9fff]/.test(c) && a[i + 1] ? [c + a[i + 1]] : [c],
      ) || [],
  ),
];
export function rank(all: Item[], q: string) {
  q = q.trim().toLowerCase();
  const words = tokens(q);
  return all
    .map((x) => {
      const str = searchable(x);
      const score =
        (str.includes(q) ? 40 : 0) +
        (x.title.toLowerCase().includes(q) ? 30 : 0) +
        words.reduce(
          (n, w) =>
            n +
            (str.includes(w) ? 1 : 0) +
            (x.title.toLowerCase().includes(w) ? 2 : 0),
          0,
        );
      return { x, score };
    })
    .filter((v) => v.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((v) => v.x);
}
export function linked(all: Item[], x: Item, links: string[][]) {
  return all
    .filter(
      (y) =>
        x !== y &&
        x.key !== y.key &&
        (x.sourceKey === y.key ||
          y.sourceKey === x.key ||
          links.some((l) => l.includes(x.key) && l.includes(y.key)) ||
          (x.d.id === y.d.id && Math.abs(x.i - y.i) === 1) ||
          (x.title.length >= 2 && y.text.includes(x.title)) ||
          (y.title.length >= 2 && x.text.includes(y.title))),
    )
    .sort((a, b) => {
      const priority = (t: Item) =>
        x.sourceKey === t.key ||
        t.sourceKey === x.key ||
        links.some((l) => l.includes(x.key) && l.includes(t.key))
          ? 0
          : t.d === x.d
            ? Math.abs(t.i - x.i)
            : 2;
      return priority(a) - priority(b);
    });
}
export const percent = (s: State, d: Doc) =>
  Math.min(
    100,
    Math.round((100 * (s.progress[d.id]?.seen.length || 0)) / d.pages.length),
  );
export const due = (x: Item) => (x.m.due || 0) <= Date.now() && !!x.answer;
export const wrong = (x: Item) => !!x.m.wrong && !x.m.level;
export function review(m: Mark, good: boolean, now = Date.now()) {
  const level = good ? (m.level || 0) + 1 : 0;
  return {
    ...m,
    level,
    wrong: (m.wrong || 0) + Number(!good),
    due:
      now +
      (good ? [1, 3, 7, 14, 30][Math.min(4, level - 1)] * 86400000 : 600000),
  };
}
export async function api(route: string, data?: unknown) {
  const r = await fetch(
    "/api/" + route,
    data === undefined
      ? {}
      : {
          method: "POST",
          headers: {
            "X-Study": "1",
            "Content-Type":
              data instanceof Blob
                ? "application/octet-stream"
                : "application/json",
          },
          body: data instanceof Blob ? data : JSON.stringify(data),
        },
  );
  const v = await r.json();
  if (!r.ok) throw Error(v.error || "服务异常");
  return v;
}
export const day = (t: number) => new Date(t).toDateString();

export function plan(all: Item[], state: State, now: number) {
  const remaining =
    12 - state.events.filter((e) => e.fresh && day(e.at) === day(now)).length;
  const eligible = all.filter(due);
  const repeat = eligible.filter((x) => x.m.due || x.m.wrong);
  const fresh = eligible.filter(
    (x) =>
      !x.m.due &&
      !x.m.wrong &&
      (x.seen ||
        x.m.note ||
        x.m.answer ||
        x.d.ext === "md" ||
        (!x.stamp && x.text.length > 24 && !(x.d.ext === "pdf" && x.i === 0))),
  );
  fresh.sort(
    (a, b) =>
      Number(!!b.m.title) - Number(!!a.m.title) ||
      Number(b.seen) - Number(a.seen) ||
      Number(!!b.m.note) - Number(!!a.m.note),
  );
  return [...repeat, ...fresh.slice(0, Math.max(0, remaining))];
}
