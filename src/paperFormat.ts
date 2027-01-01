// Only recognize self-contained blocks. Unrecognized content stays plain text.
export function tableCells(line: string) {
  const columns = [""];
  for (const part of line
    .trim()
    .slice(1, -1)
    .split(/(\$[^$\n]+\$|\\\||\|)/g)) {
    if (part === "|") columns.push("");
    else columns[columns.length - 1] += part;
  }
  return columns.map((c) => c.trim());
}

export type WorksheetTable = {
  head: string[];
  rows: { text: string; blank?: number }[][];
};

export function parsePaper(text: string) {
  let count = 0;
  return text
    .trim()
    .split(/\r?\n\s*\r?\n/)
    .map((part) => {
      const lines = part.trim().split(/\r?\n/);
      if (lines.length >= 3 && lines.every((s) => /^\s*\|.*\|\s*$/.test(s))) {
        const [head, rule, ...rows] = lines.map(tableCells);
        if (
          rule.every((s) => /^:?-{3,}:?$/.test(s)) &&
          [rule, ...rows].every((row) => row.length === head.length)
        ) {
          return {
            kind: "table" as const,
            head,
            rows: rows.map((r) =>
              r.map((text) =>
                text === "___" ? { text, blank: count++ } : { text },
              ),
            ),
          };
        }
      }
      if (
        /^```\w*$/.test(lines[0]) &&
        lines.at(-1) === "```" &&
        lines.length >= 3
      ) {
        const body = lines.slice(1, -1);
        if (lines[0] === "```flow") {
          const flow = layoutFlow(body);
          if (flow)
            return { kind: "flow" as const, flow, label: body.join("。") };
        }
        return { kind: "code" as const, text: body.join("\n") };
      }
      if (lines[0].startsWith("### ") && lines.length === 1)
        return { kind: "heading" as const, text: part.trim().slice(4) };
      if (lines.every((l) => l.startsWith("- ")))
        return { kind: "list" as const, items: lines.map((l) => l.slice(2)) };
      return { kind: "text" as const, text: part };
    });
}

// Only show paired answers where the column definitions and row keys agree.
export function matchingCells(
  table: WorksheetTable,
  sheets: WorksheetTable[],
  cells: string[],
) {
  const matches = sheets.filter(
    (t) =>
      t.head.length === table.head.length &&
      t.head.every((h, i) => h === table.head[i]) &&
      t.rows.length === table.rows.length &&
      t.rows.every(
        (row, i) =>
          row[0].blank !== undefined || row[0].text === table.rows[i][0].text,
      ),
  );
  if (matches.length !== 1) return;
  return matches[0].rows.map((row) =>
    row.map((c) =>
      c.blank === undefined ? undefined : cells[c.blank]?.trim(),
    ),
  );
}

