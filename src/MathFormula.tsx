import katex from "katex";
import "katex/dist/katex.min.css";
import { formulaToLatex } from "./formula";
import type { ClipboardEvent } from "react";

// KaTeX nests visual and accessible representations. A normal plain-text
// copy can duplicate symbols and scatter exponents onto separate lines.
export function copyMathSelection(event: ClipboardEvent<HTMLElement>) {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || selection.rangeCount !== 1 ||
      event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLInputElement)
    return;
  const range = selection.getRangeAt(0).cloneRange();
  if (!event.currentTarget.contains(range.commonAncestorContainer)) return;
  const formula = (node: Node) =>
    (node instanceof Element ? node : node.parentElement)?.closest("[data-tex]");
  const start = formula(range.startContainer);
  const end = formula(range.endContainer);
  if (start) range.setStartBefore(start);
  if (end) range.setEndAfter(end);
  const fragment = range.cloneContents();
  const math = fragment.querySelectorAll<HTMLElement>("[data-tex]");
  if (!math.length) return;
  math.forEach((node) => node.replaceWith(node.dataset.tex!));
  fragment.querySelectorAll("p, div, br").forEach((node) => node.after("\n"));
  event.clipboardData.setData("text/plain", fragment.textContent || "");
  event.preventDefault();
}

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
          data-tex={block ? "$$" + source + "$$" : "$" + source + "$"}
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
