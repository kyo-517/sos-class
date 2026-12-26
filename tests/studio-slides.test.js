import assert from "node:assert/strict";
import test from "node:test";
import {
  displayedSlide,
  fitWindow,
  studioTimeline,
} from "../src/slideTimeline.ts";

const doc = {
  pages: [
    { title: "第一章", text: "第一章\n存储管理" },
    { title: "第二章", text: "第二章\n地址映射" },
    { title: "附录" },
  ],
};
const timeline = studioTimeline(
  [
    [20000, "later", 2, ""],
    [5000, "cover", null, "第 一 章 存储管理"],
    [30000, "end", 99, ""],
  ],
  doc,
  [[20000, 0, "", [], 1, ""]],
);

test("slides follow the latest valid frame on forward and backward seeks", () => {
  const frame = (t) => displayedSlide(timeline, t, { source: "frames" });
  assert.equal(frame(0).frame.id, "cover");
  assert.equal(frame(19999).page, 1);
  assert.equal(frame(20000).page, 2);
  assert.equal(frame(30000).page, undefined);
  assert.equal(frame(5000).index, 0);
  assert.equal(displayedSlide(timeline, 30000, { source: "pdf" }).page, 2);
});
test("browsing slides holds the selected page independently of the recording", () => {
  const manual = { source: "frames", index: 1 };
  for (const t of [7000, 32000]) {
    const view = displayedSlide(timeline, t, manual);
    assert.equal(view.manual, true);
    assert.equal(view.start, 20000);
    assert.equal(view.page, 2);
  }
  assert.equal(displayedSlide(timeline, 32000, { source: "frames" }).index, 2);
  assert.equal(
    displayedSlide(timeline, 32000, { source: "pdf", index: 2 }).start,
    undefined,
  );
});
test("do not infer ambiguous PDF pages, and handle PDF-only and screenshot-only lectures", () => {
  const duplicate = { pages: [doc.pages[0], doc.pages[0]] };
  assert.equal(
    studioTimeline([[0, "x", null, "第一章 存储管理"]], duplicate, []).frames[0]
      .page,
    undefined,
  );
  const pdf = studioTimeline([], doc, [[8000, 0, "", [], 2, ""]]);
  assert.equal(displayedSlide(pdf, 9000, { source: "frames" }).page, 2);
  const images = studioTimeline([[0, "only", null, ""]], undefined, []);
  assert.equal(
    displayedSlide(images, 0, { source: "pdf", index: 3 }).frame.id,
    "only",
  );
});
test("floating player stays inside viewport even when resized below minimum size", () => {
  const box = { width: 420, height: 320, left: 900, top: -50 };
  assert.deepEqual(fitWindow(box, 1000, 700), { ...box, left: 580, top: 0 });
  assert.deepEqual(fitWindow(box, 260, 230), {
    left: 0,
    top: 0,
    width: 260,
    height: 230,
  });
  assert.deepEqual(fitWindow({ ...box, width: 20, height: 10 }, 500, 500), {
    left: 180,
    top: 0,
    width: 320,
    height: 250,
  });
});
