import type { Item, State, Doc } from "./core.ts";
import { headings, isScope, omitted, role } from "./exam.ts";
import { expand } from "./hybrid.ts";
import { normalize, rank } from "./retrieve.ts";
import { answerRecap } from "./followup.ts";

export type Branch = {
  title: string;
  key: string;
  depth: number;
  excluded: boolean;
  detail?: string;
};
const chapterNo = (s: string) => normalize(s).match(/第\s*(\d+)\s*[章讲]/)?.[1];
const sectionNo = (s: string) =>
  normalize(s).match(/(?:§\s*|(?:^|[^\d.]))(\d+\.\d+)(?![\d.])/i)?.[1];
const currentPage =
  /本页|本章|当前|这(?:一)?(?:章|页|讲|节|道题|部分|段|个公式|个题|里|个概念)|上面这/;
const carry =
  /^(?:那|再|还有|接着|继续|上面|刚才|上一|具体|详细|展开|举个|它|这个|这些|其中|第二个|换个|能不能再|为什么[呢？?]*$)|前面说|刚才说|上个问题|看得到|能看到|能看见|看得见|课本呢|教材呢/;
// Confirmation questions often omit the subject and only repeat a variable.
function continuesTopic(q: string) {
  const text = q.trim();
  if (
    /^(?:换个(?:话题|问题)|另外问|再问个新问题|先不说|不说这个|接下来讲)/.test(
      text,
    )
  )
    return false;
  return (
    carry.test(text) ||
    /^(?:所以|也就是说|换句话说|说白了|意思是|你的意思|我理解的对吗|还是没懂|没看懂|没听懂|不太懂|为啥|凭什么|怎么来的|怎么推出来的|有啥区别|有什么区别|能举个例子|能再讲|是不是(?:就|只|相当于)|就(?:是|只)|只是把|这(?:里|样|么|是|就|一步|两个))/.test(
      text,
    ) ||
    /它的|上次|你说的|我这样理解|刚刚提到/.test(text)
  );
}
const overview =
  /思维导图|知识框架|知识树|知识图谱|脑图|章节目录|全书目录|各章|每章|各个章|复习大纲|知识体系|梳理.*(全书|整门|考试范围)|考试范围.*(总结|整理|归纳)/;
const inventory =
  /能看到|看到.*[吗么嘛]|看得到|看得见|能读到|能访问|有[哪什]些?(?:资料|课本|教材|课件)|资料清单|有哪些文件|上传了什么|资料齐/;
const books = /课本|教材|目录/;
const practice = /例题|习题|题型|出题|考题|怎么考|练习|题目/;
const methods = /求极限|极限.*(怎么算|题|方法|套路|怎么做|如何求|怎么求)/;
const numbered = /第\s*([一二三四五六七八九十\d]+)\s*(?:个|条|点|种)/;

