import type { Doc, State } from "./core.ts";
import { role } from "./exam.ts";
export const limit = 2 * 1024 * 1024;
export const groups = ["自测卡", "概念", "自编问答", "复习清单"] as const;
type Card = {
  kind: (typeof groups)[number];
  title: string;
  q: string;
  a: string;
};
export type Pack = {
  version: 1;
  name: string;
  cards: Card[];
  links: number[][];
};
type Graph = Record<
  string,
  { label: string; desc: string; en?: string; links?: [string, ...unknown[]][] }
>;
const clean = (s: string) => s.replace(/\s+/g, " ").trim();
function valid(s: string, max: number) {
  return (
    typeof s === "string" &&
    s.length > 0 &&
    s.length <= max &&
    clean(s) === s &&
    !/[\x00-\x1f\u202a-\u202e\u2066-\u2069]|(?:https?|file):\/\/|\/(?:Users|home)\/|[a-z]:\\|sk-[\w-]{10,}|bearer\s+\S+|[\w.-]+@[\w.-]+\.\w+/i.test(
      s,
    )
  );
}
function cardOK(c: Card) {
  return (
    c &&
    Object.keys(c).sort().join() === "a,kind,q,title" &&
    groups.includes(c.kind) &&
    valid(c.title, 150) &&
    valid(c.q, 380) &&
    valid(c.a, 1100)
  );
}
export function validate(p: Pack, attachments = false) {
  if (
    !p ||
    Object.keys(p).sort().join() !== "cards,links,name,version" ||
    p.version !== 1 ||
    !valid(p.name, 50) ||
    !Array.isArray(p.cards) ||
    (!attachments && !p.cards.length) ||
    p.cards.length > 2000 ||
    !p.cards.every(cardOK) ||
    !Array.isArray(p.links) ||
    p.links.length > 5000 ||
    !p.links.every(
      (l) =>
        Array.isArray(l) &&
        l.length === 2 &&
        l[0] < l[1] &&
        l.every((i) => Number.isSafeInteger(i) && i >= 0 && i < p.cards.length),
    )
  )
    throw Error("请检查课程名、内容和版本。每包限 2,000 条、5,000 组关联。");
  return p;
}
// Deliberately copy individual fields only. Never serialize a workspace or a document.
export function candidates(
  docs: Doc[],
  s: State,
  graph: Graph = {},
  demo = false,
) {
  const rows: { id: string; card: Card }[] = [],
    pairs: string[][] = [],
    allowed = new Set<string>();
  let skipped = 0;
  function add(
    id: string,
    kind: Card["kind"],
    title: string,
    q: string,
    a: string,
  ) {
    const card = {
      kind,
      title: clean(title || q).slice(0, 150),
      q: clean(q || ""),
      a: clean(a || ""),
    };
    if (cardOK(card)) rows.push({ id, card });
    else skipped++;
  }
  for (const d of docs) {
    if (role(d, s) === "仅阅读") continue;
    d.pages.forEach((p, i) => {
      const id = d.id + ":" + i,
        m = s.marks[id];
      allowed.add(id);
      if (m?.question && m.answer)
        add(id, "自编问答", m.title || m.question, m.question, m.answer);
      else if (d.ext === "quiz" || (demo && /^d\d+$/.test(d.id)))
        add(id, "自测卡", p.title, p.question, p.answer);
    });
  }
  for (const [key, n] of Object.entries(graph)) {
    if (!n.label || !n.desc) continue;
    add(
      "g:" + key,
      "概念",
      n.label,
      "如何理解「" + n.label + "」？",
      [n.en, n.desc].filter(Boolean).join(" · "),
    );
    for (const [to] of n.links || []) pairs.push(["g:" + key, "g:" + to]);
  }
  s.exam?.targets?.forEach((t, i) => {
    if (!allowed.has(t.key)) return;
    add("t:" + i, "复习清单", t.title, "复习要点是什么？", t.detail || t.title);
    pairs.push(["t:" + i, t.key]);
  });
  pairs.push(...(s.links || []));
  return { rows, pairs, skipped };
}
export function selectPack(
  data: ReturnType<typeof candidates>,
  name: string,
  chosen: Set<string>,
): Pack {
  const picked = data.rows.filter((r) => chosen.has(r.id)),
    ids = new Map(picked.map(({ id }, i) => [id, i]));
  const links = new Map<string, number[]>();
  for (const [from, to] of data.pairs) {
    const i = ids.get(from),
      j = ids.get(to);
    if (i === undefined || j === undefined || i === j) continue;
    const pair = [Math.min(i, j), Math.max(i, j)];
    links.set(pair.join(), pair);
  }
  return {
    version: 1,
    name: clean(name),
    cards: picked.map((r) => r.card),
    links: [...links.values()],
  };
}
function encode(b: Uint8Array) {
  return btoa(String.fromCharCode(...b))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}
export function readCode(code: string) {
  const parts = /^SOS1\.([A-Za-z0-9_-]{22})(?:\.([A-Za-z0-9_-]{16}))?$/.exec(
    code.trim(),
  );
  if (!parts) throw Error("请粘贴完整的 SOS1 分享码");
  const key = Uint8Array.from(
    atob(parts[1].replaceAll("-", "+").replaceAll("_", "/")),
    (c) => c.charCodeAt(0),
  );
  if (encode(key) !== parts[1]) throw Error("分享码有误");
  return { key, id: parts[2] };
}
const magic = new TextEncoder().encode("SOS1");
export async function seal(pack: Pack) {
  const plain = new TextEncoder().encode(JSON.stringify(validate(pack)));
  if (plain.length + 32 > limit) throw Error("资料包超过 2 MB，请分批分享");
  const secret = crypto.getRandomValues(new Uint8Array(16)),
    iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await crypto.subtle.importKey("raw", secret, "AES-GCM", false, [
    "encrypt",
  ]);
  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    plain,
  );
  return {
    code: "SOS1." + encode(secret),
    file: new Blob([magic, iv, encrypted], {
      type: "application/octet-stream",
    }),
  };
}
export async function unseal(file: Blob, code: string) {
  if (file.size > limit || file.size < 33) throw Error("文件大小异常");
  const { key: secret } = readCode(code);
  const key = await crypto.subtle.importKey("raw", secret, "AES-GCM", false, [
    "decrypt",
  ]);
  const bytes = await file.arrayBuffer();
  if (new TextDecoder().decode(bytes.slice(0, 4)) !== "SOS1")
    throw Error("不支持的资料包");
  const data = await crypto.subtle
    .decrypt({ name: "AES-GCM", iv: bytes.slice(4, 16) }, key, bytes.slice(16))
    .catch(() => {
      throw Error("分享码不匹配或文件已损坏");
    });
  return validate(JSON.parse(new TextDecoder().decode(data)));
}
export function studyData(pack: Pack, doc: string, attachments = false) {
  validate(pack, attachments);
  const marks: State["marks"] = {},
    targets = [];
  const key = (i: number) => doc + ":" + i;
  const text = pack.cards
    .map(
      (c) =>
        "【" + c.kind + "】" + c.title + "\n问题　" + c.q + "\n解答　" + c.a,
    )
    .join("\f");
  for (const [i, c] of pack.cards.entries()) {
    marks[key(i)] = { title: c.title, question: c.q, answer: c.a };
    if (c.kind === "复习清单")
      targets.push({ title: c.title, detail: c.a, key: key(i) });
  }
  return {
    text,
    state: {
      marks,
      links: pack.links.map((l) => l.map(key)),
      exam: { targets },
      chat: [],
      progress: {},
      events: [],
    },
  };
}
