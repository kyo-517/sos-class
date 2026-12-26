import type { Page } from "./core.ts";

export function needsOcr(page: Page) {
  return !page.ocrDone && (!page.text.trim() || !!page.imageHeavy);
}

const key = (line: string) => line.normalize("NFKC").replace(/\s/g, "");

// Vision reads the whole rendered page, including selectable text. Keep its
// reading order but use exact PDF spelling and retain lines Vision missed.
export function mergePdfText(native: string, recognized: string) {
  if (!recognized.trim()) return native;
  if (!native.trim()) return recognized.trim();
  const lines = native.split("\n").filter((line) => line.trim());
  const originals = new Map(lines.map((line) => [key(line), line]));
  const seen = new Set<string>();
  const merged: string[] = [];
  let added = false;
  const rows = recognized.trim().split("\n");
  for (let i = 0; i < rows.length; i++) {
    const line = rows[i];
    let id = key(line);
    if (!id) continue;
    // A header or a two-column row can be split into separate OCR lines.
    if (!originals.has(id) && i + 1 < rows.length) {
      const pair = id + key(rows[i + 1]);
      if (originals.has(pair)) {
        id = pair;
        i++;
      }
    }
    const exact = originals.get(id);
    if (exact) {
      if (!seen.has(id)) merged.push(exact);
      seen.add(id);
    } else {
      merged.push(line);
      added = true;
    }
  }
  if (!added) return native;
  return [...merged, ...lines.filter((line) => !seen.has(key(line)))].join(
    "\n",
  );
}

// Printed documents often start with a filename and date instead of a heading.
export function pdfTitle(text: string) {
  return text
    .split("\n")
    .map((line) => line.trim())
    .find(
      (line) =>
        line &&
        !/^(?:.+\.(?:md|pdf|docx?)\s*)?(?:\d{4}[-/]\d{1,2}[-/]\d{1,2})?$|^\d+\s*\/\s*\d+$/i.test(
          line,
        ),
    )
    ?.split(/[。！？：:]/)[0]
    .slice(0, 52);
}
