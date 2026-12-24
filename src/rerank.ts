import type { Item, State } from "./core.ts";
import { role } from "./exam.ts";
import { normalize, queryText } from "./retrieve.ts";

export type ScoredItem = { x: Item; score: number };

function terms(query: string) {
  const q = queryText(query);
  const result: string[] = [...(q.match(/[a-z]+[0-9]*|\d+/g) || [])];
  for (const run of q.match(/[\u3400-\u9fff]+/g) || [])
    for (let i = 0; i < run.length - 1; i++) result.push(run.slice(i, i + 2));
  return [...new Set(result)].slice(0, 28);
}

// Local second-stage reranker. It combines the fused retrieval score with
// query coverage, source suitability and explicitly requested personal state.
// It is deterministic and runs offline; no extra model request is required.
export function rerankCandidates(
  query: string,
  candidates: ScoredItem[],
  state: State,
) {
  if (!candidates.length) return candidates;
  const max = Math.max(...candidates.map((row) => row.score), 1e-9);
  const keys = terms(query);
  const wantsScope = /考吗|考不考|范围|补考|正考|考试时间|大纲/.test(query);
  const wantsPaper = /真题|往年|试卷|题型|怎么考/.test(query);
  const wantsClass = /老师|回放|原话|课堂|哪一讲/.test(query);
  const personal = /错题|薄弱|没掌握|我的|复习计划|学习计划/.test(query);
  return candidates
    .map((row) => {
      const x = row.x;
      const title = normalize(x.title + " " + (x.context || ""));
      const body = normalize(x.text + " " + (x.m.note || ""));
      const coverage = keys.length
        ? keys.reduce(
            (n, key) =>
              n +
              Number(title.includes(key)) * 1.5 +
              Number(body.includes(key)),
            0,
          ) /
          (keys.length * 2.5)
        : 0;
      const source = role(x.d, state);
      let authority = 0;
      if (wantsScope)
        authority = source === "考纲" || source === "复习要求" ? 0.08 : 0;
      else if (wantsPaper) authority = source === "往年题" ? 0.08 : 0;
      else if (wantsClass)
        authority = source === "课堂回放" || x.stamp ? 0.07 : 0;
      else if (source === "教材") authority = 0.025;
      else if (source === "课件" || source === "补充资料") authority = 0.015;
      const personalBoost = personal
        ? (x.m.wrong ? 0.035 : 0) +
          (x.m.note ? 0.015 : 0) +
          ((x.m.due || 0) <= Date.now() && x.m.due ? 0.015 : 0)
        : 0;
      return {
        x,
        score:
          (row.score / max) * 0.8 + coverage * 0.16 + authority + personalBoost,
      };
    })
    .sort((a, b) => b.score - a.score);
}
