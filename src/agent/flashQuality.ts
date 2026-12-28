import { badGeneratedCard, canonical } from "./facts.ts";
import type { FlashSet } from "./flashGenerator.ts";

type Card = FlashSet["cards"][number];

// The API often flattens newlines or ends a citation at a PDF line break.
// Read the actual span back from the page. Only extend a wrapped sentence,
// never reach across a list item or invent a missing mathematical operator.
function evidenceSpan(text: string, quote: string) {
  const chars = [...text.matchAll(/\S/g)];
  const needle = quote.replace(/\s/g, "");
  const start = text.replace(/\s/g, "").indexOf(needle);
  if (start < 0 || needle.length < 10) return;
  const end = chars[start + needle.length - 1].index + 1;
  let span = text.slice(chars[start].index, end);
  const tail = text.slice(end);
  if (
    /=[^\n]*[\u{1D400}-\u{1D7FF}][^\n]*$/u.test(span) &&
    /^\s*\n\s*[\u{1D400}-\u{1D7FF}\d]/u.test(tail)
  )
    return;
  const continuation = text
    .slice(end)
    .match(
      /^(?:[ \t]*\n[ \t]*|[ \t]+)([a-z][^.\n•▪|]{0,120}\.?)(?=\s*(?:\n|\|\||$))/,
    );
  if (continuation && /[a-z]$/i.test(span) && !/[=<>]/.test(continuation[1]))
    span = text.slice(chars[start].index, end + continuation[0].length);
  if (span.length > 500 || /[�\uE000-\uF8FF]/.test(span)) return;
  // A label alone cannot justify a causal explanation. A fraction split into
  // vertical math glyphs cannot substantiate a particular denominator.
  if (
    /(?:\b(?:then|if|because|since|when|which|such as|based on)|则|那么|所以|因此|例如|包括|[，,：:])$/i.test(
      span,
    )
  )
    return;
  const clauses = span
    .split(/[•▪]/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (
    clauses.every((s) => /^[A-Za-z\s-]+$/.test(s) && s.split(/\s+/).length < 4)
  )
    return;
  if (
    /=[^\n]*[\u{1D400}-\u{1D7FF}][^\n]*\n\s*[\u{1D400}-\u{1D7FF}\d]/u.test(span)
  )
    return;
  return span;
}

function safeHint(card: Card) {
  const hint = card.hint;
  if (!hint || hint.length > 45 || !/^[^。！？?!；;]+[？?]$/.test(hint)) return;
  if (/[=≠<>≥≤]|答案是|所以|因此|由此可知/.test(hint)) return;
  const answer = canonical(card.answer);
  if (answer && canonical(hint).includes(answer)) return;
  return hint;
}

function template(question: string) {
  return canonical(question.replace(/\d+(?:\.\d+)?/g, "#"));
}

export function screenFlashCards(
  candidates: Card[],
  sources: { key: string; text: string }[],
  previous: { question: string }[],
) {
  const pages = new Map(sources.map((x) => [x.key, x.text]));
  const seen = new Set(previous.map((x) => template(x.question)));
  const ready: Card[] = [];
  for (const card of candidates) {
    const key = template(card.question);
    if (
      seen.has(key) ||
      !card.reason ||
      /重新(?:设计|出题)|题目有误|题目意图|(?:修正|更正|改写如下)[：:]|…{2,}.{0,8}(?:实际|应为|正确)/.test(
        card.answer + card.reason,
      ) ||
      badGeneratedCard(card.question, card.reason) ||
      canonical(card.answer) === canonical(card.reason) ||
      canonical(card.answer) === canonical(card.question)
    )
      continue;
    const quote = evidenceSpan(pages.get(card.source) || "", card.quote);
    if (!quote) continue;
    seen.add(key);
    ready.push({ ...card, quote, hint: safeHint(card) });
  }
  return ready;
}

// Prefer one challenge per concept before variations of an earlier one.
// Preserve the model's order within each pass, including reviewer rankings.
export function variedCards(
  candidates: Card[],
  count: number,
  previousPages: string[] = [],
) {
  const topics = new Set<string>();
  const pages = new Set(previousPages);
  const first: Card[] = [],
    samePage: Card[] = [],
    sameTopic: Card[] = [];
  for (const card of candidates) {
    const topic = canonical(card.topic);
    if (topics.has(topic)) sameTopic.push(card);
    else if (pages.has(card.source)) samePage.push(card);
    else first.push(card);
    topics.add(topic);
    pages.add(card.source);
  }
  return [...first, ...samePage, ...sameTopic].slice(0, count);
}
