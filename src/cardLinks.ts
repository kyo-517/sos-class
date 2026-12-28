import { factAliases, topicLabel } from "./agent/facts.ts";
import { quizPages } from "./agent/quizScope.ts";
import type { KnowledgeNode } from "./agent/types.ts";
import type { Item, State } from "./core.ts";
import { isScope, omitted, role } from "./exam.ts";
import { practiceSources } from "./practice.ts";
import { normalize, words } from "./retrieve.ts";

type ConceptLink = { title: string; node?: KnowledgeNode; page?: Item };
export type CardLinks = {
  sources: Item[];
  related: Item[];
  concepts: ConceptLink[];
};

function methodHeading(page: Item, names: Set<string>) {
  if (!names.size) return;
  const title = page.text.split(/\r?\n/, 1)[0].slice(0, 100);
  if (
    title.match(/\b[A-Z][A-Z0-9]{2,}\b/g)?.some((w) => names.has(w)) &&
    page.text.replace(/[^\p{L}]/gu, "").length >= 90
  )
    return title;
}

// A follow-up can switch to the alternative named in the preceding reply.
// Resolve its acronym against a real heading within this lecture only.
export function followupPage(
  pool: Item[],
  card: Item,
  question: string,
  lastAnswer: string,
) {
  const names = new Set(question.match(/\b[A-Z][A-Z0-9]{2,}\b/g) || []);
  for (const match of lastAnswer.matchAll(
    /([\u3400-\u9fff]{2,16})\s*[（(]\s*([A-Z][A-Z0-9]{2,})\s*[）)]/g,
  )) {
    if (question.includes(match[1].slice(-3))) names.add(match[2]);
  }
  if (!names.size) return;
  return pool.find((x) => x.d.id === card.d.id && methodHeading(x, names));
}

// Match the same bilingual terms that generated a card. Keep word boundaries
// so "unsupervised" and "无监督学习" cannot trigger the supervised concept.
const english = new RegExp(
  "\\b(?:" + Object.keys(factAliases).join("|") + ")\\b",
  "g",
);
function terms(text: string) {
  return normalize(text)
    .replace(english, (word) => factAliases[word])
    .trim();
}
function mentions(text: string, name: string) {
  if (name.length < 2) return false;
  if (name === "监督学习") return /(?<![无半弱自])监督学习/.test(text);
  if (/^[a-z\d ]+$/.test(name))
    return new RegExp("\\b" + name + "\\b").test(text);
  return text.includes(name);
}
function heading(raw: string) {
  return raw
    .replace(/^(?:第[一二三四五六七八九十\d]+[章节讲]|\d+\.)\s*/, "")
    .replace(/([\u3400-\u9fff])\s+[A-Za-z].*$/, "$1")
    .trim();
}
function meaningful(name: string) {
  return (
    name.length >= 2 &&
    name.length <= 36 &&
    !topicLabel(name) &&
    !/^(?:lec\s*\d+.*|第?[\dk]+\s*[页轮]|预备知识|(?:基本|核心)?(?:概念|机制)|基础知识|课程简介|目录|小结|总结|复习|例题|练习|问题|定义|方法|公式|应用|举例|特点|步骤|主要内容|其他|补充|分析|比较|答案|分组|[\d.]+)$|[？?。，]/i.test(
      name,
    )
  );
}
// "课件" and "课堂回放" are import folders. A named course may use those
// folders too, but two different named courses must never be joined by title.
function courseScope(all: Item[], sources: Set<Item>) {
  const courses = new Set([...sources].map((x) => x.d.course));
  const folders = ["课件", "课堂回放", "教材"];
  const named = new Set(
    all.map((x) => x.d.course).filter((c) => !folders.includes(c)),
  );
  if (courses.size && named.size <= 1)
    for (const c of [...folders, ...named]) courses.add(c);
  return courses;
}

