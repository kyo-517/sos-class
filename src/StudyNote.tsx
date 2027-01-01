import { tableCells as cells } from "./paperFormat";
import { omitted, role } from "./exam";
import { MathText } from "./MathFormula";
import { useStudy } from "./main";
import type { Item, State, Doc } from "./core";
import "./studyNote.css";

// Imported Markdown is data. Only resolve unambiguous sibling notes in this
// workspace. Neither external URLs nor file paths become navigable elements.
function NoteText({ text }: { text: string }) {
  const a = useStudy();
  return (
    <>
      {text.split(/(\[[^\]\n]+\]\([^\n)]*\))/g).map((part, i) => {
        const link = part.match(/^\[([^\]]+)\]\(([^)]*)\)$/);
        if (!link) return <MathText key={i} text={part} />;
        const docs = a.docs.filter(
          (d) =>
            d.ext === "md" && d.name + ".md" === link[2].replace(/^\.\//, ""),
        );
        return docs.length === 1 ? (
          <button key={i} onClick={() => a.open(docs[0], 0)}>
            {link[1]}
          </button>
        ) : (
          <span key={i} title="本课程未找到这份资料">
            {link[1]}
          </span>
        );
      })}
    </>
  );
}

export function noteRange(d: Doc, index: number, state: State) {
  // The legacy importer splits long sections at a character limit, even
  // inside a table or equation. Stitch the continuation for display only.
  if (d.ext !== "md") return { from: index, to: index };
  const text = (i: number) =>
    state.marks[d.id + ":" + i]?.ocr ?? d.pages[i].text;
  const split = (i: number) =>
    text(i).length >= 1740 &&
    text(i).length <= 1800 &&
    !state.marks[d.id + ":" + i]?.ocr &&
    !state.marks[d.id + ":" + (i + 1)]?.ocr &&
    !omitted(state, d, i) &&
    !omitted(state, d, i + 1) &&
    role(d, state) !== "仅阅读" &&
    ((text(i).match(/\$/g)?.length || 0) % 2 === 1 ||
      /(?:^|\n)\|[^\n]+[^|]$/.test(text(i)));
  let from = index,
    to = index;
  while (from > 0 && split(from - 1)) from--;
  while (to + 1 < d.pages.length && split(to)) to++;
  return { from, to };
}

export function noteTitle(d: Doc, i: number, state: State) {
  const { from } = noteRange(d, i, state);
  return (
    state.marks[d.id + ":" + i]?.title ||
    d.pages[from].title + (from === i ? "" : "（续）")
  );
}

export function StudyNote({ x }: { x: Item }) {
  const a = useStudy();
  const { from, to } = noteRange(x.d, x.i, a.state);
  const merged = x.d.pages
    .slice(from, to + 1)
    .map((p, i) => a.state.marks[x.d.id + ":" + (from + i)]?.ocr ?? p.text)
    .join("");
  const first = merged.indexOf("\n");
  const title = first < 0 ? merged : merged.slice(0, first);
  const body = first < 0 ? "" : merged.slice(first + 1).trim();
  return (
    <article className="studyNote">
      <small>
        {x.d.name}
        {to !== from ? " · 第 " + (from + 1) + "–" + (to + 1) + " 节" : ""}
      </small>
      <h1>
        <MathText text={title} />
      </h1>
      {body.split(/\n\s*\n/).map((block, i) => {
        const lines = block.trim().split("\n");
        if (
          lines.length >= 2 &&
          lines.every((l) => /^\s*\|.*\|\s*$/.test(l)) &&
          /^[\s:|-]+$/.test(lines[1])
        ) {
          const head = cells(lines[0]);
          return (
            <div className="noteTable" key={i}>
              <table>
                <thead>
                  <tr>
                    {head.map((c, j) => (
                      <th key={j}>
                        <NoteText text={c} />
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {lines.slice(2).map((l, j) => (
                    <tr key={j}>
                      {cells(l).map((c, k) => (
                        <td key={k}>
                          <NoteText text={c} />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }
        return (
          <p key={i}>
            <NoteText text={block.replace(/^- /gm, "• ")} />
          </p>
        );
      })}
    </article>
  );
}