export function solutionSteps(text: string) {
  return text.startsWith("### ") ? text.split(/\n\s*\n(?=### )/) : [];
}

// Keep answers readable in plain-text exports, including row and column labels.
export function worksheetAnswer(
  question: string,
  cells: string[],
  notes: string,
) {
  const out: string[] = [];
  for (const block of parsePaper(question)) {
    if (
      block.kind !== "table" ||
      !block.rows.some((row) =>
        row.some((c) => c.blank !== undefined && cells[c.blank]?.trim()),
      )
    )
      continue;
    const line = (row: string[]) => "|" + row.join("|") + "|";
    out.push(
      [
        line(block.head),
        line(block.head.map(() => "---")),
        ...block.rows.map((row) =>
          line(
            row.map((c) =>
              c.blank === undefined
                ? c.text
                : cells[c.blank]?.trim().replace(/\|/g, "\\|") || "未填",
            ),
          ),
        ),
      ].join("\n"),
    );
  }
  return [...out, notes.trim()].filter(Boolean).join("\n\n");
}

// Each line describes one left-to-right path. Merge identical labels only
// in the same column. A dot routes a longer edge across an empty column.
export function layoutFlow(lines: string[]) {
  if (!lines.length || lines.length > 16) return;
  const paths = lines.map((line) => line.split(" → ").map((s) => s.trim()));
  const cols = Math.max(...paths.map((p) => p.length));
  if (
    cols > 7 ||
    paths.some(
      (row) =>
        row.length < 2 ||
        row[0] === "·" ||
        row.at(-1) === "·" ||
        row.some((s) => !s || s.length > 100),
    )
  )
    return;
  type Box = {
    x: number;
    y: number;
    width: number;
    height: number;
    lines: string[];
    first: number;
    last: number;
    col: number;
  };
  const boxes: Box[] = [];
  const widths = Array<number>(cols).fill(72);
  const columns = widths.map(() => new Map<string, Box>());
  const rows = paths.map((path, i) =>
    path.map((s, col) => {
      if (s === "·") return;
      const seen = columns[col].get(s);
      if (seen) {
        seen.last = i;
        return seen;
      }
      const lines = s.split(" / ");
      const width = Math.max(
        ...lines.map((l) =>
          Array.from(l).reduce((n, c) => n + (/[ -~]/.test(c) ? 8 : 14.5), 20),
        ),
      );
      widths[col] = Math.max(widths[col], Math.ceil(width));
      const box = {
        x: 0,
        y: 0,
        width: 0,
        height: lines.length * 21 + 16,
        lines,
        first: i,
        last: i,
        col,
      };
      boxes.push(box);
      columns[col].set(s, box);
      return box;
    }),
  );
  // Reject crossing groups instead of painting one label on top of another.
  for (const b of boxes)
    for (let r = b.first; r <= b.last; r++) if (rows[r][b.col] !== b) return;
  const gap = 34;
  const pitch = Math.max(
    ...boxes.map((b) => Math.ceil((b.height + 12) / (b.last - b.first + 1))),
  );
  const xs = widths.map((_, i) =>
    widths.slice(0, i).reduce((sum, w) => sum + w + gap, 2),
  );
  for (const b of boxes) {
    b.width = widths[b.col];
    b.x = xs[b.col];
    b.y = ((b.first + b.last + 1) * pitch) / 2;
  }
  // Space the arrowheads apart when multiple paths enter the same box.
  const links = new Map<
    string,
    { a: Box; b: Box; row: number; paths: number[] }
  >();
  for (const [i, row] of rows.entries()) {
    const ends = row.filter((b): b is Box => !!b);
    for (let j = 1; j < ends.length; j++) {
      const a = ends[j - 1],
        b = ends[j];
      const key = [a.col, a.first, b.col, b.first].join("-");
      const link = links.get(key);
      if (link) link.paths.push(i);
      else links.set(key, { a, b, row: i, paths: [i] });
    }
  }
  const connections = [...links.values()];
  function port(box: Box, side: "a" | "b", row: number) {
    const other = connections.filter((e) => e[side] === box);
    const pos = other.findIndex((e) => e.row === row);
    return (
      box.y +
      (pos - (other.length - 1) / 2) * Math.min(18, box.height / other.length)
    );
  }
  const edges = connections.map(({ a, b, row }) => {
    const left = a.x + a.width,
      right = b.x - 3,
      y1 = port(a, "a", row),
      y2 = port(b, "b", row);
    const curve = (x: number, y: number, mid: number, end: number) =>
      ` C${mid} ${y} ${mid} ${end} ${x} ${end}`;
    const start = `M${left} ${y1}`;
    if (b.col === a.col + 1)
      return start + curve(right, y1, left + gap / 2, y2);
    const via = (row + 0.5) * pitch;
    return (
      start +
      curve(left + gap, y1, left + gap / 2, via) +
      ` H${b.x - gap}` +
      curve(right, via, b.x - gap / 2, y2)
    );
  });
  return {
    boxes,
    edges,
    edgePaths: connections.map((e) => e.paths),
    pathCount: rows.length,
    width: xs[cols - 1] + widths[cols - 1] + 2,
    height: pitch * paths.length,
  };
}
