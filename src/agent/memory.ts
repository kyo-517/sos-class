import { due, wrong, type Item, type State } from "../core.ts";
import { omitted, role, isScope } from "../exam.ts";
import type {
  LearningMemory,
  LearningProfile,
  MemoryEntry,
  MemoryKind,
} from "./types.ts";

const LIMIT = 80;
const secret =
  /(?:api[-_ ]?key|access[-_ ]?token|密码|口令|私钥|密钥)\s*(?:是|为|[:：=])\s*\S+|\bsk-[a-z0-9_-]{12,}\b/i;
export type MemoryCommand =
  | { action: "add"; kind: MemoryKind; text: string; raw: string }
  | { action: "remove"; text: string; raw: string }
  | { action: "list"; raw: string };

export function getLearningMemory(state: State): LearningMemory {
  const saved = state.agent?.memory;
  return saved?.version === 1 && Array.isArray(saved.entries)
    ? saved
    : { version: 1, entries: [], updatedAt: 0 };
}

function clean(text: string) {
  return text
    .replace(/^[：:，,\s]+/, "")
    .replace(/[。！!？?\s]+$/, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 180);
}

export function parseMemoryCommand(input: string): MemoryCommand | null {
  const raw = input.normalize("NFKC").replace(/\s+/g, " ").trim();
  if (
    /^(?:(?:查看|看看|显示)(?:一下)?(?:我的)?(?:长期记忆|学习记忆|学习偏好|个性化设置)|你记得我(?:的|有哪些|说过).*|还记得我.*)(?:吗|么)?[？?。]?$/.test(
      raw,
    )
  )
    return { action: "list", raw };

  const remove = raw.match(
    /^(?:请)?(?:忘记|删掉|删除)(?:(?:刚才|之前)?说的|关于我的|我的|这条记忆[：:]?)\s*(.+?)(?:这条记忆|这条|吧)?[。！!]?$/,
  );
  if (remove?.[1]?.trim())
    return { action: "remove", text: clean(remove[1]), raw };

  let match = raw.match(/^(?:请|帮我)?(?:记住|记一下|牢记)[：:，,\s]+(.+)$/);
  let text = match?.[1] ? clean(match[1]) : "";
  if (!text) {
    match = raw.match(
      /^记住我(喜欢|偏好|习惯|希望|容易|总是|经常|不擅长|薄弱|正在准备|的目标)(.+)$/,
    );
    if (match) text = clean("我" + match[1] + match[2]);
  }
  if (!text) {
    match = raw.match(
      /^(?:以后|今后)(?:请)?((?:回答|讲解|复习|安排|出题|分析|都|尽量|多|少).+)$/,
    );
    if (match && !/^(?:怎么|如何)/.test(match[1])) text = clean(match[0]);
  }
  if (!text) {
    match = raw.match(
      /^我(?:的)?(?:薄弱点|弱项|薄弱环节|薄弱之处)(?:是|有|在|[:：])(.+)$/,
    );
    if (match) text = clean(match[1]);
    else {
      match = raw.match(
        /^我(?:总是|经常|容易|老是)(?:错|弄错|混淆|记不住|不理解|没掌握)(.+)$/,
      );
      if (match) text = clean(match[0]);
    }
  }
  if (!text || text.length < 2) return null;
  // A question about one's weakness is not an assertion of a weakness.
  if (
    /^(?:什么|啥|哪些|哪里|哪儿|多少|是什么|有哪些|在哪里|在哪儿)/.test(text) ||
    /(?:什么|啥|哪些|哪里|哪儿|多少)[？?]?$/.test(text)
  )
    return null;
  const kind: MemoryKind =
    /薄弱|弱项|总是错|经常错|容易错|混淆|记不住|没掌握|不熟悉|不理解/.test(
      text + " " + raw,
    )
      ? "weakness"
      : /喜欢|偏好|习惯|希望|回答时|讲解时|出题|请用|尽量/.test(text)
        ? "preference"
        : /目标|计划|准备|考试|复习进度/.test(text)
          ? "goal"
          : "note";
  return { action: "add", kind, text, raw };
}

const keyOf = (text: string) =>
  text
    .normalize("NFKC")
    .toLocaleLowerCase()
    .replace(/[我的是在：:，,。！？!?\s]/g, "");

