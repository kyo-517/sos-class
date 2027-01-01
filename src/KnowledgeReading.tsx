import { useRef, useState, type ReactNode } from "react";
import { BookOpen, Maximize2, Sparkles, Globe, X } from "lucide-react";
import { MathText, MathFormula } from "./MathFormula";
import type { KnowledgeNode } from "./agent/types";

export function KnowledgeReading({
  node,
  explain,
  repair,
  source,
}: {
  node: KnowledgeNode;
  explain: ReactNode;
  repair: ReactNode;
  source?: ReactNode;
}) {
  const guide = node.guide;
  const [part, setPart] = useState("条件与用法");
  const reader = useRef<HTMLDialogElement>(null);
  const local = useRef<HTMLDialogElement>(null);
  const web = useRef<HTMLDialogElement>(null);
  const title = guide
    ? node.supplement
      ? "课外补充"
      : "复习讲解"
    : node.kind === "formula"
      ? "公式讲解"
      : "知识点讲解";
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
      <MathFormula source={node.formula} block delimited={!!guide} />
    </div>
  );
  const guideText = (full = false) =>
    guide && (
      <div className="guideText">
        {(full || part === "条件与用法") && (
          <>
            <p>
              <b>适用条件</b>
              <MathText text={guide.conditions} />
            </p>
            <p>
              <b>怎么用</b>
              <MathText text={guide.use} />
            </p>
          </>
        )}
        {(full || part === "例题") && (
          <>
            <p>
              <b>例题</b>
              <MathText text={guide.question} />
            </p>
            {full ? (
              <p>
                <b>解法</b>
                <MathText text={guide.solution} />
              </p>
            ) : (
              <details>
                <summary>查看解法</summary>
                <MathText text={guide.solution} />
              </details>
            )}
          </>
        )}
        {(full || part === "证明思路") && (
          <>
            <p>
              <b>目标</b>
              <MathText text={guide.proofTask} />
            </p>
            <p>
              <b>推导</b>
              <MathText text={guide.proof} />
            </p>
          </>
        )}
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
        {!guide && origin && <span className="summaryOrigin">{origin}</span>}
        <button onClick={() => reader.current?.showModal()}>
          <Maximize2 size={14} />
          展开阅读
        </button>
      </div>
      <div className={guide ? "guidePreview" : "readingPreview"}>
        {formula}
        {guide ? (
          <>
            <div className="guideTabs">
              {["条件与用法", "例题", "证明思路"].map((name) => (
                <button
                  key={name}
                  aria-pressed={part === name}
                  onClick={() => setPart(name)}
                >
                  {name}
                </button>
              ))}
            </div>
            {guideText()}
          </>
        ) : (
          <>
            {preview}
            {cue}
          </>
        )}
      </div>
      <div className="readingTools">
        {source}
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
        {formula}
        {guideText(true)}
        {origin && <span className="summaryOrigin">{origin}</span>}
        {(!guide || node.summaryOrigin === "model-rag") && summary}
        {cue}
        {node.formula && !guide && (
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
