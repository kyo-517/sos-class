import type { Item } from "./core.ts";
import type { KnowledgeNode } from "./agent/types.ts";
import { normalize } from "./retrieve.ts";

export type PracticeTopic = {
  topic: string;
  question: string;
  refs: string[];
  signalId?: string;
  nodeId?: string;
};

export function practiceSources(byKey: Map<string, Item>, refs: string[]) {
  const sources = new Set<Item>();
  for (const key of refs) {
    const item = byKey.get(key);
    if (!item) continue;
    const page = item.sourceKey && byKey.get(item.sourceKey);
    if (page) sources.add(page);
    sources.add(item);
  }
  return sources;
}

export function practiceLinks(
  all: Item[],
  nodes: KnowledgeNode[],
  task: PracticeTopic,
) {
  const byKey = new Map(all.map((x) => [x.key, x]));
  const sources = practiceSources(byKey, task.refs);
  const keys = new Set([...sources].map((x) => x.key));
  const courses = new Set([...sources].map((x) => x.d.course));
  // Imported recordings and slides in the same space use folder labels.
  if (task.signalId && courses.has("课堂回放")) courses.add("课件");
  const topic = normalize(task.topic).trim();
  const question = normalize(task.question);
  const matches = nodes
    .map((node) => {
      const title = normalize(node.title).trim();
      const direct = node.refs.some((key) => {
        const source = byKey.get(key)?.sourceKey;
        return keys.has(key) || (source && keys.has(source));
      });
      const exact = title.length >= 2 && title === topic;
      const named =
        title.length >= 2 &&
        (topic.includes(title) || question.includes(title));
      const sameCourse = node.refs.some((key) => {
        const x = byKey.get(key);
        return x && courses.has(x.d.course);
      });
      // A teacher's exam hint may refer to a different page than the lesson itself.
      if (task.nodeId && node.id === task.nodeId) return { node, score: 20 };
      if (!direct && !(sameCourse && (exact || (task.signalId && named))))
        return;
      return {
        node,
        score:
          Number(exact) * 8 +
          Number(named) * 4 +
          Number(direct) * 2 +
          Number(node.kind !== "formula"),
      };
    })
    .filter((x) => x !== undefined)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);
  const related = new Set<Item>();
  for (const { node, score } of matches) {
    if (score < 4) continue;
    const page = node.refs
      .map((key) => byKey.get(key))
      .find(
        (x) =>
          x &&
          courses.has(x.d.course) &&
          !sources.has(x) &&
          !x.stamp &&
          x.d.ext !== "quiz",
      );
    if (page) related.add(page);
  }
  if (task.signalId && !related.size && courses.size) {
    // Only suggest titled lesson pages within a known source course.
    const candidates = new Map<string, Item>();
    for (const x of all) {
      if (
        !courses.has(x.d.course) ||
        sources.has(x) ||
        x.stamp ||
        x.d.ext === "quiz"
      )
        continue;
      // Bilingual slide headings often include a translation or an acronym
      // that the teacher omitted, e.g. "随机森林 Random forests".
      const title = normalize(x.title).trim();
      const aliases = [
        title,
        title.split(/\s+[a-z]/)[0],
        ...(x.title.match(/\b[A-Z]{3,}\b/g) || []).map(normalize),
      ];
      const key = aliases.find(
        (t) =>
          t.length >= 2 &&
          (topic === t ||
            (t.length >= 3 && (topic.includes(t) || question.includes(t)))),
      );
      if (key && !candidates.has(key)) candidates.set(key, x);
    }
    for (const x of [...candidates.values()].slice(0, 2)) {
      related.add(x);
      const node = nodes.find(
        (n) => n.kind !== "formula" && n.refs.includes(x.key),
      );
      if (
        node &&
        matches.length < 3 &&
        !matches.some((m) => m.node.id === node.id)
      )
        matches.push({ node, score: 2 });
    }
  }
  return {
    sources: [...sources],
    related: [...related],
    nodes: matches.map((x) => x.node),
  };
}
