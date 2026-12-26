import { useRef, type ReactNode } from "react";
import { BookOpen, Maximize2, Sparkles, Globe, X } from "lucide-react";
import { MathText, MathFormula } from "./MathFormula";
import type { KnowledgeNode } from "./agent/types";

export function KnowledgeReading({
  node,
  explain,
  repair,
}: {
  node: KnowledgeNode;
  explain: ReactNode;
  repair: ReactNode;
}) {
  const reader = useRef<HTMLDialogElement>(null);
  const local = useRef<HTMLDialogElement>(null);
  const web = useRef<HTMLDialogElement>(null);
  const title = node.kind === "formula" ? "公式讲解" : "知识点讲解";
  const origin =
    node.summaryOrigin === "model-rag"
      ? "Agent 根据本机资料生成"
      : node.summaryOrigin === "local-extract"
        ? "本机资料整理"
        : node.summaryOrigin === "source-definition"
          ? "课件原文"
          : node.summaryOrigin === "replay"
            ? "课堂回放整理"
            : node.summaryOrigin === "web"
              ? "联网补充"
              : "";
  const summary = (
    <p className="knowledgeExplanation">
      <MathText text={node.summary.replaceAll("**", "")} />
    </p>
  );
  const preview = (
    <p className="knowledgeExplanation">
      <MathText text={node.summary.replaceAll("**", "").replace(/\n+/g, " ")} />
    </p>
  );
  const formula = node.formula && (
    <div className="knowledgeFormula">
      <MathFormula source={node.formula} block />
    </div>
  );
  const cue = node.cue && (
    <div className="memoryCue">
      <b>Agent 助记线索</b>
      <MathText text={node.cue} />
    </div>
  );
  return (
    <article className="knowledgeDetail">
      <div className="readingTitle">
        <h3>
          <BookOpen size={16} />
          {title}
        </h3>
        {origin && <span className="summaryOrigin">{origin}</span>}
        <button onClick={() => reader.current?.showModal()}>
          <Maximize2 size={14} />
          展开阅读
        </button>
      </div>
      <div className="readingPreview">
        {formula}
        {preview}
        {cue}
      </div>
      <div className="readingTools">
        <button onClick={() => local.current?.showModal()}>
          <Sparkles size={14} />
          生成解释
        </button>
        <button onClick={() => web.current?.showModal()}>
          <Globe size={14} />
          联网补全
        </button>
      </div>
      <dialog className="knowledgeDialog" ref={reader} aria-label={title}>
        <div className="dialogTitle">
          <b>{title}</b>
          <button aria-label="关闭" onClick={() => reader.current?.close()}>
            <X size={19} />
          </button>
        </div>
        <h2>{node.title}</h2>
        {origin && <span className="summaryOrigin">{origin}</span>}
        {formula}
        {summary}
        {cue}
        {node.formula && (
          <>
            <h3>公式原文</h3>
            <code className="knowledgeRawFormula">{node.formula}</code>
            {!!node.symbols?.length && (
              <p className="formulaSymbols">
                包含符号{" "}
                {node.symbols.map((symbol) => (
                  <code key={symbol}>{symbol}</code>
                ))}
              </p>
            )}
            {!node.external && (
              <small>请核对课件原文，排版有误时可在原页编辑公式。</small>
            )}
          </>
        )}
        {[node.externalSource, node.external].map(
          (source, i) =>
            source && (
              <p className="externalConceptSource" key={i}>
                已确认的联网来源 ·{" "}
                <a href={source.url} target="_blank" rel="noreferrer">
                  {source.provider}
                </a>
              </p>
            ),
        )}
      </dialog>
      <dialog className="knowledgeDialog" ref={local} aria-label="生成解释">
        <div className="dialogTitle">
          <b>生成解释</b>
          <button aria-label="关闭" onClick={() => local.current?.close()}>
            <X size={19} />
          </button>
        </div>
        <h2>{node.title}</h2>
        {explain}
        {summary}
      </dialog>
      <dialog className="knowledgeDialog" ref={web} aria-label="联网补全">
        <div className="dialogTitle">
          <b>联网补全</b>
          <button aria-label="关闭" onClick={() => web.current?.close()}>
            <X size={19} />
          </button>
        </div>
        <h2>{node.title}</h2>
        {repair}
      </dialog>
    </article>
  );
}
