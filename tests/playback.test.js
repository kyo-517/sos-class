import assert from "node:assert/strict";
import test from "node:test";
import {
  nextSpeed,
  playbackKey,
  seekTime,
  speeds,
} from "../src/playbackKeys.ts";

test("the playback keys distinguish seeking, paging and fullscreen", () => {
  for (const [key, action] of [
    [" ", "toggle"],
    ["K", "toggle"],
    ["j", "back"],
    ["l", "forward"],
    ["[", "slower"],
    ["]", "faster"],
    ["<", "slower"],
    [">", "faster"],
    ["f", "fullscreen"],
    ["Escape", "exit"],
    ["m", "mute"],
    ["ArrowLeft", "previous"],
    ["ArrowRight", "next"],
  ]) {
    assert.equal(playbackKey({ key, shiftKey: "<>".includes(key) }), action);
  }
  assert.equal(playbackKey({ key: "Enter" }), undefined);
  const target = { hasAttribute: (name) => name === "data-play-surface" };
  assert.equal(playbackKey({ key: "Enter", target }), "toggle");
});

test("typing, IME, dialogs and modified shortcuts keep keyboard control", () => {
  for (const prop of [
    "defaultPrevented",
    "isComposing",
    "altKey",
    "metaKey",
    "ctrlKey",
    "shiftKey",
  ]) {
    assert.equal(playbackKey({ key: " ", [prop]: true }), undefined);
  }
  for (const field of [
    "textarea",
    "select",
    "[contenteditable]",
    "[role=dialog]",
    "#assistant",
  ]) {
    const target = {
      closest: (selector) => selector.split(", ").includes(field),
    };
    for (const key of [" ", "k", "f", "]", "ArrowLeft"]) {
      assert.equal(playbackKey({ key, target }), undefined);
    }
  }
});

test("space respects focused buttons and arrow keys belong to the active slider", () => {
  const button = {
    closest: (selector) => selector.split(", ").includes("button"),
  };
  const slider = { closest: (selector) => selector === "input" };
  assert.equal(playbackKey({ target: button, key: " " }), undefined);
  assert.equal(playbackKey({ target: button, key: "k" }), "toggle");
  assert.equal(playbackKey({ target: slider, key: "ArrowRight" }), undefined);
  assert.equal(playbackKey({ target: slider, key: " " }), "toggle");
});

test("speed steps clamp at both ends and accept intermediate saved rates", () => {
  assert.equal(nextSpeed(0.5, -1), 0.5);
  assert.equal(nextSpeed(3, 1), 3);
  assert.equal(nextSpeed(1.3, -1), 1.25);
  assert.equal(nextSpeed(1.3, 1), 1.5);
  for (const [i, rate] of speeds.slice(1).entries()) {
    assert.equal(nextSpeed(rate, -1), speeds[i]);
    assert.equal(nextSpeed(speeds[i], 1), rate);
  }
});

test("relative seeks retain milliseconds and stay within a short recording", () => {
  assert.equal(seekTime(3089, 10000, 20000), 13089);
  assert.equal(seekTime(9980, -10000, 20000), 0);
  assert.equal(seekTime(40, 10000, 5200), 5200);
  assert.equal(seekTime(0, 10000, 0), 0);
});
