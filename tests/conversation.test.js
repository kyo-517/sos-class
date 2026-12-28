import test from "node:test";
import assert from "node:assert/strict";
import { empty, items } from "../src/core.ts";
import { prepareTurn, thread } from "../src/conversation.ts";
import { priorMessages } from "../src/context.ts";
import { refineContext } from "../src/exam.ts";

const all = items(
  [
    {
      id: "ml",
      name: "机器学习课件",
      ext: "pdf",
      pages: [
        "决策树 多变量划分",
        "核支持向量机 SVM 非线性映射",
        "核函数 对偶推导",
      ].map((title) => ({
        text: title,
        title,
        answer: title,
        question: "",
        formula: [],
      })),
    },
  ],
  empty,
);
const state = {
  ...empty,
  chat: [
    { user: true, text: "讲解一下本页，看不懂什么叫核函数？" },
    { text: "核 SVM 用映射后的内积 [2]。", refs: ["ml:0", "ml:1"] },
  ],
};
async function run(q, s = state, decision = "", options = {}) {
  const searches = [],
    calls = [];
  const turn = await prepareTurn(all, s, q, all[0], {
    allowReuse: true,
    recall: async (words) => {
      searches.push(words);
      return [];
    },
    decide: async (prompt, signal) => {
      calls.push(prompt);
      assert.ok(signal instanceof AbortSignal);
      return decision;
    },
    ...options,
  });
  return { ...turn, searches, calls };
}
test("natural follow-ups skip recall and planning even after the reader moves", async () => {
  for (const q of [
    "所以就只是把x换了一下？",
    "那有啥用啊",
    "那有什么用呢",
    "这不还是线性的吗",
    "等等，我有点晕",
    "我还是没听懂",
    "你能画一下吗",
    "再通俗点",
    "再举个例子",
    "换个说法",
    "为什么？",
    "核函数是什么？",
  ]) {
    const { result, searches, calls } = await run(q);
    assert.deepEqual(searches, [], q);
    assert.deepEqual(calls, [], q);
    assert.deepEqual(
      result.refs.map((x) => x.key),
      ["ml:1"],
    );
    assert.doesNotMatch(result.prompt, /决策树/);
    assert.ok(result.prompt.endsWith(q));
    assert.match(
      priorMessages(state, all, result.refs, result.follow, result.prior)[1]
        .text,
      /内积 \[1\]/,
    );
  }
});
test("new page and named switches search without sending prior topic", async () => {
  for (const q of [
    "讲解本页",
    "那决策树呢？",
    "简单讲一下决策树",
    "换个话题，解释决策树",
    "决策树是什么？",
  ]) {
    const { query, searches, calls, result } = await run(q);
    assert.equal(result, undefined, q);
    assert.equal(query.follow, false, q);
    assert.equal(searches.length, 1);
    assert.doesNotMatch(searches[0], /核函数|SVM/);
    assert.equal(calls.length, 0);
  }
});
test("requests for additional evidence keep topic during fresh retrieval", async () => {
  for (const q of ["老师在哪一讲提过？", "那怎么推导？", "再找一下教材原文"]) {
    const { query, searches, calls } = await run(q);
    assert.equal(searches.length, 1);
    assert.match(searches[0], /核函数/);
    assert.equal(calls.length, 0);
    const result = await refineContext(
      all,
      state,
      q,
      all[0],
      [],
      undefined,
      query,
    );
    assert.ok(result.follow, q);
  }
});
test("ambiguous references use one bounded decision with safe fallback", async () => {
  const q = "前面那个又是啥来着";
  for (const action of ["reuse", "extend", "new", "invalid"]) {
    const { result, calls, searches, query, attempted } = await run(
      q,
      state,
      action === "invalid"
        ? "bad"
        : JSON.stringify({ action, terms: "特征映射" }),
    );
    assert.ok(attempted);
    assert.equal(calls.length, 1);
    assert.match(calls[0], /核函数/);
    assert.equal(!!result, action === "reuse");
    assert.equal(searches.length, action === "reuse" ? 0 : 1);
    assert.equal(query.follow, action !== "new");
    if (action === "extend") assert.match(searches[0], /特征映射/);
  }
  const fallback = await run(q, state, "", {
    decide: async () => {
      throw Error("timeout");
    },
  });
  assert.equal(fallback.searches.length, 1);
  assert.ok(fallback.query.follow);
});
test("long threads retain the opening question but only forward three exchanges", async () => {
  const s = { ...state, chat: [...state.chat] };
  for (let i = 0; i < 7; i++)
    s.chat.push(
      { user: true, text: "再说说" + i },
      { follow: true, text: "接着讲 [1]", refs: ["ml:1"] },
    );
  const { result } = await run("为什么", s);
  assert.match(result.prompt, /看不懂什么叫核函数/);
  assert.equal(
    priorMessages(s, all, result.refs, result.follow, result.prior).length,
    6,
  );
  s.chat.at(-1).follow = false;
  assert.equal(thread(all, s).root, "再说说6");
});
test("disabled memory, revoked access, local turns and offline mode do not call the router", async () => {
  for (const s of [
    { ...state, chat: [] },
    { ...state, exam: { roles: { ml: "仅阅读" } } },
    { ...state, chat: [state.chat[0], { ...state.chat[1], local: true }] },
  ]) {
    const turn = await run("前面那个", s);
    assert.equal(turn.calls.length, 0);
    assert.equal(turn.result, undefined);
    assert.equal(turn.query.prior, "");
  }
  assert.equal(
    (await run("为什么", state, "", { allowReuse: false })).result,
    undefined,
  );
});
test("replay reuse requires the original timestamped excerpt", async () => {
  const s = {
    ...state,
    chat: [state.chat[0], { ...state.chat[1], times: { "ml:1": 123000 } }],
  };
  assert.equal((await run("为什么", s)).searches.length, 1);
  const { result } = await run("为什么", s, "", {
    cues: [{ key: "ml:1", time: 123000, text: "讲解内积", score: 1 }],
  });
  assert.match(result.prompt, /00:02:03.*\n讲解内积/);
});

