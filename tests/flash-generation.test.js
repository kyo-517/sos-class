import test from "node:test";
import assert from "node:assert/strict";
import { generateFlashCards } from "../src/agent/flashGenerator.ts";

const first = "When the tank is full, the pressure valve opens.";
const wrapped = "The level changes with the number of active\noutlets";
const second = "If the inlet is closed then the supply stops.";
const broken = "ratio = 𝑥+𝑦\n𝑛+1";
const sources = [
  {
    key: "d:0",
    title: "调节阀",
    text: [first, wrapped, "• Test Equipment", broken].join("\n"),
  },
  { key: "d:2", title: "进水口", text: second },
];
const ranges = [{ docId: "d", from: 0, to: 3, label: "练习" }];
const row = (source, topic, question, quote = first) => ({
  source,
  topic,
  angle: "条件判断：避免混淆",
  quote,
  question,
  answer: "调节阀会开启。",
  reason: "液位达到额定值，满足触发条件。",
  hint: "先检查哪个变量？",
});
const valve = row(1, "触发条件", "液位刚好达到上限，调节阀会怎样？");
const inlet = {
  ...row(2, "进水口", "进水阀关闭，供水怎样变化？", second),
  answer: "停止供水。",
  reason: "关闭阀门后没有水流入。",
};
const run = (rows, count = 5, existing = []) =>
  generateFlashCards(sources, ranges, count, existing, async () =>
    JSON.stringify(rows),
  );
test("screening reconstructs complete citations while rejecting fragments, flattened math, wrong sources and answer-only explanations", async () => {
  const short = wrapped.split("\n")[0];
  const h = await run([
    row(1, "第一类", "器材有什么优势？", "Test Equipment"),
    row(1, "压力", "计算压力比。", broken),
    row(2, "供水", "压力变化的前提是什么？", first),
    { ...inlet, reason: inlet.answer },
    { ...valve, quote: short, hint: "想想液位达标后阀门就会开启。" },
  ]);
  assert.equal(h.cards.length, 1);
  assert.equal(h.cards[0].quote, wrapped);
  assert.equal(h.cards[0].hint, undefined);
  assert.equal(h.cards[0].angle, "条件判断");
  assert.equal(h.requested, 5);
  assert.equal(h.cards[0].question, valve.question);
});
test("screening prioritizes different pages, keeps short guiding questions and filters numeric reskins", async () => {
  const a = row(1, "估算", "向水箱加入 10 L 水会溢出吗？");
  const b = row(1, "估算", "向水箱加入 20 L 水会溢出吗？");
  const c = row(
    1,
    "水位",
    "如果排水口增加，水位有何变化？",
    wrapped.replace("\n", " "),
  );
  const set = await run([a, b, c, inlet], 3);
  assert.deepEqual(
    set.cards.map((x) => x.question),
    [a.question, inlet.question, c.question],
  );
  assert.equal(set.cards[0].hint, valve.hint);
  await assert.rejects(
    () =>
      run([a, b], 2, [
        {
          d: { id: "d" },
          i: 0,
          question: "向水箱加入 80 L 水会溢出吗？",
          answer: "取决于剩余容量。",
        },
      ]),
    /新闪卡/,
  );
});
test("default generation is one call and avoids questions across all selected pages, including unsampled pages", async () => {
  const previous = [1, 9].map((i) => ({
    d: { id: "d" },
    i,
    question: i === 1 ? "上一题没抽到页面" : "未选页面",
    answer: "个人答案",
    m: { note: "个人笔记" },
  }));
  let calls = 0;
  const set = await generateFlashCards(
    sources,
    ranges,
    5,
    previous,
    async (req) => {
      calls++;
      assert.equal(req.purpose, "flashcards");
      assert.deepEqual(req.history, []);
      assert.match(req.prompt, /最多 8 张/);
      assert.match(req.prompt, /上一题没抽到页面/);
      assert.doesNotMatch(req.prompt, /未选页面|个人答案|个人笔记/);
      return JSON.stringify([valve]);
    },
  );
  assert.equal(calls, 1);
  assert.equal(set.cards.length, 1);
});
test("review is opt-in and cannot replace questions, inject citations or approve a conflicting ID", async () => {
  const rows = [valve, inlet, row(1, "状态", "怎样让水位继续升高？", wrapped)];
  let calls = 0;
  const set = await generateFlashCards(
    sources,
    ranges,
    3,
    [],
    async (req) => {
      if (++calls === 1) return JSON.stringify(rows);
      assert.deepEqual(req.history, []);
      return JSON.stringify([
        { id: 1, keep: true },
        { id: 1, keep: false },
        { id: "3", keep: true },
        {
          id: 2,
          keep: true,
          answer: "篡改答案",
          source: "其他课件",
          hintSafe: false,
        },
        { id: 90, keep: true },
      ]);
    },
    undefined,
    true,
  );
  assert.equal(calls, 2);
  assert.equal(set.cards.length, 1);
  assert.equal(set.cards[0].answer, inlet.answer);
  assert.equal(set.cards[0].source, "d:2");
  assert.equal(set.cards[0].hint, undefined);
});
test("later batches avoid earlier cards, preserve verified results on failure, and respect cancellation", async () => {
  for (const abort of [true, false]) {
    let i = 0;
    const p = generateFlashCards(sources, ranges, 9, [], async (req) => {
      if (++i === 1) return JSON.stringify([valve]);
      assert.ok(req.prompt.includes(valve.question));
      if (abort) throw new DOMException("cancel", "AbortError");
      throw new Error("quota");
    });
    if (abort) await assert.rejects(p, { name: "AbortError" });
    else {
      const set = await p;
      assert.equal(set.interrupted, true);
      assert.equal(set.cards.length, 1);
    }
    assert.equal(i, 2);
  }
});

