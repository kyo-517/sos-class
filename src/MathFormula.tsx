import katex from "katex";
import "katex/dist/katex.min.css";
import { formulaToLatex } from "./formula";

export function MathFormula({
  source,
  block = false,
  delimited = false,
}: {
  source: string;
  block?: boolean;
  delimited?: boolean;
}) {
  const result = formulaToLatex(source, delimited);
  if (result.safe) {
    try {
      const html = katex.renderToString(result.tex, {
        displayMode: block,
        throwOnError: true,
        strict: "ignore",
        trust: false,
        maxExpand: 500,
        output: "html",
      });
      return (
        <span
          className={"mathFormula " + (block ? "block" : "inline")}
          title={result.converted ? "由课件原文转换；可对照原页核对" : source}
          dangerouslySetInnerHTML={{ __html: html }}
        />
      );
    } catch {
      // Malformed OCR should remain readable and editable instead of showing a
      // large red KaTeX error in the middle of a review page.
    }
  }
  return (
    <code className="mathFallback" title="公式暂无法排版，可在复习卡片中校正">
      {source}
    </code>
  );
}

export function MathText({ text }: { text?: string }) {
  if (!text) return null;
  const parts = text.split(
    /(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\(.+?\\\)|\$[^$\n]+?\$)/g,
  );
  return (
    <>
      {parts.map((part, i) => {
        if (!(i % 2)) return <span key={i}>{part}</span>;
        const display = part.startsWith("$$") || part.startsWith("\\[");
        const n = display || part.startsWith("\\") ? 2 : 1;
        return (
          <MathFormula
            key={i}
            source={part.slice(n, -n)}
            block={display}
            delimited
          />
        );
      })}
    </>
  );
}

export function MathParagraphs({
  text,
  className = "",
}: {
  text?: string;
  className?: string;
}) {
  const blocks = String(text || "")
    .trim()
    .split(/\r?\n\s*\r?\n+/)
    .map((block) => block.trim())
    .filter(Boolean);
  if (!blocks.length) return null;
  return (
    <div className={"mathParagraphs " + className}>
      {blocks.map((block, index) => (
        <p key={index + block.slice(0, 24)}>
          <MathText text={block} />
        </p>
      ))}
    </div>
  );
}
