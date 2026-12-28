import type { Item } from "./core.ts";

// Keep offsets in the original text for citations. Cache each page separately
// so taking a note doesn't force a full rebuild of the course.
export const normalize = (s: string) =>
  s
    .normalize("NFKC")
    .toLowerCase()
    .replace(
      /第\s*([一二三四五六七八九十])\s*([章节讲])/g,
      (_, n, u) => "第" + " 一二三四五六七八九十".indexOf(n) + u,
    )
    .replace(/([a-z])[_-](?=[a-z])/g, "$1")
    .replace(/\s+/g, " ");
export const words = (s: string) => [
  ...new Set(
    (s.match(/[a-z]+[0-9]*|\d+|[\u3400-\u9fff]+/g) || []).flatMap((w) =>
      w.length < 2 || !/[\u3400-\u9fff]/.test(w)
        ? [w]
        : Array.from({ length: w.length - 1 }, (_, i) => w.slice(i, i + 2)),
    ),
  ),
];
export function queryText(q: string) {
  return normalize(q.slice(0, 320))
    .replace(
      /请问|帮我|这[页里]|老师|如何|怎么|讲解|解释|为什么|是什么意思|是什么|有什么|区别|举例|详细|一下|具体|课堂|回放|原声|字幕|说的|相关|关于|[，。？！,.!?「」]/g,
      " ",
    )
    .trim();
}
const cache = new WeakMap<Item, { head: string; body: string; name: string }>();
function fields(x: Item) {
  let v = cache.get(x);
  if (!v) {
    v = {
      head: normalize(
        x.title +
          " " +
          (x.context || "") +
          " " +
          (x.m.question || "") +
          " " +
          (x.m.note || ""),
      ),
      body: normalize(
        x.text + " " + (x.answer || "") + " " + (x.question || ""),
      ),
      name: normalize(x.d.name),
    };
    cache.set(x, v);
  }
  return v;
}
export function rank(all: Item[], query: string) {
  if (!query.trim()) return all;
  const phrase = queryText(query) || normalize(query.trim()),
    keys = words(phrase).slice(0, 24);
  if (!keys.length) return all.filter((x) => fields(x).body.includes(phrase));
  const rows = all.map((x) => ({ x, ...fields(x), score: 0, hits: 0 }));
  for (const k of keys) {
    const matches = rows.filter(
      (r) => r.head.includes(k) || r.body.includes(k) || r.name.includes(k),
    );
    const idf = Math.log(
      1 + (rows.length - matches.length + 0.5) / (matches.length + 0.5),
    );
    for (const r of matches) {
      const count = r.body.split(k, 7).length - 1;
      const tf = count / (count + 1.2 * (0.35 + (0.65 * r.body.length) / 540));
      r.score +=
        idf *
        ((r.head.includes(k) ? 2.6 : 0) +
          (r.name.includes(k) ? 0.55 : 0) +
          2.2 * tf);
      r.hits++;
    }
  }
  return rows
    .filter((r) => r.hits)
    .map((r) => {
      r.score *= 0.35 + (0.65 * r.hits) / keys.length;
      if (r.head.includes(phrase)) r.score += 25;
      const chapter = phrase.match(/第\d+章/)?.[0];
      const concept = chapter
        ? phrase.replace(chapter, "").replace(/^的/, "").trim()
        : "";
      if (
        chapter &&
        concept.length >= 2 &&
        r.head.includes(chapter) &&
        r.head.includes(concept)
      )
        r.score += 28;
      if (r.body.includes(phrase)) r.score += 14;
      if (r.name.includes(phrase)) r.score += 5;
      return r;
    })
    .sort((a, b) => b.score - a.score)
    .map((r) => r.x);
}
export function excerpt(raw: string, q: string, size: number) {
  if (raw.length <= size) return raw;
  const terms = words(queryText(q)),
    text = normalize(raw);
  const phrase = queryText(q);
  let at = phrase ? text.indexOf(phrase) : -1;
  if (at < 0) {
    let best = 0;
    for (let n = 0; n < text.length; n += 120) {
      const span = text.slice(n, n + 240);
      const score = terms.reduce((s, t) => s + Number(span.includes(t)), 0);
      if (score > best) {
        best = score;
        at = n;
      }
    }
  }
  // Use the original text position when OCR whitespace was collapsed.
  const pos = phrase ? raw.toLowerCase().indexOf(phrase) : -1;
  const from = Math.max(
    0,
    Math.min(raw.length - size, (pos >= 0 ? pos : at) - Math.floor(size / 3)),
  );
  return (
    (from ? "…" : "") +
    raw.slice(from, from + size) +
    (from + size < raw.length ? "…" : "")
  );
}
export function connects(page: Item, other: Item) {
  if (page.key === other.key) return false;
  if (page.sourceKey === other.key || other.sourceKey === page.key) return true;
  const recording = other.d.track ? other : page.d.track ? page : undefined;
  if (!recording) return false;
  const slide = recording === other ? page : other;
  return !!slide.moments?.some(
    (m) =>
      m.track === recording.d.track &&
      m.time >= ms(recording.stamp) &&
      m.time < ms(recording.endStamp),
  );
}
const ms = (v?: string) =>
  (v || "0").split(":").reduce((a, b) => a * 60 + Number(b), 0) * 1000;

// A lexical hit in imported captions is a suggestion, never a claimed slide timestamp.
export function captionMatch(all: Item[], x: Item) {
  if (x.stamp || x.moments?.length) return;
  const title = normalize(x.title)
    .replace(/^第\d+[章讲节]|^§[\d.]+/, "")
    .trim();
  const keys = words(title).filter((w) => w.length > 1);
  if (!keys.length) return;
  const pool = all.filter(
    (t) => !!t.stamp && (!t.d.track || t.d.recording) && !t.track && t.d !== x.d,
  );
  const best = rank(pool, title)[0];
  if (!best) return;
  const body = fields(best).body;
  if (title.length >= 4 && body.includes(title)) return best;
  const hits = keys.filter((k) => body.includes(k));
  if (hits.length >= 3 && hits.length >= keys.length * 0.6) return best;
}
