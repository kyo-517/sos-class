import test from "node:test";
import assert from "node:assert/strict";
import { concept, parse } from "../server/agent.js";
import { applyText } from "../server/scan.js";
import { mergePdfText, needsOcr } from "../src/pdfOcr.ts";
import { studyCardPrompt } from "../src/studyCardParser.ts";

// The same bitmap can be a tiny logo or a full-width screenshot.
function pdfWithImage(size) {
  const stream =
    "BT /F 12 Tf 10 15 Td (ICA) Tj ET\n" +
    (size ? `q ${size} 0 0 ${size} 10 30 cm /Im Do Q\n` : "");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Resources << /Font << /F 4 0 R >> /XObject << /Im 5 0 R >> >> /Contents 6 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Type /XObject /Subtype /Image /Width 2 /Height 2 /ColorSpace /DeviceGray /BitsPerComponent 8 /Length 4 >>\nstream\n1234\nendstream",
    `<< /Length ${stream.length} >>\nstream\n${stream}endstream`,
  ];
  return buildPdf(objects);
}

function buildPdf(objects) {
  let pdf = "%PDF-1.4\n";
  const rows = ["0000000000 65535 f "];
  for (const [i, obj] of objects.entries()) {
    rows.push(String(pdf.length).padStart(10, "0") + " 00000 n ");
    pdf += `${i + 1} 0 obj\n${obj}\nendobj\n`;
  }
  return Buffer.from(
    pdf +
      `xref\n0 ${rows.length}\n${rows.join("\n")}\ntrailer\n<< /Size ${rows.length} /Root 1 0 R >>\nstartxref\n${pdf.length}\n%%EOF\n`,
  );
}

test("PDF.js loads the bundled Chinese CMap from the local resource directory", async () => {
  // GB2312 bytes for 中文, without an embedded ToUnicode map.
  const stream = "BT /F 12 Tf 10 50 Td <D6D0CEC4> Tj ET\n";
  const pdf = buildPdf([
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Resources << /Font << /F 4 0 R >> >> /Contents 6 0 R >>",
    "<< /Type /Font /Subtype /Type0 /BaseFont /STSong-Light /Encoding /GB-EUC-H /DescendantFonts [5 0 R] >>",
    "<< /Type /Font /Subtype /CIDFontType0 /BaseFont /STSong-Light /CIDSystemInfo << /Registry (Adobe) /Ordering (GB1) /Supplement 0 >> >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}endstream`,
  ]);
  const [page] = await parse(pdf, "pdf");
  assert.equal(page.text, "中文");
});

test("a selectable heading does not suppress OCR of a large image", async () => {
  for (const size of [0, 8, 65]) {
    const [page] = await parse(pdfWithImage(size), "pdf");
    assert.equal(page.text, "ICA");
    assert.equal(needsOcr(page), size === 65);
  }
  assert.equal(needsOcr({ text: " " }), true);
  assert.equal(needsOcr({ text: "", ocrDone: true }), false);
});

test("merge restores PDF spelling, missing lines and formulas in study card evidence", () => {
  const native =
    "lecture.md 2025-12-26\n45 / 48\nICA 独立成分分析\n经典问题：鸡尾酒会问题";
  const doc = {
    pages: [
      {
        ...concept(native),
        imageHeavy: true,
        bookmarks: [{ title: "降维", depth: 0 }],
      },
    ],
  };
  const text =
    "lecture.md\n2025-12-26\n自编码器\n编码器和解码器\n$z=f(Wx+b)$\nICA独立成分分析\n45/48";
  applyText(doc, { index: 0, text, at: 123 });
  const page = doc.pages[0];
  assert.equal(needsOcr(page), false);
  assert.equal(page.ocrAt, 123);
  assert.equal(page.title, "自编码器");
  assert.equal(page.bookmarks[0].title, "降维");
  assert.deepEqual(page.formula, ["z=f(Wx+b)"]);
  assert.equal(page.text.match(/lecture.md/g).length, 1);
  assert.equal(page.text.match(/ICA/g).length, 1);
  const prompt = studyCardPrompt({ ...page, course: "机器学习", ocr: true });
  assert.match(prompt, /编码器和解码器/);
  assert.match(prompt, /ICA 独立成分分析/);
  assert.match(prompt, /经典问题：鸡尾酒会问题/);
  assert.match(prompt, /OCR/);
});

test("an empty or redundant OCR read keeps the original page", () => {
  const page = { ...concept("标题\n原文"), imageHeavy: true };
  assert.equal(mergePdfText(page.text, "标 题"), page.text);
  const doc = { pages: [page] };
  applyText(doc, { index: 0, text: "  ", at: 123 });
  assert.deepEqual(doc.pages[0], { ...page, ocrDone: true });
});
