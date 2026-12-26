import fs from "node:fs";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { mergePdfText, needsOcr, pdfTitle } from "../src/pdfOcr.ts";
import { concept } from "./agent.js";

export function applyText(doc, { index, text, at }) {
  if (!doc.pages[index] || typeof text !== "string") return;
  const original = doc.pages[index];
  const merged = mergePdfText(original.text, text);
  const page = merged !== original.text ? concept(merged, original.title) : {};
  if (page.text) {
    page.title = pdfTitle(merged) || original.title;
    page.ocrAt = at;
  }
  doc.pages[index] = { ...original, ...page, ocrDone: true };
}
export function restore(doc, file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    if (line)
      try {
        applyText(doc, JSON.parse(line));
      } catch {
        /* retry interrupted records */
      }
  }
}
let queue = Promise.resolve();
export function recognize(doc, file, index) {
  if (doc.scanning) return;
  const ids = doc.pages.flatMap((p, i) =>
    (index === undefined || index === i) && needsOcr(p) ? [String(i)] : [],
  );
  if (!ids.length) return;
  doc.scanning = true;
  doc.scanError = "";
  queue = queue.then(async () => {
    const native = fs.existsSync(".local/book");
    const proc = spawn(
      native ? ".local/book" : process.execPath,
      native ? [doc.file, ...ids] : ["server/ocr.js", doc.file, ...ids],
      {
        stdio: ["ignore", "pipe", "ignore"],
      },
    );
    const exit = new Promise((resolve) => {
      proc.once("error", () => resolve(-1));
      proc.once("close", resolve);
    });
    try {
      fs.appendFileSync(file, "\n", { mode: 0o600 });
      for await (const line of createInterface({ input: proc.stdout })) {
        const item = { ...JSON.parse(line), at: Date.now() };
        fs.appendFileSync(file, JSON.stringify(item) + "\n");
        applyText(doc, item);
      }
      if ((await exit) !== 0 || ids.some((i) => !doc.pages[i].ocrDone))
        throw Error();
    } catch {
      proc.kill();
      doc.scanError = "部分页面识别失败，请重试";
    } finally {
      doc.scanning = false;
    }
  });
  return queue;
}