export function cardLinks(
  all: Item[],
  state: State,
  card: Item,
  doc = "",
  nodeId = card.card?.nodeId,
): CardLinks {
  // Filter before ranking so another lecture cannot crowd out the worked
  // example, even when it shares a word with the question.
  const set = state.agent?.flashSets?.find((s) => s.id === card.card?.setId);
  const pool = set ? quizPages(all, state, set.ranges) : all;
  const byKey = new Map(pool.map((x) => [x.key, x]));
  // Duplicate facts can belong to more than one deck. Respect the selected
  // document without changing the scheduling key or mutating the stored refs.
  const refs = [...(card.card?.refs || [card.key])];
  if (doc)
    refs.sort(
      (a, b) =>
        Number(byKey.get(b)?.d.id === doc) - Number(byKey.get(a)?.d.id === doc),
    );
  const sources = practiceSources(byKey, refs);
  const courses = set ? undefined : courseScope(pool, sources);
  const allowed = (x: Item) =>
    (!courses || courses.has(x.d.course)) &&
    role(x.d, state) !== "仅阅读" &&
    !omitted(state, x.d, x.i);
  const question = terms(card.question);
  const answer = terms(card.answer.slice(0, 360));
  const quote = terms(card.card?.quote || "");
  const title = heading(card.title);
  const topic = terms(card.card?.topic || "");
  const lecture = set ? terms(card.d.name) : "";
  const scoreName = (name: string) =>
    name === topic
      ? 16
      : name === answer
        ? 12
        : mentions(lecture, name)
          ? 0
          : mentions(question, name)
            ? 10
            : mentions(answer, name)
              ? 7
              : mentions(quote, name)
                ? 5
                : 0;
  const concepts: (ConceptLink & { score: number })[] = [];
  const candidates = new Map<string, string>();
  const cardText = [
    card.question,
    card.answer.slice(0, 360),
    card.card?.quote,
  ].join(" ");
  const sourceHeading = terms(
    card.text.split(/\r?\n/, 2).join(" ").slice(0, 120),
  );
  function namedScore(label: string) {
    const main = heading(label);
    const acronyms = (label.match(/\b[A-Z]{2,}\b/g) || []).filter((t) =>
      cardText.includes(t),
    );
    return Math.max(
      meaningful(main) ? scoreName(terms(main)) : 0,
      ...acronyms.map((t) => scoreName(terms(t))),
    );
  }
  function add(name: string) {
    const key = terms(name);
    if (meaningful(name) && scoreName(key)) candidates.set(key, name);
  }
  if (card.card?.topic && !topicLabel(card.card.topic) && sources.size) {
    add(card.card.topic);
    concepts.push({ title: card.card.topic, page: [...sources][0], score: 15 });
  }
  for (const name of Object.values(factAliases)) add(name);
  for (const match of card.question.matchAll(/[「《]([^」》]{2,24})[」》]/g))
    add(heading(match[1].split(/[（(]/)[0]));
  if (
    /^[\p{L}\d+ -]{2,18}$/u.test(card.answer) &&
    !/^(?:[a-zA-Z]|这|它|该点)\s*是/.test(card.answer)
  )
    add(card.answer);

  const nodes = (state.agent?.knowledge?.nodes || []).filter(
    (n) => !set || n.refs.every((key) => byKey.has(key)),
  );
  for (const node of nodes) {
    const explicit = node.id === nodeId;
    const pages = node.refs
      .map((k) => byKey.get(k))
      .filter((x): x is Item => !!x && allowed(x));
    if (!explicit && !pages.length) continue;
    const direct = pages.some(
      (x) => sources.has(x) || (x.sourceKey && refs.includes(x.sourceKey)),
    );
    const label = heading(node.title);
    const named = namedScore(node.title);
    const formula =
      node.formula && (card.question + card.answer).includes(node.formula);
    const sameTitle = meaningful(title) && terms(label) === terms(title);
    const sourceTopic =
      !meaningful(title) &&
      label.length >= 4 &&
      meaningful(label) &&
      mentions(sourceHeading, terms(label));
    const score = explicit
      ? 30
      : formula
        ? 18
        : node.kind === "formula"
          ? 0
          : named
            ? named + (direct ? 3 : 0)
            : sameTitle
              ? 4
              : direct && meaningful(label)
                ? 3
                : sourceTopic
                  ? 2
                  : 0;
    if (score)
      concepts.push({
        node,
        title: node.kind === "formula" ? node.title : label,
        score,
      });
    if (named) add(label);
  }

  // A broad overview page can cover many different questions. Prefer pages
  // naming this question's concepts, including in the absence of a graph.
  const pages = pool.filter(
    (x) =>
      allowed(x) &&
      !sources.has(x) &&
      !x.stamp &&
      x.d.ext !== "quiz" &&
      !isScope(role(x.d, state)),
  );
  // Slides often put the worked solution on the next page. Require a shared
  // heading or terms from the original slide, not just consecutive numbers.
  const sourceTitle = set ? byKey.get(refs[0])?.title || "" : "";
  const nearbyTerms = words(terms(sourceTitle + " " + quote)).filter(
    (w) =>
      /[\u3400-\u9fff]/.test(w) ||
      (w.length >= 5 &&
        !/^(?:which|these|those|their|using|given|since|between|where|there|other|example|based|first|number)$/.test(
          w,
        )),
  );
  const focusTerms = words(topic).filter(
    (w) =>
      (!set || !mentions(lecture, w)) &&
      (/[\u3400-\u9fff]/.test(w) || w.length > 3),
  );
  // A slide's shortened title can omit the method named in parentheses
  // on a card. Use the original heading, not arbitrary body occurrences.
  const acronyms = new Set(
    set
      ? [
          ...Array.from(
            card.question.matchAll(/[（(]\s*([A-Z][A-Z0-9]{2,})\s*[)）]/g),
            (m) => m[1],
          ),
          ...(card.card?.topic?.match(/\b[A-Z][A-Z0-9]{2,}\b/g) || []),
        ]
      : [],
  );
  const ranked = pages
    .flatMap((page) => {
      const label = heading(page.title);
      const named = namedScore(page.title);
      const body = terms(page.text.slice(0, 2600));
      const head = terms(label);
      const method = methodHeading(page, acronyms);
      // A slide with just a caption can match an acronym perfectly while
      // contributing nothing to a follow-up explanation.
      if (
        set &&
        body.replace(terms(page.title), "").replace(/[^\p{L}]/gu, "").length < 8
      )
        return [];
      const overlap = set
        ? nearbyTerms.filter((w) => mentions(body, w)).length
        : 0;
      const focus = focusTerms.filter(
        (w) => mentions(head, w) || mentions(body, w),
      ).length;
      const hits = [...candidates.keys()].filter(
        (t) => mentions(body, t) || mentions(head, t),
      );
      const inTitle = hits.filter((t) => mentions(head, t));
      const exact = meaningful(title) && terms(title) === head;
      const continuation =
        set &&
        page.d === card.d &&
        Math.abs(page.i - card.i) === 1 &&
        ((meaningful(label) && label === heading(sourceTitle)) ||
          (overlap >= 2 && (focus > 0 || overlap >= 3)));
      const linked = concepts.some(
        (c) =>
          c.node?.refs.includes(page.key) &&
          ((c.score >= 5 &&
            (terms(c.title) === head || mentions(body, terms(c.title)))) ||
            (c.score === 2 && !candidates.size && terms(c.title) === head)),
      );
      if (
        !method &&
        !continuation &&
        (!named || (set && !overlap && !focus && !scoreName(head))) &&
        !inTitle.length &&
        hits.length < 2 &&
        (overlap < 4 || !focus) &&
        !exact &&
        !linked
      )
        return [];
      const score =
        (method ? 32 : 0) +
        (continuation ? 18 : 0) +
        Math.min(12, overlap * 2) +
        Math.min(12, focus * 4) +
        named +
        inTitle.length * 5 +
        hits.length * 4 +
        (exact ? 4 : 0) +
        (linked ? 3 : 0);
      return [
        {
          page,
          label: method && meaningful(method) ? method : label,
          score,
          named: method ? Math.max(8, named) : named,
          hits,
          inTitle,
          continuation,
        },
      ];
    })
    .sort((a, b) => b.score - a.score);
  const related: Item[] = [];
  const seen = new Set<string>();
  for (const { page, label, named, hits, inTitle, continuation } of ranked) {
    const key = terms(label).replace(/的|\s/g, "");
    if (seen.has(key)) continue;
    seen.add(key);
    related.push(page);
    if (named || hits.length > 1 || (continuation && meaningful(label))) {
      const node = nodes.find(
        (n) =>
          n.kind !== "formula" &&
          n.refs.includes(page.key) &&
          terms(heading(n.title)).replace(/的|\s/g, "") === key,
      );
      if (node && !(continuation && node.refs.length > 1))
        concepts.push({ node, title: heading(node.title), score: named || 6 });
      else if (named || continuation)
        concepts.push({ page, title: label, score: named || 6 });
    }
    for (const t of inTitle)
      concepts.push({
        page,
        title: candidates.get(t)!,
        score: scoreName(t) - 1,
      });
    if (related.length === 3) break;
  }
  for (const [t, name] of candidates) {
    const page =
      related.find((x) => mentions(terms(x.text), t)) ||
      [...sources].find((x) => mentions(terms(x.text), t));
    if (page) concepts.push({ page, title: name, score: scoreName(t) - 2 });
  }
  const chosen: ConceptLink[] = [];
  for (const c of concepts.sort(
    (a, b) => b.score - a.score || Number(!!b.node) - Number(!!a.node),
  )) {
    if (!c.node && topicLabel(c.title)) continue;
    if (c.score < 4 && chosen.length) break;
    if (!chosen.some((x) => terms(x.title) === terms(c.title))) chosen.push(c);
    if (chosen.length === 4) break;
  }
  if (!chosen.length && sources.size && meaningful(title))
    chosen.push({ title, page: [...sources][0] });
  return { sources: [...sources], related, concepts: chosen };
}
