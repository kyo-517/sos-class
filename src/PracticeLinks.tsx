import "./practice.css";
import { MathText } from "./MathFormula";
import { useMemo } from "react";
import { BookOpen, ChevronRight, Network } from "lucide-react";
import { useStudy, readingUnit } from "./main";
import { readingProgress } from "./core";
import { practiceLinks, type PracticeTopic } from "./practice";
import type { CardLinks } from "./cardLinks";
import { buildKnowledgeGraph } from "./agent/knowledge";

export function CardConcepts({ links }: { links: CardLinks }) {
  const a = useStudy();
  if (!links.concepts.length) return null;
  return (
    <div className="practiceNodes cardConcepts">
      <strong>关联知识点</strong>
      {links.concepts.map(({ title, node, page }) => (
        <button
          key={title}
          title={
            node
              ? "查看知识图谱 · " + node.title
              : page &&
                page.d.name +
                  " · " +
                  (page.stamp || "第 " + (page.i + 1) + " 页")
          }
          onClick={() => {
            if (node) {
              a.setFocus("knowledge:" + node.id);
              a.go(3);
            } else if (page) a.jump(page);
          }}
        >
          {node ? <Network size={14} /> : <BookOpen size={14} />}
          <MathText text={title} />
          <ChevronRight size={13} />
        </button>
      ))}
    </div>
  );
}

export function PracticeLinks({
  task,
  folded = false,
  flash,
}: {
  task: PracticeTopic;
  folded?: boolean;
  flash?: CardLinks;
}) {
  const a = useStudy();
  const graph = a.state.agent?.knowledge;
  const links = useMemo(
    () =>
      flash
        ? {
            ...flash,
            nodes: flash.concepts.flatMap((c) => (c.node ? [c.node] : [])),
          }
        : practiceLinks(a.all, graph?.nodes || [], task),
    [a.all, graph, task, flash],
  );
  const pages = [...links.sources, ...links.related].filter(
    (x) => !x.stamp && ["pdf", "pptx", "md", "docx", "txt"].includes(x.d.ext),
  );
  const canExtend =
    !!graph?.nodes.length && !links.nodes.length && !!pages.length;
  function locate(id?: string) {
    if (!graph?.nodes.length) {
      const local = buildKnowledgeGraph(a.all, a.state);
      a.update((s) => ({ ...s, agent: { ...s.agent, knowledge: local } }));
      id = practiceLinks(a.all, local.nodes, task).nodes[0]?.id;
    } else if (canExtend) {
      // A full graph may have reached its concept limit before this lecture.
      // Add only nodes grounded in the linked pages, preserving existing edits.
      const local = buildKnowledgeGraph(pages, a.state);
      const known = new Set(graph.nodes.map((n) => n.id));
      const extra = local.nodes.filter(
        (n) =>
          !known.has(n.id) &&
          n.refs.some((k) => pages.some((p) => p.key === k)),
      );
      const added = new Set(extra.map((n) => n.id));
      const edges = local.edges.filter(
        (e) =>
          (added.has(e.from) || added.has(e.to)) &&
          (known.has(e.from) || added.has(e.from)) &&
          (known.has(e.to) || added.has(e.to)),
      );
      if (extra.length) {
        const knowledge = {
          ...graph,
          nodes: [...graph.nodes, ...extra],
          edges: [...graph.edges, ...edges],
        };
        a.update((s) => ({ ...s, agent: { ...s.agent, knowledge } }));
      }
      id = flash
        ? practiceLinks(a.all, [...graph.nodes, ...extra], task).nodes[0]?.id
        : local.nodes.find((n) => known.has(n.id) || added.has(n.id))?.id;
    }
    a.setFocus(id ? "knowledge:" + id : "search:" + task.topic);
    a.go(3);
  }
  const content = (
    <>
      {!flash && (
        <div className="practiceTopic">
          <strong>考查知识点</strong>
          <MathText
            text={task.topic || links.sources[0]?.title || "知识点待补充"}
          />
        </div>
      )}
      {(!flash || !links.nodes.length) && (
        <div className="practiceNodes">
          {links.nodes.length ? (
            <>
              <span>
                <Network size={14} /> 知识图谱
              </span>
              {links.nodes.map((node) => (
                <button key={node.id} onClick={() => locate(node.id)}>
                  <MathText text={node.title} />
                  <ChevronRight size={13} />
                </button>
              ))}
            </>
          ) : (
            <button onClick={() => locate()}>
              <Network size={14} />
              {canExtend
                ? "从关联课件补充知识图谱"
                : graph?.nodes.length
                  ? "在知识图谱中搜索"
                  : "搭建本地知识图谱"}
            </button>
          )}
        </div>
      )}
      {[...links.sources, ...links.related].map((x) => {
        const p = readingProgress(a.state, x.d);
        const unit = readingUnit(x.d);
        return (
          <button
            className="practicePage"
            key={x.key}
            onClick={() => a.jump(x)}
          >
            <BookOpen size={16} />
            <span>
              <b>
                {links.related.includes(x)
                  ? "相关课件 · "
                  : flash
                    ? "本题出处 · "
                    : ""}
                {flash ? x.title || x.d.name : x.d.name}
              </b>
              <span>
                {flash ? x.d.name : "回看"} ·{" "}
                {x.stamp || "第 " + (x.i + 1) + " " + unit} ·{" "}
                {x.seen ? "已读" : "未读"}
              </span>
              <span className="practiceMeter">
                <progress value={p.read} max={p.total} />
                已读 {p.read}/{p.total} {unit} · {p.percent}%
              </span>
            </span>
            <ChevronRight size={16} />
          </button>
        );
      })}
      {!links.sources.length && (
        <div>
          原始出处不可用，<button onClick={() => a.go(1)}>查看课程资料</button>
        </div>
      )}
    </>
  );
  return folded ? (
    <details className="practiceLinks">
      <summary>查看考点、课件进度与知识图谱</summary>
      {content}
    </details>
  ) : (
    <div className="practiceLinks">{content}</div>
  );
}
