import fs from "node:fs";
import path from "node:path";
import {
  createHash,
  randomBytes,
  randomUUID,
  createCipheriv,
  createDecipheriv,
} from "node:crypto";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { role } from "../src/exam.ts";
import { validate, studyData, limit } from "../src/share.ts";
import { readTime, replaySource, stamp } from "../src/replay.ts";
import { attachFrames, chapters } from "../src/chapters.ts";
import { parse } from "./agent.js";
import { bundle, studioDir } from "./studio.js";

const chunk = 4 * 1024 ** 2,
  max = 8 * 1024 ** 3;
const hash = (value) =>
  createHash("sha256").update(value).digest("hex").slice(0, 20);
const types = {
  原课件: /^(pdf|pptx|docx|txt|md|png|jpg|jpeg|webp)$/,
  回放: /^(m4a|mp4|mov|mp3|wav|m4v)$/,
  完整字幕: /^(vtt|srt)$/,
  课堂截图: /^jpg$/,
};
const ext = (name) => path.extname(name).slice(1).toLowerCase();
const nameOK = (n) =>
  typeof n === "string" &&
  n.length > 1 &&
  n.length < 200 &&
  !/^[. ]|[\\/:*?"<>|\x00-\x1f\u202a-\u202e\u2066-\u2069]/.test(n);
function regular(file) {
  try {
    return (
      fs.lstatSync(file).isFile() &&
      fs.realpathSync(file) === path.resolve(file)
    );
  } catch {
    return false;
  }
}
export function inventory(home, s, docs, state) {
  const root = studioDir(home, s.id),
    lessons = bundle(root)?.lessons || [];
  const rows = [],
    seen = new Set();
  const legacyCaptions = new Map();
  if (fs.existsSync(s.root))
    for (const name of fs.readdirSync(s.root)) {
      const match = /^\d+-(.+)\.(?:vtt|srt)$/i.exec(name);
      if (match) legacyCaptions.set(match[1], name);
    }
  function add(kind, file, name, group = "", at = 0) {
    if (
      seen.has(file) ||
      !nameOK(name) ||
      !types[kind].test(ext(name)) ||
      !regular(file)
    )
      return;
    const { size, mtimeMs } = fs.statSync(file);
    if (!size || size > (kind === "回放" ? max : 100 * 1024 ** 2)) return;
    seen.add(file);
    const id = hash([file, size, mtimeMs].join("|"));
    rows.push({ file, id, kind, name, size, group, at });
  }
  let n = 0;
  const rooms = new Map();
  const groupFor = new Map(),
    tracks = new Map();
  const localGroups = new Map();
  function localGroup(file) {
    const stem = path.join(path.dirname(file), path.parse(file).name);
    if (!localGroups.has(stem)) localGroups.set(stem, String(++n));
    return localGroups.get(stem);
  }
  for (const d of docs) {
    if (role(d, state) === "仅阅读" || d.preview) continue;
    if (d.file) {
      const kind = ["vtt", "srt"].includes(d.ext) ? "完整字幕" : "原课件";
      if (
        !d.file.startsWith(path.join(home, "replays", s.id) + path.sep) ||
        kind === "完整字幕"
      )
        add(
          kind,
          d.file,
          path.basename(d.file),
          kind === "完整字幕" ? localGroup(d.file) : "",
        );
    }
    if (d.ext !== "lesson" || !d.base) continue;
    const group = String(++n),
      l = lessons.find((x) => x.base === d.base);
    groupFor.set(d.id, group);
    if (d.track) tracks.set(d.track, group);
    const folder = path.join(home, "replays", s.id);
    if (l && /^\d+[A-Za-z]?$/.test(l.sn)) {
      add("回放", path.join(root, l.sn + ".m4a"), d.name + ".m4a", group);
      add("完整字幕", path.join(root, l.sn + ".vtt"), d.name + ".vtt", group);
    } else {
      const audio = d.mediaExt || "m4a";
      add(
        "回放",
        path.join(folder, d.base + "." + audio),
        d.name + "." + audio,
        group,
      );
      const sub = path.join(home, "subtitles", s.id, d.name + ".vtt");
      const imported = [".vtt", ".srt"]
        .map((suffix) => path.join(home, "subtitles", s.id, d.base + suffix))
        .find(regular);
      const legacy = legacyCaptions.get(d.name);
      add(
        "完整字幕",
        regular(sub)
          ? sub
          : imported ||
              (legacy
                ? path.join(s.root, legacy)
                : path.join(folder, d.base + ".vtt")),
        d.name + ".vtt",
        group,
      );
    }
    const info = JSON.parse(
      fs.readFileSync(path.join(folder, d.base + ".lesson.json"), "utf8"),
    );
    const room = info.room ?? l?.room ?? d.room;
    if (replaySource(room)) rooms.set(group, room);
    for (const p of [...(info.details?.slides || []), ...d.pages]) {
      if (!/^[a-f0-9-]{36}$/.test(p.image)) continue;
      const at = Math.max(0, Math.floor(p.time ?? readTime(p.stamp || "0")));
      add(
        "课堂截图",
        path.join(home, "frames", s.id, p.image + ".jpg"),
        d.name + "-" + at + ".jpg",
        group,
        at,
      );
    }
  }
  // Local originals are listed only if still in this workspace. Never follow symlinks.
  function walk(dir) {
    for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
      if (f.name.startsWith(".") || ["node_modules", "dist"].includes(f.name))
        continue;
      const file = path.join(dir, f.name);
      if (f.isDirectory()) walk(file);
      else if (f.isFile() && types["回放"].test(ext(f.name)))
        add("回放", file, f.name, localGroup(file));
    }
  }
  walk(s.root);
  // Keep references local until the sender selects both sides of the link.
  const byPath = new Map(docs.filter((d) => d.file).map((d) => [d.file, d.id]));
  const refs = new Map();
  function addRef(group, doc, i, t) {
    if (
      !group ||
      !doc ||
      !Number.isSafeInteger(i) ||
      i < 0 ||
      !Number.isFinite(t) ||
      t < 0
    )
      return;
    if (!refs.has(group)) refs.set(group, []);
    refs.get(group).push([doc, i, Math.round(t)]);
  }
  for (const d of docs) {
    if (role(d, state) === "仅阅读") continue;
    d.pages.forEach((p, i) => {
      for (const m of p.moments || [])
        addRef(tracks.get(m.track), d.id, i, m.time);
      if (p.sourceKey) {
        const [doc, j] = p.sourceKey.split(":");
        addRef(groupFor.get(d.id), doc, Number(j), readTime(p.stamp || "0"));
      }
    });
  }
  for (const r of rows) {
    if (r.kind === "完整字幕") r.room = rooms.get(r.group);
    r.doc = byPath.get(r.file);
    if (r.kind === "回放" || r.kind === "完整字幕") r.refs = refs.get(r.group);
  }
  return rows;
}
function validateManifest(m) {
  if (
    !m ||
    !Array.isArray(m.files) ||
    m.files.length > 12000 ||
    !m.files.length
  )
    throw Error("文件清单有误");
  validate(m.pack, true);
  if (
    !Array.isArray(m.refs) ||
    m.refs.length > 30000 ||
    !m.refs.every(
      (r) =>
        Array.isArray(r) &&
        r.length === 4 &&
        typeof r[0] === "string" &&
        /^\d{1,5}$/.test(r[0]) &&
        r.slice(1).every((v) => Number.isSafeInteger(v) && v >= 0) &&
        r[3] < 86400000 &&
        m.files[r[1]]?.kind === "原课件",
    )
  )
    throw Error("资料关联格式错误");
  let total = 0;
  for (const f of m.files) {
    if (
      (f.room !== undefined && (f.kind !== "完整字幕" || !replaySource(f.room))) ||
      !nameOK(f.name) ||
      !Object.hasOwn(types, f.kind) ||
      !types[f.kind].test(ext(f.name)) ||
      typeof f.group !== "string" ||
      !/^\d{0,5}$/.test(f.group) ||
      !Number.isSafeInteger(f.at) ||
      f.at < 0 ||
      f.at > 86400000 ||
      !Number.isSafeInteger(f.size) ||
      f.size < 1 ||
      (f.kind !== "回放" && f.size > 100 * 1024 ** 2)
    )
      throw Error("文件名、类型或大小异常");
    total += f.size + 16 * Math.ceil(f.size / chunk);
  }
  if (total > max) throw Error("请分批分享，每包最多 8 GB");
  return total;
}
// Each archive has a fresh key. The authenticated manifest is record zero.
// File boundaries and chunk counts come exclusively from the verified manifest.
function iv(i) {
  const b = Buffer.alloc(12);
  b.writeUInt32BE(i, 8);
  return b;
}
function encrypt(secret, i, b) {
  const cipher = createCipheriv("aes-128-gcm", secret, iv(i));
  return Buffer.concat([cipher.update(b), cipher.final(), cipher.getAuthTag()]);
}
function decrypt(secret, i, b) {
  try {
    const cipher = createDecipheriv("aes-128-gcm", secret, iv(i));
    cipher.setAuthTag(b.subarray(-16));
    return Buffer.concat([cipher.update(b.subarray(0, -16)), cipher.final()]);
  } catch {
    throw Error("分享码错误或资料包已损坏");
  }
}
const tickets = new Map();
export function issue(rows, ids, pack) {
  const selected = rows.filter((r) => ids.includes(r.id));
  if (selected.length !== ids.length) throw Error("文件已更新，请重新选择");
  const docs = new Map(selected.map((r, i) => [r.doc, i]));
  const refs = [];
  const done = new Set();
  for (const r of selected) {
    if (!r.refs || done.has(r.group)) continue;
    done.add(r.group);
    for (const [doc, i, time] of r.refs)
      if (docs.has(doc)) refs.push([r.group, docs.get(doc), i, time]);
  }
  const m = {
    refs,
    pack,
    files: selected.map(({ kind, name, group, size, at, room }) => ({
      room,
      kind,
      name,
      group,
      size,
      at,
    })),
  };
  const size = validateManifest(m);
  const header = Buffer.from(JSON.stringify(m));
  if (header.length + 16 > limit) throw Error("清单过大，请分批分享");
  const secret = randomBytes(16),
    ticket = randomUUID();
  if (tickets.size >= 128) throw Error("请稍后重试");
  tickets.set(ticket, { secret, selected, header, size });
  setTimeout(() => tickets.delete(ticket), 300000).unref();
  return {
    ticket,
    code: "SOS2." + secret.toString("base64url"),
    size: size + header.length + 24,
  };
}
export async function deliver(ticket, res) {
  const t = tickets.get(ticket);
  if (!t) throw Error("下载已失效，请重新生成");
  tickets.delete(ticket);
  const { secret, selected, header, size } = t;
  async function* records() {
    const prefix = Buffer.alloc(8);
    prefix.write("SOS2");
    prefix.writeUInt32BE(header.length + 16, 4);
    yield prefix;
    yield encrypt(secret, 0, header);
    let n = 0;
    for (const f of selected) {
      if (!regular(f.file)) throw Error("文件已变更");
      const handle = await fs.promises.open(
        f.file,
        fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0),
      );
      try {
        const stat = await handle.stat();
        if (hash([f.file, stat.size, stat.mtimeMs].join("|")) !== f.id)
          throw Error("文件已变更");
        for (let pos = 0; pos < f.size; pos += chunk) {
          const bytes = Buffer.alloc(Math.min(f.size - pos, chunk));
          if ((await handle.read(bytes)).bytesRead !== bytes.length)
            throw Error("文件不完整");
          yield encrypt(secret, ++n, bytes);
        }
      } finally {
        await handle.close();
      }
    }
  }
  res.setHeader(
    "Content-Disposition",
    'attachment; filename="SOS-Class.sosclass"',
  );
  res.setHeader("Content-Type", "application/octet-stream");
  res.setHeader("Content-Length", size + header.length + 24);
  await pipeline(Readable.from(records()), res);
}
function reader(req) {
  const iter = req[Symbol.asyncIterator]();
  let rest = Buffer.alloc(0);
  return async function take(size) {
    if (size === 0) {
      while (!(await iter.next()).done) {}
      return;
    }
    const out = Buffer.alloc(size);
    let offset = 0;
    while (offset < size) {
      if (!rest.length) {
        const part = await iter.next();
        if (part.done) throw Error("文件不完整");
        rest = part.value;
      }
      const n = rest.copy(out, offset, 0, size - offset);
      rest = rest.subarray(n);
      offset += n;
    }
    return out;
  };
}
export async function receive(req, home, preview) {
  const code = req.headers["x-package-key"] || "";
  if (!/^SOS2\.[\w-]{22}$/.test(code)) throw Error("缺少分享码");
  const secret = Buffer.from(code.slice(5), "base64url");
  if (secret.toString("base64url") !== code.slice(5)) throw Error("分享码无效");
  const take = reader(req),
    prefix = await take(8),
    length = prefix.readUInt32BE(4);
  if (prefix.toString("utf8", 0, 4) !== "SOS2" || length < 17 || length > limit)
    throw Error("资料包头部异常");
  const header = await take(length);
  const m = JSON.parse(decrypt(secret, 0, header));
  const size = validateManifest(m) + length + 8;
  if (preview) {
    await take(0);
    return { ...m, size, check: hash(header) };
  }
  if (
    size !== Number(req.headers["content-length"]) ||
    req.headers["x-package-check"] !== hash(header)
  )
    throw Error("文件与预览不符");
  const id = randomUUID(),
    root = path.join(home, id),
    space = { id, root, name: m.pack.name + " · 同学分享" };
  const archive = path.join(home, "replays", id),
    frames = path.join(home, "frames", id),
    captions = path.join(home, "subtitles", id);
  const cleanup = () => {
    for (const dir of [root, archive, frames, captions])
      fs.rmSync(dir, { force: true, recursive: true });
  };
  try {
    for (const dir of [root, archive, frames, captions])
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const groups = new Map(),
      targets = [];
    let n = 0,
      index = 0;
    for (const f of m.files) {
      const suffix = ext(f.name);
      const group = f.group || "single" + index;
      if (!groups.has(group))
        groups.set(group, { base: "课堂-" + (Date.now() + index), slides: [] });
      const g = groups.get(group);
      const image = randomUUID();
      let dest = path.join(
        root,
        String(++index).padStart(3, "0") + "-" + f.name,
      );
      targets.push(hash(id + dest));
      if (f.kind === "回放") {
        g.media = suffix;
        g.title = path.parse(f.name).name;
        dest = path.join(archive, g.base + "." + suffix);
      } else if (f.kind === "完整字幕") {
        g.caption = path.join(captions, g.base + "." + suffix);
        g.room = f.room;
        g.title = path.parse(f.name).name;
      } else if (f.kind === "课堂截图") {
        dest = path.join(frames, image + ".jpg");
        g.slides.push({ image, time: f.at, text: "课堂画面" });
        g.title ??= path.parse(f.name).name;
      }
      const target = f.kind === "完整字幕" ? g.caption : dest;
      const handle = await fs.promises.open(target, "wx", 0o600);
      try {
        for (let left = f.size; left > 0; left -= chunk) {
          const plain = decrypt(
            secret,
            ++n,
            await take(Math.min(chunk, left) + 16),
          );
          await handle.writeFile(plain);
        }
      } finally {
        await handle.close();
      }
    }
    await take(0);
    for (const [group, doc, page, time] of m.refs) {
      const g = groups.get(group);
      if (!g) continue;
      g.anchors ??= new Map();
      g.anchors.set(time, {
        time,
        text: "第 " + (page + 1) + " 页",
        ref: targets[doc] + ":" + page,
      });
    }
    for (const g of groups.values()) {
      if (!g.room && !g.media && !g.slides.length && !g.anchors) continue;
      const pages = g.caption
        ? await parse(await fs.promises.readFile(g.caption), ext(g.caption))
        : [];
      const cues = pages.map((p) => ({
        time: readTime(p.stamp),
        end: readTime(p.endStamp),
        text: p.text,
      }));
      const slides = g.slides.sort((a, b) => a.time - b.time);
      const total = Math.max(
        1000,
        cues.at(-1)?.end || 0,
        (slides.at(-1)?.time || 0) + 1000,
      );
      const markers = [...(g.anchors?.values() || [])].sort(
        (a, b) => a.time - b.time,
      );
      const parts =
        cues.length || markers.length
          ? chapters(
              cues,
              markers,
              [],
              [],
              "",
              Math.max(total, (markers.at(-1)?.time || 0) + 1000),
            )
          : [];
      for (const part of parts) {
        const anchor = g.anchors?.get(readTime(part.start));
        if (anchor) part.ref = anchor.ref;
      }
      if (!parts.length)
        parts.push({
          title: g.title,
          start: "00:00:00.000",
          stop: "",
          source: "同学分享",
        });
      const framed = attachFrames(parts, slides);
      parts.splice(0, parts.length, ...framed.parts);
      for (const slide of framed.extra)
        parts.push({
          title: "课堂画面",
          start: stamp(slide.time),
          stop: "",
          source: "课堂截图",
          note: "",
          transcript: "",
          image: slide.image,
        });
      parts.sort((a, b) => readTime(a.start) - readTime(b.start));
      const data = {
        title: g.title,
        room: g.room,
        recording: !!g.media,
        compact: !g.media,
        mediaExt: g.media,
        automatic: true,
        chapters: parts,
        details: { total, cues, slides, markers: [] },
      };
      fs.writeFileSync(
        path.join(archive, g.base + ".lesson.json"),
        JSON.stringify(data),
        { mode: 0o600, flag: "wx" },
      );
    }
    const file = path.join(root, "复习知识库.md");
    const { text, state } = studyData(m.pack, hash(id + file), true);
    if (text) fs.writeFileSync(file, text, { mode: 0o600, flag: "wx" });
    return { space, state, cleanup };
  } catch (e) {
    cleanup();
    throw e;
  }
}
