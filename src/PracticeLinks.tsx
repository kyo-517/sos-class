import "./practice.css";
import { MathText } from "./MathFormula";
import { useMemo } from "react";
import { BookOpen, ChevronRight, Network } from "lucide-react";
import { useStudy, readingUnit } from "./main";
import { readingProgress } from "./core";
import { practiceLinks, type PracticeTopic } from "./practice";
import { buildKnowledgeGraph } from "./agent/knowledge";

export function PracticeLinks({
  task,
  folded = false,
}: {
  task: PracticeTopic;
  folded?: boolean;
}) {
  const a = useStudy();
  const graph = a.state.agent?.knowledge;
  const links = useMemo(
    () => practiceLinks(a.all, graph?.nodes || [], task),
    [a.all, graph, task],
  );
  function locate(id?: string) {
    if (!graph?.nodes.length) {
      const local = buildKnowledgeGraph(a.all, a.state);
      a.update((s) => ({ ...s, agent: { ...s.agent, knowledge: local } }));
      id = practiceLinks(a.all, local.nodes, task).nodes[0]?.id;
    }
    a.setFocus(id ? "knowledge:" + id : "search:" + task.topic);
    a.go(3);
  }
  const content = (
    <>
      <div className="practiceTopic">
        <strong>考查知识点</strong>
        <MathText
          text={task.topic || links.sources[0]?.title || "知识点待补充"}
        />
      </div>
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
            {graph?.nodes.length ? "在知识图谱中搜索" : "搭建本地知识图谱"}
          </button>
        )}
      </div>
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
                {links.related.includes(x) ? "相关课件 · " : ""}
                {x.d.name}
              </b>
              <span>
                回看 · {x.stamp || "第 " + (x.i + 1) + " " + unit} ·{" "}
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
