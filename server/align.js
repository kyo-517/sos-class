// A link is a topical suggestion. OCR/ASR wording is kept verbatim in the captions.
const clean = (t) => t.toLowerCase().normalize("NFKC").replace(/\s+/g, "");
const generic =
  /^(?:我们|大家|老师|你们|同学|这个|那个|所以|就是说|这个时候|可以|还有|因为|一个|但是|那么|的话)/;
function phrases(value) {
  return [
    ...new Set(
      clean(value)
        .split(/[^a-z0-9\u4e00-\u9fff]+/)
        .flatMap((t) => {
          const out = [];
          for (let i = 0; i + 4 <= t.length; i++) {
            const term = t.slice(i, i + 4);
            if (!generic.test(term) && !/^\d+$/.test(term)) out.push(term);
          }
          return out;
        }),
    ),
  ];
}
export function align(parts, docs, slides = []) {
  const pages = docs
    .filter(
      (d) =>
        ["pdf", "pptx"].includes(d.ext) &&
        !/guidance|实验指导|答案解析/i.test(d.name),
    )
    .flatMap((d) =>
      d.pages.map((p, i) => ({
        key: d.id + ":" + i,
        body: clean(p.text),
        title: p.title,
        head: clean(p.title),
        name: d.name,
        i,
      })),
    );
  const index = new Map();
  for (const p of pages)
    for (const t of phrases(p.body)) {
      if (!index.has(t)) index.set(t, []);
      index.get(t).push(p);
    }
  for (const c of parts) {
    const frame = slides.find((s) => s.image && s.image === c.image);
    const raw = c.transcript || "";
    const combined = clean((frame?.text || "") + " " + raw.slice(0, 1300));
    const scores = new Map();
    const add = (p, n) => scores.set(p, (scores.get(p) || 0) + n);
    for (const t of phrases(combined)) {
      const hits = index.get(t);
      if (!hits || hits.length > Math.max(10, pages.length * 0.14)) continue;
      for (const p of hits)
        add(
          p,
          (p.head.includes(t) ? 1.6 : 1) *
            (frame?.text && clean(frame.text).includes(t) ? 1.7 : 1),
        );
    }
    // Match numbered definitions and statements before statistical overlap.
    const anchors =
      combined.match(/(?:定理|例题?|定义|引理|推论)\d+\.\d+\.\d+/g) || [];
    const aliases = [];
    if (
      /严格单调|无穷大量/.test(combined) &&
      /差的比|差之比|tro定理|斯托|stolz|定理2\.3\.3/.test(combined)
    )
      aliases.push("stolz");
    if (
      /监督学习/.test(combined) &&
      /标签/.test(combined) &&
      !/无监督/.test(combined)
    )
      aliases.push("监督学习");
    if (/标签|参数/.test(combined) && /假[值设]空间/.test(combined))
      aliases.push("假设空间");
    for (const p of pages) {
      if (anchors.some((t) => p.body.includes(t))) add(p, 16);
      for (const word of aliases) {
        if (p.head.includes(word) && !p.head.includes("无监督")) add(p, 5);
        else if (p.body.includes(word)) add(p, 1.5);
      }
    }
    const ranked = [...scores].sort((a, b) => b[1] - a[1]);
    const [best, score] = ranked[0] || [];
    const exact = best && anchors.some((t) => best.body.includes(t));
    const strong =
      best &&
      score >= 4 &&
      (score >= (ranked[1]?.[1] || 0) * 1.1 ||
        score >= 9 ||
        exact ||
        aliases.some((w) => best.head.includes(w)));
    const original = c.ref;
    c.ref = strong ? best.key : undefined;
    c.pageLabel = strong
      ? best.name +
        " · 第 " +
        (best.i + 1) +
        " 页（" +
        (exact ? "编号吻合" : "内容相关") +
        "）"
      : "";
    if (strong) {
      c.title = exact
        ? anchors.find((t) => best.body.includes(t)) +
          " · " +
          (aliases[0] === "stolz" ? "Stolz 定理" : best.title)
        : best.title;
    } else if (original || !c.title) {
      c.title =
        aliases[0] ||
        raw
          .split(/[。！？]/)
          .map((x) => x.replace(generic, ""))
          .find((x) => x.length >= 8)
          ?.slice(0, 32) ||
        "课堂讲解 " + c.start.slice(0, 8);
    }
  }
  return parts;
}