export function applyMemoryCommand(
  state: State,
  input: string,
  now = Date.now(),
): {
  state: State;
  reply: string;
  command: MemoryCommand;
  changed: boolean;
} | null {
  const command = parseMemoryCommand(input);
  if (!command) return null;
  const memory = getLearningMemory(state);
  if (command.action === "list") {
    const reply = memory.entries.length
      ? "我记住的学习信息：\n" +
        memory.entries.map((entry, i) => `${i + 1}. ${entry.text}`).join("\n") +
        "\n可用“忘记……”删除其中一条。"
      : "还没有长期学习记忆。可以说“记住：我更喜欢先看例题”或“我的薄弱点是……”。";
    return { state, reply, command, changed: false };
  }
  if (secret.test(command.raw))
    return {
      state,
      reply: "密码、密钥和令牌不写入学习记忆；其余学习偏好可以单独保存。",
      command,
      changed: false,
    };
  if (command.action === "remove") {
    const target = keyOf(
      command.text.replace(
        /^(?:我的)?(?:薄弱点|弱项|薄弱环节|偏好|目标|习惯|记忆)?(?:是|为|有|在于)?/,
        "",
      ),
    );
    const entries = target
      ? memory.entries.filter((entry) => {
          const value = keyOf(entry.text);
          return !value.includes(target) && !target.includes(value);
        })
      : memory.entries;
    if (entries.length === memory.entries.length)
      return {
        state,
        reply: "没有找到与“" + command.text + "”匹配的学习记忆。",
        command,
        changed: false,
      };
    const next: LearningMemory = { version: 1, entries, updatedAt: now };
    return {
      state: { ...state, agent: { ...state.agent, memory: next } },
      reply: `已忘记：${command.text}`,
      command,
      changed: true,
    };
  }
  const normalized = keyOf(command.text);
  const existing = memory.entries.filter(
    (entry) => keyOf(entry.text) !== normalized,
  );
  const entry: MemoryEntry = {
    id: now.toString(36) + "-" + (existing.length + 1).toString(36),
    kind: command.kind,
    text: command.text,
    at: now,
    source: "user",
  };
  const entries = [...existing, entry].slice(-LIMIT);
  const next: LearningMemory = { version: 1, entries, updatedAt: now };
  return {
    state: { ...state, agent: { ...state.agent, memory: next } },
    reply: `已记住（仅保存在本机）：${command.text}`,
    command,
    changed: true,
  };
}

export function learningProfile(
  all: Item[],
  state: State,
  now = Date.now(),
): LearningProfile {
  const available = all.filter(
    (x) => role(x.d, state) !== "仅阅读" && !omitted(state, x.d, x.i),
  );
  const activeWrong = available.filter(wrong);
  const knowledgeMarks = Object.entries(
    state.agent?.knowledgeProgress || {},
  ).map(([id, mark]) => ({
    id,
    mark,
    node: state.agent?.knowledge?.nodes.find((x) => x.id === id),
  }));
  const knowledgeWrong = knowledgeMarks.filter(
    (x) => !!x.mark.wrong && !x.mark.level && x.node,
  );
  const weak = [
    ...activeWrong.map((x) => ({
      key: x.key,
      title: x.title,
      wrong: x.m.wrong || 0,
      due: !!x.m.due && x.m.due <= now,
    })),
    ...knowledgeWrong.map((x) => ({
      key: "knowledge:" + x.id,
      title: x.node!.title,
      wrong: x.mark.wrong,
      due: !!x.mark.due && x.mark.due <= now,
    })),
  ]
    .sort((a, b) => b.wrong - a.wrong || Number(b.due) - Number(a.due))
    .slice(0, 8);
  const recent = available
    .filter(
      (x) => state.progress[x.d.id]?.at && x.i === state.progress[x.d.id]?.p,
    )
    .sort(
      (a, b) =>
        (state.progress[b.d.id]?.at || 0) - (state.progress[a.d.id]?.at || 0),
    )
    .slice(0, 5)
    .map((x) => ({ key: x.key, title: x.title }));
  const read = available.filter((x) => x.seen).length;
  const total = available.length;
  return {
    progress: {
      read,
      total,
      percent: total ? Math.round((read / total) * 100) : 0,
    },
    activeWrong: activeWrong.length + knowledgeWrong.length,
    dueReviews:
      available.filter((x) => due(x) && !isScope(role(x.d, state))).length +
      knowledgeMarks.filter((x) => x.mark.due > 0 && x.mark.due <= now).length,
    weak,
    recent,
    memories: getLearningMemory(state).entries,
  };
}

export function profileText(profile: LearningProfile) {
  const lines = [
    `阅读进度 ${profile.progress.read}/${profile.progress.total}（${profile.progress.percent}%），待复习 ${profile.dueReviews}，错题本 ${profile.activeWrong} 题。`,
  ];
  if (profile.recent.length)
    lines.push("最近阅读：" + profile.recent.map((x) => x.title).join("、"));
  if (profile.weak.length)
    lines.push(
      "当前错题：" +
        profile.weak
          .slice(0, 5)
          .map((x) => `${x.title}（错 ${x.wrong} 次）`)
          .join("、"),
    );
  if (profile.memories.length)
    lines.push(
      "用户明确保存的学习偏好：" +
        profile.memories
          .slice(-8)
          .map((x) => x.text)
          .join("；"),
    );
  return lines.join("\n");
}
