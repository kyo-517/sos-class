import { wrong, type Item, type State } from "../core.ts";
import { omitted, role } from "../exam.ts";
import { normalize, rank } from "../retrieve.ts";

export type WrongBookCommand =
  | { action: "list" }
  | { action: "add" | "remove"; target: string; current: boolean };

export function parseWrongBookCommand(input: string): WrongBookCommand | null {
  const raw = input.normalize("NFKC").trim();
  if (
    /^(?:(?:查看|打开|看看)(?:我的)?错题(?:本)?|我的错题(?:本)?(?:里)?(?:有|有哪些|有什么)|我有(?:哪些|什么)错题)(?:呢)?[？?。]?$/.test(
      raw,
    )
  )
    return { action: "list" };
  let match = raw.match(
    /^(?:把|将)?(.+?)(?:加入|记到|记入|放到|放进)错题本[。！!]?$/,
  );
  if (match?.[1]?.trim()) {
    const target = match[1].replace(/^[“"「『]|[”"」』]$/g, "").trim();
    if (target.length <= 80)
      return {
        action: "add",
        target,
        current: /^(?:这(?:道)?题|本页|当前(?:页|这题)|它)$/.test(target),
      };
  }
  match = raw.match(
    /^(?:把|将)?(.+?)从错题本(?:移除|删掉|删除|移出|去掉)[。！!]?$/,
  );
  if (match?.[1]?.trim()) {
    const target = match[1].replace(/^[“"「『]|[”"」』]$/g, "").trim();
    if (target.length <= 80)
      return {
        action: "remove",
        target,
        current: /^(?:这(?:道)?题|本页|当前(?:页|这题)|它)$/.test(target),
      };
  }
  return null;
}

export function wrongBookItems(all: Item[], state: State) {
  return all
    .filter((x) => {
      const mark = state.marks[x.key] || x.m;
      return (
        !!mark.wrong &&
        !mark.level &&
        role(x.d, state) !== "仅阅读" &&
        !omitted(state, x.d, x.i)
      );
    })
    .sort(
      (a, b) =>
        (state.marks[b.key]?.wrong || b.m.wrong || 0) -
          (state.marks[a.key]?.wrong || a.m.wrong || 0) ||
        (state.marks[a.key]?.due || a.m.due || 0) -
          (state.marks[b.key]?.due || b.m.due || 0),
    );
}

function resolve(
  all: Item[],
  state: State,
  command: WrongBookCommand,
  current?: Item,
) {
  if (!("target" in command)) return current;
  if (command.current) return current;
  const pool = all.filter((x) => role(x.d, state) !== "仅阅读");
  const wanted = normalize(command.target);
  const exact = pool.filter(
    (x) =>
      normalize(x.title).replace(/\s/g, "") === wanted.replace(/\s/g, "") ||
      normalize(x.question).replace(/\s/g, "") === wanted.replace(/\s/g, ""),
  );
  if (exact.length === 1) return exact[0];
  const top = rank(pool, command.target)[0];
  if (!top) return;
  const haystack = normalize(top.title + " " + top.text);
  const needle = normalize(command.target).replace(/\s/g, "");
  return needle.length >= 2 && haystack.replace(/\s/g, "").includes(needle)
    ? top
    : undefined;
}

function resolveKnowledgeNode(state: State, target: string) {
  const wanted = normalize(target).replace(/\s/g, "");
  const candidates = (state.agent?.knowledge?.nodes || []).map((node) => ({
    node,
    title: normalize(node.title)
      .replace(/[\s·]*公式(?:\s*\d+)?$/g, "")
      .replace(/\s/g, ""),
  }));
  return (
    candidates.find((x) => x.title === wanted)?.node ||
    candidates
      .filter(
        (x) =>
          wanted.length >= 2 &&
          (x.title.includes(wanted) || wanted.includes(x.title)),
      )
      .sort(
        (a, b) =>
          Number(b.node.kind === "formula") - Number(a.node.kind === "formula"),
      )[0]?.node
  );
}

