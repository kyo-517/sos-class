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

export function practiceLinks(
  all: Item[],
  nodes: KnowledgeNode[],
  task: PracticeTopic,
) {
  const byKey = new Map(all.map((x) => [x.key, x]));
  const sources = new Set<Item>();
  for (const key of task.refs) {
    const item = byKey.get(key);
    if (!item) continue;
    const page = item.sourceKey && byKey.get(item.sourceKey);
    if (page) sources.add(page);
    sources.add(item);
  }
  const keys = new Set([...sources].map((x) => x.key));
  const courses = new Set([...sources].map((x) => x.d.course));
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
    const candidates = all.filter((x) => {
      if (
        !courses.has(x.d.course) ||
        sources.has(x) ||
        x.stamp ||
        x.d.ext === "quiz"
      )
        return false;
      const title = normalize(x.title).trim();
      return (
        title.length >= 2 &&
        (topic === title ||
          (title.length >= 3 &&
            (topic.includes(title) || question.includes(title))))
      );
    });
    for (const item of candidates.slice(0, 2)) related.add(item);
  }
  return {
    sources: [...sources],
    related: [...related],
    nodes: matches.map((x) => x.node),
  };
}
