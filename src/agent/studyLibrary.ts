import { omitted, role } from "../exam.ts";
import type { Item, State } from "../core.ts";
import type { KnowledgeGraph, KnowledgeNode, StudyLibrary } from "./types.ts";

export const compactEvidence = (text: string) => text.replace(/\s/g, "");

export function librarySources(
  all: Item[],
  state: State,
  library: StudyLibrary,
) {
  return new Map(
    all
      .filter((x) => {
        const quote = library.evidence[x.key];
        return (
          typeof quote === "string" &&
          compactEvidence(quote).length >= 10 &&
          !x.d.preview &&
          !omitted(state, x.d, x.i) &&
          ["课件", "教材", "补充资料", "课堂回放"].includes(role(x.d, state)) &&
          compactEvidence(x.transcript || x.text).includes(
            compactEvidence(quote),
          )
        );
      })
      .map((x) => [x.key, x]),
  );
}

export function libraryGraph(
  library: StudyLibrary,
  all: Item[],
  state: State,
  revision: string,
  now: number,
): KnowledgeGraph {
  const live = librarySources(all, state, library);
  const nodes: KnowledgeNode[] = [];
  const byPage = new Map<string, string>();
  for (const row of library.nodes) {
    // Only the primary reference licenses a node. A passing reference in a
    // different chapter or a replay must not revive omitted material.
    if (!live.has(row.refs[0])) continue;
    const refs = row.refs.filter((key) => live.has(key));
    const name = state.agent?.knowledgeNameRepairs?.[row.id]?.trim();
    const repair = state.agent?.explanationRepairs?.entries.find(
      (r) => r.nodeId === row.id,
    );
    nodes.push({
      ...row,
      title: name || row.title,
      summary: repair?.summary || row.guide.use,
      summaryOrigin: repair ? "model-rag" : "study-guide",
      refs,
    });
    for (const key of refs) if (!byPage.has(key)) byPage.set(key, row.id);
  }
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const edges: KnowledgeGraph["edges"] = [];
  for (const edge of library.edges) {
    const from = byId.get(edge.from),
      to = byId.get(edge.to);
    if (from && to)
      edges.push({
        ...edge,
        source: "local",
        refs: [...new Set([from.refs[0], to.refs[0]])],
      });
  }
  for (const [left, right] of state.links || []) {
    const from = byPage.get(left),
      to = byPage.get(right);
    if (
      from &&
      to &&
      from !== to &&
      !edges.some(
        (e) => [e.from, e.to].includes(from) && [e.from, e.to].includes(to),
      )
    )
      edges.push({
        from,
        to,
        type: "related",
        label: "手动关联",
        source: "local",
        refs: [left, right],
      });
  }
  return {
    version: 1,
    revision,
    createdAt: now,
    entry: byId.has(library.entry) ? library.entry : nodes[0]?.id,
    nodes,
    edges,
  };
}