export function applyWrongBookCommand(
  all: Item[],
  state: State,
  input: string,
  current?: Item,
  now = Date.now(),
): { state: State; reply: string; refs: string[]; changed: boolean } | null {
  const command = parseWrongBookCommand(input);
  if (!command) return null;
  if (command.action === "list") {
    const rows = wrongBookItems(all, state);
    const knowledgeRows = Object.entries(
      state.agent?.knowledgeProgress || {},
    ).flatMap(([id, mark]) => {
      const node = state.agent?.knowledge?.nodes.find((x) => x.id === id);
      return node && mark.wrong && !mark.level ? [{ node, mark }] : [];
    });
    const reply =
      rows.length || knowledgeRows.length
        ? "错题本共 " +
          (rows.length + knowledgeRows.length) +
          " 项：\n" +
          [
            ...rows.slice(0, 12).map((x, i) => {
              const mark = state.marks[x.key] || x.m;
              return `${i + 1}. ${x.title} · 累计错误 ${mark.wrong} 次${
                mark.due && mark.due <= now ? " · 现在到期" : ""
              }`;
            }),
            ...knowledgeRows.map(
              ({ node, mark }, i) =>
                `${rows.slice(0, 12).length + i + 1}. ${node.title} · 累计错误 ${mark.wrong} 次${
                  mark.due && mark.due <= now ? " · 现在到期" : ""
                }`,
            ),
          ].join("\n")
        : "错题本还是空的。可在闪卡中标记“加入错题”，或说“把死锁加入错题本”。";
    return {
      state,
      reply,
      refs: [
        ...rows.slice(0, 12).map((x) => x.key),
        ...knowledgeRows.flatMap((x) => x.node.refs),
      ].slice(0, 12),
      changed: false,
    };
  }
  const item = resolve(all, state, command, current);
  const knowledgeNode = item
    ? undefined
    : resolveKnowledgeNode(state, command.target);
  if (!item && knowledgeNode && !command.current) {
    const old = state.agent?.knowledgeProgress?.[knowledgeNode.id] || {
      level: 0,
      wrong: 0,
      due: 0,
    };
    const patch =
      command.action === "add"
        ? {
            ...old,
            wrong: old.wrong + 1,
            level: 0,
            due: now + 10 * 60 * 1000,
          }
        : { ...old, wrong: 0, quizWrong: 0 };
    return {
      state: {
        ...state,
        agent: {
          ...state.agent,
          knowledgeProgress: {
            ...state.agent?.knowledgeProgress,
            [knowledgeNode.id]: patch,
          },
        },
      },
      reply:
        command.action === "add"
          ? `已加入错题本：${knowledgeNode.title}。累计错误 ${patch.wrong} 次，10 分钟后到期。`
          : `已从错题本移除：${knowledgeNode.title}。原来的复习等级保留。`,
      refs: knowledgeNode.refs,
      changed: true,
    };
  }
  if (!item)
    return {
      state,
      reply: command.current
        ? "当前没有打开的资料页，请先打开题目所在页再重试。"
        : `没有唯一定位到“${command.target}”，请换用资料中的标题或原句。`,
      refs: [],
      changed: false,
    };
  const old = state.marks[item.key] || {};
  const patch =
    command.action === "add"
      ? {
          ...old,
          wrong: (old.wrong || 0) + 1,
          level: 0,
          due: now + 10 * 60 * 1000,
        }
      : { ...old, wrong: 0 };
  return {
    state: {
      ...state,
      marks: { ...state.marks, [item.key]: patch },
    },
    reply:
      command.action === "add"
        ? `已加入错题本：${item.d.name} · ${item.title}。累计错误 ${patch.wrong} 次，10 分钟后到期。`
        : `已从错题本移除：${item.title}。原来的复习等级保留。`,
    refs: [item.key],
    changed: true,
  };
}
