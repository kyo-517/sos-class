import test from "node:test";
import assert from "node:assert/strict";
import {
  layoutFlow,
  parsePaper,
  solutionSteps,
  worksheetAnswer,
  matchingCells,
} from "../src/paperFormat.ts";

const table = "|批次|初值|余量|\n|---|---|---|\n|甲|5|___|\n|乙|___|___|";
const answer = "|批次|初值|余量|\n|---|---|---|\n|甲|5|3|\n|乙|3|1|";

test("draft cells round trip with table context, code and literal separators", () => {
  const prompt = table + "\n\n" + table;
  const blocks = parsePaper(prompt);
  assert.equal(blocks[1].rows[0][2].blank, 3);
  const values = ["x|y", "2", "", "3"];
  const out = worksheetAnswer(prompt, values, "计算过程");
  assert.deepEqual(
    parsePaper(out).map((b) => b.kind),
    ["table", "table", "text"],
  );
  assert.match(out, /未填/);
  assert.ok(out.includes("x\\|y"));
  assert.equal(worksheetAnswer(prompt, [], ""), "");
  assert.equal(
    parsePaper(table.replace("5", "$|x|$"))[0].rows[0][1].text,
    "$|x|$",
  );
  assert.equal(parsePaper(table.replace("5", "3|4"))[0].kind, "text");
});

test("self-check pairs only corresponding rows and columns without grading", () => {
  const [prompt] = parsePaper(table);
  const [solution] = parsePaper(answer);
  const values = ["3", "4", " 1 "];
  assert.deepEqual(matchingCells(solution, [prompt], values), [
    [undefined, undefined, "3"],
    [undefined, "4", "1"],
  ]);
  assert.equal(matchingCells(solution, [prompt, prompt], values), undefined);
  for (const other of [
    answer.replace("余量", "总数"),
    answer.replace("乙", "丙"),
  ]) {
    assert.equal(
      matchingCells(parsePaper(other)[0], [prompt], values),
      undefined,
    );
  }
});

test("steps reveal independently and plain papers remain plain", () => {
  const text = "### 准备\n\n先看题\n\n### 计算\n\n" + table;
  assert.equal(solutionSteps(text).length, 2);
  assert.ok(!solutionSteps(text)[0].includes("计算"));
  assert.deepEqual(solutionSteps("原有解答"), []);
  assert.equal(parsePaper("```text\n  <span>\n```")[0].text, "  <span>");
});

test("diagrams share vertices, deduplicate edges and separate inbound arrows", () => {
  const f = layoutFlow(["甲 → 乙 → 丁", "甲 → 丙 → 丁"]);
  assert.equal(f.boxes.length, 4);
  assert.equal(f.edges.length, 4);
  assert.equal(
    new Set(f.edges.map((e) => e.split(" ").slice(-2).join(" "))).size,
    4,
  );
  const g = layoutFlow(["甲 → 乙 → 丁", "甲 → 乙 → 戊", "甲 → · → 己"]);
  assert.equal(g.boxes.length, 5);
  assert.equal(g.edges.length, 4);
  assert.deepEqual(g.edgePaths, [[0, 1], [0], [1], [2]]);
  assert.ok(g.edges.every((d) => !d.includes("NaN")));
  assert.equal(layoutFlow(["a → b", "c → d", "a → e"]), undefined);
  assert.equal(layoutFlow(["a → ·"]), undefined);
  assert.equal(layoutFlow(Array(100).fill("甲 → 乙")), undefined);
});