test("a single symbol can refer back to the preceding formula", async () => {
  const s = {
    ...state,
    chat: [state.chat[0], { ...state.chat[1], text: "对偶变量 α [2]" }],
  };
  const { result, calls, searches } = await run("α 呢？", s);
  assert.ok(result);
  assert.equal(calls.length + searches.length, 0);
});

const scores = {
  ...state,
  chat: [
    { user: true, text: "argmax 是什么意思？" },
    {
      text: "分数 $S_Y\\approx0.012$、$S_{N}\\approx0.036$。比较两者，取 $\\arg\\max$ 对应的类别 [2]。",
      refs: ["ml:0", "ml:1"],
    },
  ],
};
test("student shorthand resolves names from the answer without an extra search or model call", async () => {
  for (const q of [
    "sy与sn分别是什么",
    "S_Y、S_{N} 分别代表什么？",
    "Ｓｙ与 Sn 分别指什么",
    "sy和sn是怎么算出来的",
    "这两个分数怎么来的",
    "这俩加起来为什么不等于1",
    "sy为什么比sn小",
    "sn是概率吗",
    "0.036是怎么来的",
    "S_N 呢？",
  ]) {
    const { result, searches, calls } = await run(q, scores);
    assert.equal(calls.length + searches.length, 0, q);
    assert.ok(result?.follow, q);
    assert.deepEqual(
      result.refs.map((x) => x.key),
      ["ml:1"],
    );
    const history = priorMessages(
      scores,
      all,
      result.refs,
      result.follow,
      result.prior,
      q,
    );
    assert.equal(history.length, 2);
    assert.match(history[1].text, /S_Y.*S_\{N\}.*\[1\]/);
  }
});
test("recognition respects identifier boundaries, explicit new questions and new comparison targets", async () => {
  const unrelated = {
    ...scores,
    chat: [
      scores.chat[0],
      { ...scores.chat[1], text: "synthesis 和 snapshot [2]" },
    ],
  };
  for (const [q, s] of [
    ["sy与sn分别是什么", unrelated],
    ["ROC又是什么", scores],
    ["换个话题，SY是什么意思", scores],
    ["讲解本页", scores],
  ]) {
    const { query, searches } = await run(q, s);
    assert.equal(searches.length, 1, q);
    assert.equal(query.follow, false, q);
    assert.equal(query.prior, "");
  }
  for (const q of [
    "sy和Softmax有什么区别",
    "S_N和决策树有什么区别",
    "sy在哪页讲过？",
  ]) {
    const { query, searches } = await run(q, scores);
    assert.equal(searches.length, 1, q);
    assert.ok(query.prior, q);
  }
});
test("a manually selected answer and its follow-ups skip intervening conversations", async () => {
  const manual = await run("给我拆开算一遍", scores, "", { replying: true });
  assert.ok(manual.result?.follow);
  const branch = {
    ...scores,
    chat: [
      ...scores.chat,
      { user: true, text: "换个话题" },
      { text: "不相关的 Softmax [1]", refs: ["ml:1"] },
      { user: true, text: "给我拆开算一遍" },
      { text: "沿用前面的公式 [1]", refs: ["ml:1"], follow: true, replyTo: 1 },
    ],
  };
  const { result } = await run("sy与sn分别是什么", branch);
  assert.ok(result?.follow);
  const messages = priorMessages(branch, all, result.refs, true, result.prior);
  assert.equal(messages.length, 4);
  assert.doesNotMatch(JSON.stringify(messages), /Softmax/);
  assert.equal(thread(all, branch).root, scores.chat[0].text);
  branch.chat.at(-1).replyTo = 5;
  assert.equal(thread(all, branch).depth, 1);
  const hidden = { ...scores, exam: { roles: { ml: "仅阅读" } } };
  const blocked = await run("sy与sn分别是什么", hidden, "", { replying: true });
  assert.equal(blocked.result, undefined);
  assert.equal(blocked.query.prior, "");
});
test("a late formula stays in the history excerpt with its remapped citation", async () => {
  const long = {
    ...scores,
    chat: [
      scores.chat[0],
      {
        ...scores.chat[1],
        text:
          "较长的解答。".repeat(240) + "最后比较 $W_{ij}$ 和 $\\theta$ [2]。",
      },
    ],
  };
  const q = "wij和θ又是什么";
  const { result } = await run(q, long);
  assert.ok(result?.follow);
  const messages = priorMessages(long, all, result.refs, true, result.prior, q);
  assert.ok(messages[1].text.length <= 950);
  assert.match(messages[1].text, /W_\{ij\}.*\\theta.*\[1\]/);
});
