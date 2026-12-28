import { formulaToLatex } from "./formula.ts";

// Match whole names in what the student saw. Keep the original TeX (and its
// case) in the prompt. Folding S_Y, S_{Y} and sy is only a routing hint.
function* identifiers(text: string) {
  for (const m of text.matchAll(
    /(?:\\arg\s*\\(?:max|min)|\\[a-z]+|[a-zα-ω][a-zα-ω0-9₀-₉]*)(?:\s*_\s*(?:\{\s*\\?[a-zα-ω0-9]+\s*\}|\\?[a-zα-ω0-9]+))?|\d+\.\d+/gi,
  )) {
    const name = m[0].normalize("NFKC");
    const tex = /[α-ω]/i.test(name) ? formulaToLatex(name).tex : name;
    yield { key: tex.toLowerCase().replace(/[\\_{}\s]/g, ""), index: m.index };
  }
}

export function mentionedTerms(question: string, context: string) {
  const subject = question
    .normalize("NFKC")
    .replace(/[\s$？?！!。]/g, "")
    .replace(
      /^(?:请问|那么|那|所以|还有|再讲讲|再说说|再讲一下|换成|解释一下|什么是)[,，]?/,
      "",
    )
    .replace(/^(?:这里的|刚才的|你说的|上面的|其中的?)/, "")
    .replace(
      /(?:又|都|各自|各|分别|到底|具体)*(?:指(?:的是|的)?什么|代表什么|表示什么|是?啥意思|是?什么意思|怎么理解|有什么用|是?怎么(?:得?来的|算(?:出来)?的?)|是什么|怎么用|有(?:什么|啥)区别|是啥|呢)[啊呀吗呢]*$/,
      "",
    );
  const names = subject.split(/以及|和|与|跟|、|,|\/|或/).filter(Boolean);
  if (!names.length || names.length > 5) return;
  const known = new Set(
    Array.from(identifiers(context.normalize("NFKC")), (x) => x.key),
  );
  // A question can contain several symbols in a sentence ("why is x > y?").
  // If only some match, retain the topic but look up the other concept.
  let partial = false;
  const found = names.filter((name) => {
    const tokens = [...identifiers(name)];
    if (tokens.length) {
      const matches = tokens.filter((t) => known.has(t.key));
      if (matches.length === tokens.length) return true;
      if (matches.length) partial = true;
      return false;
    }
    return name.length >= 2 && context.includes(name);
  });
  if (found.length === names.length) return "reuse";
  if (partial || found.length) return "extend";
}

// A symbol introduced near the end of a long explanation must survive the
// same history budget as an ordinary follow-up.
export function answerRecap(answer: string, question: string, size = 950) {
  if (answer.length <= size) return answer;
  const wanted = new Set(Array.from(identifiers(question), (x) => x.key));
  if (wanted.size) {
    for (const { key, index } of identifiers(answer)) {
      if (!wanted.has(key)) continue;
      if (index < size - 80) break;
      const start = Math.min(
        answer.length - size + 1,
        index - Math.floor(size / 2),
      );
      return "…" + answer.slice(start, start + size - 1);
    }
  }
  return answer.slice(0, size);
}