function alias(s: string) {
  return normalize(s)
    .replace(/l[’']?h[oô]s?pital|罗必达|洛比达/gi, "洛必达")
    .replace(/泰勒/gi, "taylor")
    .replace(/\s/g, "");
}
function catalog(d: Doc, s: State) {
  const list = headings(d, s);
  const explicit =
    !!s.exam?.outlines?.[d.id]?.length ||
    d.pages.some((p) => p.bookmarks?.length);
  return list.filter(
    (h) =>
      Number.isInteger(h.i) &&
      d.pages[h.i] &&
      h.title &&
      h.depth <= 2 &&
      (explicit || /^(?:第.{1,6}[章节讲]|§|chapter\s*\d)/i.test(h.title)),
  );
}
export function queryPlan(
  all: Item[],
  s: State,
  q: string,
  current?: Item,
  continuation?: boolean,
) {
  const allowed = all.filter((x) => role(x.d, s) !== "仅阅读");
  const by = new Map(allowed.map((x) => [x.key, x]));
  const last = s.chat?.at(-1);
  const previous =
    last && !last.user
      ? (last.refs || []).map((k) => by.get(k)).filter((x): x is Item => !!x)
      : [];
  const recalled =
    !last?.local &&
    !s.chat?.at(-2)?.local &&
    previous.length &&
    s.chat?.at(-2)?.user
      ? s.chat
          .at(-2)!
          .text.slice(0, 240)
          .replace(/\[\d+\]/g, "（当时的引用）")
      : "";
  const ref = q.match(/(?:\[|引用\s*|来源\s*|资料\s*)(\d{1,2})\]?/);
  const direct = ref ? by.get(last?.refs?.[+ref[1] - 1] || "") : undefined;
  const follow = !!(
    previous.length &&
    (continuation ?? (continuesTopic(q) || direct || numbered.test(q)))
  );
  const page = currentPage.test(q)
    ? by.get(current?.key || "") ||
      by.get(s.trail?.[0] || "") ||
      previous.find((r) => !isScope(role(r.d, s)))
    : undefined;
  const prior =
    follow &&
    (!page ||
      previous[0] === page ||
      (continuation && previous.includes(page))) &&
    previous.length === last?.refs?.length
      ? recalled
      : "";
  const selected = direct || page;
  const anchor = selected || (prior ? previous[0] : undefined);
  const words = [
    q,
    anchor?.context?.slice(0, 70),
    anchor?.title.slice(0, 70),
    prior,
  ]
    .filter(Boolean)
    .join(" ")
    .slice(0, 320);
  return { words, previous: follow ? previous : [], prior, selected, follow };
}

// Derive both the topic and forwarded messages from the same permission boundary.
export function* exchanges(state: State, byKey: Map<string, Item>) {
  for (let i = state.chat.length - 1; i >= 1;) {
    const answer = state.chat[i],
      question = state.chat[i - 1];
    if (
      !question.user ||
      question.local ||
      answer.local ||
      answer.user ||
      !answer.refs?.length ||
      !answer.refs.every((key) => {
        const x = byKey.get(key);
        return x && role(x.d, state) !== "仅阅读";
      })
    )
      break;
    yield { question, answer, keys: answer.refs };
    if (!answer.follow) break;
    // A reply to an earlier answer skips the intervening conversation.
    const parent = answer.replyTo ?? i - 2;
    if (!Number.isInteger(parent) || parent >= i - 1) break;
    i = parent;
  }
}

export function priorMessages(
  state: State,
  all: Item[],
  refs: Item[],
  follow: boolean,
  prior: string,
  currentQuestion = "",
) {
  const last = state.chat.at(-1);
  if (!follow || !prior || last?.local || !last?.refs?.length || last.user)
    return [];
  const byKey = new Map(all.map((x) => [x.key, x]));
  const messages: { user?: boolean; text: string }[] = [];
  const numbers = new Map(refs.map((r, i) => [r.key, i + 1]));
  for (const { answer, question, keys } of exchanges(state, byKey)) {
    const ids = keys.map((k) => numbers.get(k));
    if (!ids.some(Boolean)) break;
    const recap = answerRecap(answer.text, currentQuestion).replace(
      /\[(\d+)\]/g,
      (_, n) => (ids[+n - 1] ? "[" + ids[+n - 1] + "]" : "（上轮出处未引用）"),
    );
    messages.unshift(
      {
        user: true,
        text: question.text.slice(0, 240).replace(/\[\d+\]/g, "（当时的引用）"),
      },
      { text: recap },
    );
    if (messages.length >= 6) break;
  }
  return messages;
}

export function locate(
  pool: Item[],
  s: State,
  q: string,
  current?: Item,
  plan = queryPlan(pool, s, q, current),
) {
  const showInventory = inventory.test(q);
  const map = overview.test(q);
  const requested = chapterNo(q),
    section =
      sectionNo(q) ||
      (requested && q.match(/第([一二三四五六七八九十\d]+)节/)
        ? requested + "." + normalize(q).match(/第(\d+)节/)?.[1]
        : undefined);
  const focus = plan.selected;
  const isChapter = /这(?:一)?[章讲]|本章/.test(q);
  const chapter =
    requested ||
    (isChapter ? chapterNo(focus?.context || focus?.d.name || "") : undefined);
  const docs = [...new Set(pool.map((x) => x.d))];
  const by = new Map(pool.map((x) => [x.key, x]));
  const bookDocs = docs
    .filter((d) => ["教材", "课件"].includes(role(d, s)))
    .sort(
      (a, b) => Number(role(b, s) === "教材") - Number(role(a, s) === "教材"),
    );
  const branches: Branch[] = [],
    strong: Item[] = [],
    related: Item[] = [];
  const add = (x?: Item) => {
    if (x && !strong.includes(x)) strong.push(x);
  };
  const terms = expand(q);
  // A numbered result often occurs well inside a section, not on its first page.
  const anchor = q.match(
    /(例题?|定理|命题|定义|引理|推论)\s*(\d+(?:\.\d+){1,3})/,
  );
  const texts = pool.filter(
    (x) => bookDocs.includes(x.d) && !omitted(s, x.d, x.i),
  );
  if (anchor) {
    const label = anchor[1].replace("例题", "例") + anchor[2];
    const found = texts.filter((x) => {
      const raw = x.text.replace(/\s/g, "");
      const i = raw.indexOf(label);
      return i >= 0 && !/\d/.test(raw.charAt(i + label.length));
    });
    found
      .sort(
        (a, b) =>
          Number(!a.text.includes("\n" + anchor[1])) -
          Number(!b.text.includes("\n" + anchor[1])),
      )
      .slice(0, 2)
      .forEach(add);
  }
  if (/笔记|我记的|我的批注/.test(q)) {
    const annotated = pool.filter((x) => x.m.note?.trim());
    const ranked = rank(annotated, q);
    for (const t of [...new Set([...ranked, ...annotated])].slice(0, 4)) add(t);
  }
  if (methods.test(q))
    terms.push("数列极限", "函数极限", "洛必达", "Taylor", "Stolz", "夹逼");
  const exact = alias(q);
  const targets = s.exam?.targets?.filter((t) => by.has(t.key)) || [];
  const explicitPage = q.match(/第\s*(\d+)\s*页|(?:PDF|\bp\.)\s*(\d+)/i);
  for (const d of bookDocs) {
    const list = catalog(d, s);
    const nameChapter = chapterNo(d.name) || d.name.match(/^S0*(\d+)/i)?.[1];
    const at = (i: number) => by.get(d.id + ":" + i);
    if (
      explicitPage &&
      (books.test(q)
        ? role(d, s) === "教材"
        : !current || d === current.d || bookDocs.length === 1)
    )
      add(at(Number(explicitPage[1] || explicitPage[2]) - 1));
    const full = map;
    const head = list.filter((h) => h.depth <= 1);
    const use =
      full &&
      head.length &&
      (!books.test(q) ||
        role(d, s) === "教材" ||
        !bookDocs.some((x) => role(x, s) === "教材"));
    let root = "",
      included = !chapter,
      detail = "";
    const matches: Item[] = [];
    for (const [i, h] of list.entries()) {
      const x = at(h.i);
      if (!x) continue;
      if (!h.depth) {
        root = h.title;
        included = !chapter || chapterNo(root) === chapter;
        const target = targets.find(
          (t) =>
            t.key === x.key ||
            (chapterNo(root) && chapterNo(t.title) === chapterNo(root)),
        );
        detail = target
          ? [target.weight, target.detail].filter(Boolean).join(" · ")
          : "";
      }
      const part = sectionNo(h.title);
      const short = alias(
        h.title.replace(/^(第.{1,5}[章节讲]|§\s*\d+(\.\d+)*)\s*/, ""),
      );
      const wanted = section && part === section && h.depth < 2;
      const match =
        !map &&
        short.length >= 2 &&
        (exact.includes(short) ||
          terms.some((t) => short.includes(alias(t))) ||
          ["洛必达", "taylor", "stolz"].some(
            (t) => short.includes(t) && exact.includes(t),
          ));
      const excluded =
        omitted(s, d, h.i) ||
        (h.depth === 1 && omitted(s, d, h.i + 1) && !omitted(s, d, h.i - 1));
      if (
        use &&
        included &&
        h.depth <= 1 &&
        !/全书目录|部分习题答案|^索引|^前言/.test(h.title) &&
        branches.length < 72
      ) {
        branches.push({
          title: h.title.slice(0, 110),
          key: x.key,
          depth: h.depth,
          excluded,
          detail: !h.depth ? detail.slice(0, 260) : undefined,
        });
      }
      if (
        wanted ||
        match ||
        (!section &&
          chapter &&
          included &&
          h.depth <= 1 &&
          (!isChapter || d === focus?.d))
      ) {
        if (!excluded || wanted || /补考|不考|排除/.test(q)) {
          if (wanted || match) {
            add(x);
            if (wanted) {
              for (
                let p = h.i + 1;
                p < Math.min(h.i + 3, list[i + 1]?.i ?? d.pages.length);
                p++
              )
                add(at(p));
            }
          } else matches.push(x);
          if (practice.test(q) && list[i + 1]?.depth === 2)
            matches.push(at(list[i + 1].i)!);
        }
      }
    }
    if (chapter && !section && (!isChapter || d === focus?.d))
      matches.slice(0, 6).forEach(add);
    if (chapter && !section && nameChapter === chapter) add(at(0));
    if (
      showInventory &&
      !map &&
      (!books.test(q) ||
        role(d, s) === "教材" ||
        !bookDocs.some((x) => role(x, s) === "教材"))
    ) {
      const currentText = d === current?.d ? at(current.i) : undefined;
      const sample =
        (currentText?.text.trim() && currentText) ||
        head
          .map((h) => at(h.i))
          .find((x) => x?.text.trim() && !/目录|前言/.test(x.title)) ||
        pool.find((x) => x.d === d && x.text.trim());
      add(sample || at(0));
    }
    if (
      map &&
      !head.length &&
      !chapter &&
      bookDocs.length > 0 &&
      branches.length < 48 &&
      at(0)
    ) {
      branches.push({
        title: d.name,
        key: at(0)!.key,
        depth: 0,
        excluded: omitted(s, d, 0),
      });
    }
  }
  if (map && !branches.length)
    for (const t of targets.slice(0, 72))
      branches.push({
        title: t.title,
        detail: t.detail,
        key: t.key,
        excluded: false,
        depth: 0,
      });
  const catalogKeys = new Set(branches.map((b) => b.key));
  const outline = [...catalogKeys].map((k) => by.get(k)!);
  if (methods.test(q) || /stolz|斯托尔茨/i.test(q)) {
    const pages = pool.filter(
      (x) => /stolz/i.test(x.text) && !omitted(s, x.d, x.i) && !x.stamp,
    );
    add(pages.find((x) => /定理.{0,18}stolz/i.test(x.text)) || pages[0]);
  }
  // Follow the section opening to the actual theorem, examples and continuations.
  if (methods.test(q) && !map && !chapter && !section) {
    const evidence: Item[] = [];
    const take = (x?: Item) => {
      if (x && !evidence.includes(x)) evidence.push(x);
    };
    for (const pattern of [
      /夹逼.{0,8}定理|定理.{0,12}夹逼/,
      /夹逼.{0,200}例\d/,
      /定理.{0,18}stolz/i,
      /等价无穷小量?，?记为/,
      /待定型.{0,10}除了/,
      /定理.{0,16}l['’]?hospital/i,
      /例.{0,35}taylor公式/i,
    ]) {
      const options = texts.filter((t) =>
        pattern.test(t.text.replace(/\s/g, "")),
      );
      const x =
        options.find((t) =>
          strong.some((h) => h.d === t.d && h.i <= t.i && t.i - h.i <= 2),
        ) || options[0];
      take(x);
      if (x && /taylor/i.test(pattern.source))
        take(texts.find((t) => t.d === x.d && t.i === x.i + 1));
    }
    strong.splice(0, strong.length, ...new Set([...evidence, ...strong]));
  }
  if (chapter && practice.test(q)) {
    const exercises = pool.filter(
      (x) =>
        chapterNo(x.context || x.d.name) === chapter &&
        !omitted(s, x.d, x.i) &&
        /习题|例\s*\d+\./.test(x.text),
    );
    for (const x of strong) {
      const next = by.get(x.d.id + ":" + (x.i + 1));
      if (
        next &&
        /习题/.test(x.context || "") &&
        chapterNo(next.context || "") === chapter &&
        !omitted(s, next.d, next.i)
      )
        related.push(next);
    }
    related.push(...exercises.slice(0, 3));
  }
  const facts = docs
    .map((d) => ({ d, r: role(d, s) }))
    .filter((o) => !["课堂回放"].includes(o.r));
  const counts = docs.filter((d) => d.ext === "lesson");
  const manifest =
    facts
      .filter(
        ({ r }) =>
          !showInventory ||
          map ||
          !books.test(q) ||
          r === "教材" ||
          !facts.some((f) => f.r === "教材"),
      )
      .slice(0, 30)
      .map(({ d, r }) => {
        const count = d.pages.filter((p) => p.text?.trim()).length;
        const dirs =
          s.exam?.outlines?.[d.id]?.length ||
          d.pages.reduce((n, p) => n + (p.bookmarks?.length || 0), 0);
        return (
          r +
          "「" +
          d.name.slice(0, 95) +
          "」" +
          d.pages.length +
          " 页，" +
          count +
          " 页有文字" +
          (dirs ? "，" + dirs + " 个目录入口" : "")
        );
      })
      .join("\n") +
    (counts.length && !(showInventory && books.test(q) && !map)
      ? "\n课堂回放 " +
        counts.filter((d) => !d.preview).length +
        " 讲，另有 " +
        counts.filter((d) => d.preview).length +
        " 份部分预览"
      : "");
  const useful = plan.previous.filter(
    (x) => !isScope(role(x.d, s)) && !omitted(s, x.d, x.i),
  );
  const memory = plan.selected ? [plan.selected] : useful.slice(0, 4);
  if (plan.prior && /再|还有|举例|例题|展开|具体/.test(q)) {
    const same = useful[0];
    if (same && !same.stamp)
      for (const i of [1, 2]) {
        const next = by.get(same.d.id + ":" + (same.i + i));
        if (
          next &&
          !omitted(s, next.d, next.i) &&
          (!next.context ||
            !same.context ||
            chapterNo(next.context) === chapterNo(same.context))
        )
          related.push(next);
      }
  }
  if (!strong.length && plan.prior && !map && !showInventory)
    related.push(...rank(pool, plan.prior).slice(0, 2));
  return {
    plan,
    showInventory,
    map,
    manifest,
    branches,
    outline,
    strong,
    related,
    memory,
    terms,
    section,
    chapter,
  };
}

export function treeText(rows: Branch[], refs: Item[]) {
  const numbers = new Map(refs.map((x, i) => [x.key, i + 1]));
  return rows
    .filter((r) => numbers.has(r.key))
    .map(
      (r) =>
        (r.depth ? "  ├ " : "") +
        r.title +
        (r.excluded ? "（正考排除，边界页可能有上节习题）" : "") +
        (r.detail ? " · " + r.detail : "") +
        " [" +
        numbers.get(r.key) +
        "]",
    )
    .join("\n");
}

// Never spend another model request on missing page references. Resolve only
// explicit locations against the current course, with no invented citations.
export function backfill(all: Item[], s: State, answer: string, refs: Item[]) {
  const docs = [
    ...new Set(
      all
        .filter((x) => role(x.d, s) === "教材" || role(x.d, s) === "课件")
        .map((x) => x.d),
    ),
  ];
  const by = new Map(all.map((x) => [x.key, x]));
  const found = new Map<string, { x: Item; title: string }>();
  const lines = answer
    .split(/[。！？\n]/)
    .filter((line) =>
      /没有|未给|未提|找不到|看不到|缺少|没给|无该页|上传|提供|重传|拍给/.test(
        line,
      ),
    )
    .slice(0, 8);
  for (const line of lines) {
    const labels = [
      ...line.matchAll(
        /§\s*(\d+\.\d+)|第\s*([一二三四五六七八九十\d]+)\s*章|第\s*(\d+)\s*页/g,
      ),
    ];
    for (const d of docs) {
      const entries = catalog(d, s);
      for (const [, section, chapter, page] of labels) {
        const h = page
          ? { i: +page - 1, title: d.name }
          : entries.find((e) =>
              section
                ? sectionNo(e.title) === section
                : chapterNo(e.title) === chapterNo("第" + chapter + "章"),
            );
        const x = h ? by.get(d.id + ":" + h.i) : undefined;
        if (h && x && !refs.includes(x) && !omitted(s, d, x.i))
          found.set(x.key, { x, title: h.title });
        if (found.size >= 4) return [...found.values()];
      }
    }
  }
  return [...found.values()];
}

// Preserve the generated text. Flag ambiguous OCR signs and attach the actual
// passage start when a cited transcript lacks a visible time in the response.
export function sourceChecks(
  answer: string,
  refs: Item[],
  times: Record<string, number>,
) {
  const notes: string[] = [];
  let warning = "";
  if (
    /(?:待定|未定)/.test(answer) &&
    /(?:\\infty|∞)\s*(?:\\pm|±)\s*(?:\\infty|∞)/.test(answer)
  )
    warning =
      "**符号核对**　下文的 ∞ ± ∞ 记法有歧义。正无穷减正无穷是未定式，正无穷加正无穷仍为正无穷。\n\n";
  const seen = new Set<number>();
  for (const m of answer.matchAll(/\[(\d+)\]/g)) {
    const n = Number(m[1]);
    const x = refs[n - 1];
    if (!x?.stamp || seen.has(n)) continue;
    seen.add(n);
    const ms = times[x.key];
    const start = Number.isFinite(ms)
      ? new Date(ms).toISOString().slice(11, 19)
      : x.stamp.slice(0, 8);
    if (!answer.includes(start)) notes.push("回放 [" + n + "] · " + start);
  }
  return warning + (notes.length ? answer + "\n\n" + notes.join("\n") : answer);
}
