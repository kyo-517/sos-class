import path from "node:path";
import fs from "node:fs";
import { createWorker } from "tesseract.js";
const worker = await createWorker(["chi_sim", "eng"], 1, {
  langPath: path.resolve("runtime/ocr"),
  cacheMethod: "none",
});
async function scanBook(file, pages) {
  const { createCanvas } = await import("@napi-rs/canvas");
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const root = path.resolve("node_modules/pdfjs-dist");
  const job = getDocument({
    data: new Uint8Array(fs.readFileSync(file)),
    cMapUrl: path.join(root, "cmaps/"),
    cMapPacked: true,
    standardFontDataUrl: path.join(root, "standard_fonts/"),
    verbosity: 0,
  });
  const pdf = await job.promise;
  for (const index of pages.map(Number)) {
    const page = await pdf.getPage(index + 1);
    const size = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({
      scale: Math.min(1400 / size.width, 1850 / size.height),
    });
    const canvas = createCanvas(
      Math.ceil(viewport.width),
      Math.ceil(viewport.height),
    );
    await page.render({ canvasContext: canvas.getContext("2d"), viewport })
      .promise;
    const { data } = await worker.recognize(canvas.toBuffer("image/png"));
    console.log(JSON.stringify({ index, text: data.text }));
    page.cleanup();
  }
  await job.destroy();
}
try {
  if (process.argv.length > 2)
    await scanBook(process.argv[2], process.argv.slice(3));
  else {
    const chunks = [];
    for await (const b of process.stdin) chunks.push(b);
    console.log((await worker.recognize(Buffer.concat(chunks))).data.text);
  }
} finally {
  await worker.terminate();
}
