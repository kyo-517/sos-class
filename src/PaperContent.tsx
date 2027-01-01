import { useId, useState } from "react";
import { MathText } from "./MathFormula";
import {
  type layoutFlow,
  matchingCells,
  parsePaper,
  solutionSteps,
  type WorksheetTable,
} from "./paperFormat";
import "./paperContent.css";

export type TableDraft = {
  cells: string[];
  edit: (index: number, value: string) => void;
};

function Inline({ text }: { text: string }) {
  return (
    <>
      {text.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
        i % 2 ? (
          <em key={i}>
            <MathText text={part.slice(2, -2)} />
          </em>
        ) : (
          <MathText key={i} text={part} />
        ),
      )}
    </>
  );
}

type Comparison = { sheets: WorksheetTable[]; cells: string[] };

function PaperTable({
  compare,
  table,
  draft,
}: {
  table: WorksheetTable;
  draft?: TableDraft;
  compare?: Comparison;
}) {
  const { head, rows } = table;
  const paired = compare && matchingCells(table, compare.sheets, compare.cells);
  return (
    <div className="sheetScroll">
      <table
        className={
          rows.every((row) => row[0].blank === undefined)
            ? "rowKeys"
            : undefined
        }
      >
        <thead>
          <tr>
            {head.map((c, i) => (
              <th scope="col" key={i}>
                <Inline text={c} />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, r) => (
            <tr key={r}>
              {row.map(({ text, blank }, j) => {
                if (blank !== undefined && draft) {
                  const first =
                    row[0].blank === undefined
                      ? row[0].text
                      : "第 " + (r + 1) + " 行";
                  const label = first + " · " + head[j];
                  return (
                    <td className="cellBox" key={j}>
                      <input
                        size={4}
                        aria-label={label}
                        title={draft.cells[blank] || label}
                        value={draft.cells[blank] || ""}
                        placeholder="填入"
                        autoComplete="off"
                        spellCheck={false}
                        onChange={(e) =>
                          draft.edit(blank, e.currentTarget.value)
                        }
                      />
                    </td>
                  );
                }
                const Tag = j === 0 && blank === undefined ? "th" : "td";
                return (
                  <Tag key={j} scope={Tag === "th" ? "row" : undefined}>
                    <Inline text={text.replace(/\\\|/g, "|")} />
                    {paired?.[r][j] && (
                      <span className="myCell">你填的 {paired[r][j]}</span>
                    )}
                  </Tag>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function PaperContent({
  compare,
  text,
  draft,
}: {
  text: string;
  draft?: TableDraft;
  compare?: Comparison;
}) {
  const id = useId().replace(/[^a-z0-9_-]/gi, "");
  return (
    <div className="paperContent">
      {parsePaper(text).map((block, i) => {
        switch (block.kind) {
          case "table":
            return (
              <PaperTable
                key={i}
                table={block}
                draft={draft}
                compare={compare}
              />
            );
          case "code":
            return (
              <pre key={i}>
                <code>{block.text}</code>
              </pre>
            );
          case "heading":
            return (
              <h4 key={i}>
                <Inline text={block.text} />
              </h4>
            );
          case "list":
            return (
              <ul key={i}>
                {block.items.map((t, j) => (
                  <li key={j}>
                    <Inline text={t} />
                  </li>
                ))}
              </ul>
            );
          case "flow":
            return (
              <FlowFigure
                key={i}
                flow={block.flow}
                label={block.label}
                marker={id + "arrow" + i}
              />
            );
          default:
            return (
              <p key={i}>
                <Inline text={block.text} />
              </p>
            );
        }
      })}
    </div>
  );
}

export function PaperSolution({
  text,
  limit,
  compare,
}: {
  compare?: Comparison;
  text: string;
  limit?: number;
}) {
  const steps = solutionSteps(text);
  if (!steps.length) return <PaperContent text={text} />;
  return (
    <div className="paperSteps">
      {steps.slice(0, limit).map((s, i) => (
        <section key={i} className="paperStep">
          <PaperContent text={s} compare={compare} />
        </section>
      ))}
    </div>
  );
}

function FlowFigure({
  flow,
  label,
  marker,
}: {
  flow: NonNullable<ReturnType<typeof layoutFlow>>;
  label: string;
  marker: string;
}) {
  const { boxes, edges, edgePaths, width, height } = flow;
  const interactive = flow.pathCount > 1;
  const [selected, select] = useState(-1);
  const active = boxes[selected];
  const toggle = (i: number) => select(selected === i ? -1 : i);
  return (
    <figure className="flowFigure">
      <div className="sheetScroll paperFlow">
        <svg
          role={interactive ? "group" : "img"}
          aria-label={label}
          viewBox={"0 0 " + width + " " + height}
          style={{ width, minWidth: width * 0.79, maxWidth: "100%" }}
        >
          <defs>
            <marker
              id={marker}
              markerWidth="7"
              markerHeight="7"
              refX="6"
              refY="3.5"
              orient="auto"
            >
              <path fill="#5974a6" d="M0 0 L7 3.5 L0 7 z" />
            </marker>
          </defs>
          {edges.map((d, k) => (
            <path
              key={d}
              opacity={
                !active ||
                edgePaths[k].some((n) => active.first <= n && n <= active.last)
                  ? 1
                  : 0.16
              }
              d={d}
              markerEnd={"url(#" + marker + ")"}
              stroke="#5974a6"
              strokeWidth="1.6"
              fill="none"
            />
          ))}
          {boxes.map((b, j) => (
            <g
              key={j}
              opacity={
                !active || (b.first <= active.last && b.last >= active.first)
                  ? 1
                  : 0.36
              }
              {...(interactive
                ? {
                    role: "button",
                    tabIndex: 0,
                    "aria-label": b.lines.join("，"),
                    "aria-pressed": selected === j,
                    onClick: () => toggle(j),
                    onKeyDown: (e: React.KeyboardEvent<SVGGElement>) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        toggle(j);
                      }
                      if (e.key === "Escape") select(-1);
                    },
                  }
                : {})}
              transform={"translate(" + b.x + " " + (b.y - b.height / 2) + ")"}
              className={"level" + (b.col % 3)}
            >
              <rect width={b.width} height={b.height} rx="8" />
              {b.lines.map((line, k) => (
                <text
                  key={k}
                  x={b.width / 2}
                  y={23 + k * 21}
                  textAnchor="middle"
                >
                  {line}
                </text>
              ))}
            </g>
          ))}
        </svg>
      </div>
      {interactive && (
        <figcaption>
          {active ? (
            <button onClick={() => select(-1)}>显示全部路径</button>
          ) : (
            "点选方框，单独看经过它的路径"
          )}
        </figcaption>
      )}
    </figure>
  );
}