test("one malformed draft and an unresolved correction cannot poison a whole batch", async () => {
  const bad =
    '{"source":1,"question":"mistake","reason":"an unescaped "word""}';
  const conflict = { ...inlet, reason: "修正：结论需要重新设计。" };
  const raw =
    "[" +
    bad +
    "," +
    JSON.stringify(conflict) +
    "," +
    JSON.stringify(valve) +
    "]";
  const set = await generateFlashCards(sources, ranges, 3, [], async () => raw);
  assert.deepEqual(
    set.cards.map((x) => x.question),
    [valve.question],
  );
  await assert.rejects(
    () =>
      generateFlashCards(sources, ranges, 3, [], async () => raw.slice(0, -4)),
    SyntaxError,
  );
});

test("a dangling premise or isolated bullet list is insufficient even with a literal source match", async () => {
  const premise = "If the vessels are the same size, then";
  const labels = "• Pressure range\n• Temperature range";
  const only = [{ key: "d:0", text: [first, premise, labels].join("\n") }];
  const outputs = [
    row(1, "体积", "如何推断水箱体积？", premise),
    row(1, "量程", "温压超限时会怎样？", labels),
    valve,
  ];
  let review;
  const result = await generateFlashCards(
    only,
    ranges,
    3,
    [],
    async (req) => {
      const data = JSON.parse(req.prompt.split("\n").at(-1));
      if (data.sources) return JSON.stringify(outputs);
      review = data.candidates;
      return JSON.stringify([{ id: 1, keep: true, hintSafe: true }]);
    },
    undefined,
    true,
  );
  assert.deepEqual(
    review.map((c) => c.question),
    [valve.question],
  );
  assert.equal(result.cards[0].question, valve.question);
});

test("a bare numerator is not an equation and a withdrawn answer cannot be presented as final", async () => {
  const result = await run([
    row(1, "公式", "怎样计算该比例？", broken.split("\n")[0]),
    { ...inlet, answer: "甲更小（……实际两者相等）" },
    valve,
  ]);
  assert.deepEqual(
    result.cards.map((c) => c.question),
    [valve.question],
  );
});

test("review can append prose to a complete verdict list but cannot return conflicting lists", async () => {
  const result = (extra) =>
    generateFlashCards(
      sources,
      ranges,
      1,
      [],
      async (req) => {
        const input = JSON.parse(req.prompt.split("\n").at(-1));
        if (input.sources) return JSON.stringify([valve]);
        return (
          JSON.stringify([{ id: 1, keep: true, hintSafe: true }]) + "\n" + extra
        );
      },
      undefined,
      true,
    );
  const set = await result("复核完成，合格一题。");
  assert.equal(set.cards[0].hint, valve.hint);
  await assert.rejects(() => result('[{"id":1,"keep":false}]'), SyntaxError);
});

test("JSON Lines verdicts preserve candidate identity and under-reviewed source pages get priority", async () => {
  const previous = [
    {
      d: { id: "d" },
      i: 0,
      m: {},
      card: { setId: "old", refs: ["d:0"] },
      question: "旧题只问设备的维护周期。",
      answer: "六个月。",
    },
  ];
  const select = () =>
    generateFlashCards(
      sources,
      ranges,
      1,
      previous,
      async (req) => {
        const data = JSON.parse(req.prompt.split("\n").at(-1));
        return data.sources
          ? JSON.stringify([valve, inlet])
          : [1, 2]
              .map((id) => JSON.stringify({ id, keep: true, hintSafe: false }))
              .join("\n");
      },
      undefined,
      true,
    );
  assert.equal((await select()).cards[0].question, inlet.question);
  previous[0].m.wrong = 1;
  assert.equal((await select()).cards[0].question, valve.question);
});
