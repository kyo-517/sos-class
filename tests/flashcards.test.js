import { test } from "node:test";
import assert from "node:assert/strict";
import { empty, review, wrong } from "../src/core.ts";
import {
  newRound,
  visitCard,
  advanceCard,
  rateCard,
  applyRating,
  canUndo,
  undoRating,
  intervalText,
} from "../src/flashcards.ts";

const card = (key, m = {}) => ({ key, m });
test("review labels use the actual due interval and reset after a miss", () => {
  let m = {};
  for (const days of [1, 3, 7, 14, 30, 30]) {
    m = review(m, true, 0);
    assert.equal(intervalText(m.due), days + " 天");
  }
  m = review(m, false, 0);
  assert.equal(intervalText(m.due), "10 分钟");
  assert.ok(wrong(card("a", m)));
  assert.equal(review(m, true, 0).due, 86400000);
});
test("navigation and skipping do not rate; a round returns to skipped cards and allows read-only review", () => {
  const first = newRound(["a", "b", "c"]);
  let round = advanceCard({ ...first, revealed: true });
  assert.equal(round.index, 1);
  assert.deepEqual(visitCard(round, 0), first);
  assert.equal(round.ratings.length, 0);
  round = advanceCard(round, rateCard(card("b"), true));
  assert.equal(round.index, 2);
  const back = visitCard(round, 1);
  assert.equal(back.revealed, true);
  assert.equal(advanceCard(back, rateCard(card("b"), false)), back);
  round = advanceCard(round, rateCard(card("c"), false));
  assert.equal(round.index, 0);
  round = advanceCard(round, rateCard(card("a"), true));
  assert.equal(round.index, 3);
  assert.equal(round.ratings.length, 3);
  assert.equal(advanceCard(visitCard(round, 0)).index, 3);
  assert.equal(newRound(["a", "b"], "b").index, 1);
});
test("undo restores fresh quota and wrong count without losing newer notes or unrelated events", () => {
  const rating = rateCard(card("a"), false, 123);
  const sameTime = rateCard(card("b"), true, 123);
  const graded = applyRating(applyRating(empty, rating), sameTime);
  const read = { type: "read", at: 130 };
  const edited = {
    ...graded,
    marks: { ...graded.marks, a: { ...graded.marks.a, note: "备注" } },
    events: [...graded.events, read],
  };
  assert.ok(wrong(card("a", edited.marks.a)));
  assert.equal(edited.events.filter((e) => e.fresh).length, 2);
  const undone = undoRating(edited, rating);
  assert.deepEqual(undone.marks.a, { note: "备注" });
  assert.deepEqual(undone.events, [sameTime.event, read]);
  assert.equal(undone.events.filter((e) => e.fresh).length, 1);
  assert.equal(canUndo(undone, rating), false);
  assert.deepEqual(undoRating(applyRating(empty, rating), rating), empty);
});
test("undoing a repeat preserves prior misses and cannot overwrite a subsequent review", () => {
  const m = review({}, false, 100);
  const state = { ...empty, marks: { k: m } };
  const first = rateCard(card("k", m), true, 200);
  const next = applyRating(state, first);
  assert.equal(first.event.fresh, false);
  assert.deepEqual(undoRating(next, first), state);
  const later = applyRating(
    next,
    rateCard(card("k", next.marks.k), false, 300),
  );
  assert.equal(undoRating(later, first), later);
});
