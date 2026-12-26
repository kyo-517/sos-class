import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { createHash } from "node:crypto";
import { items, empty } from "../src/core.ts";
import { role } from "../src/exam.ts";
import { readTime } from "../src/replay.ts";
const python = ".local/vector-env/bin/python";
export const enabled = [
  fs.existsSync(python)
    ? python
    : "node_modules/onnxruntime-web/dist/ort.node.min.mjs",
  ".local/bge/tokenizer.json",
  ".local/bge/model_quantized.onnx",
].every((x) => fs.existsSync(x));
let proc;
const pending = [];
function encode(texts) {
  return new Promise((resolve, reject) => {
    if (!proc) {
      const child = (proc = spawn(
        fs.existsSync(python) ? python : process.execPath,
        [fs.existsSync(python) ? "server/embed.py" : "server/embed.js"],
        {
          stdio: ["pipe", "pipe", "inherit"],
          env: { ...process.env, TOKENIZERS_PARALLELISM: "false" },
        },
      ));
      const stop = () => {
        if (proc !== child) return;
        proc = null;
        for (const job of pending.splice(0)) job.reject(Error("向量引擎退出"));
      };
      child.on("error", stop);
      child.on("close", stop);
      child.stdin.on("error", stop);
      createInterface({ input: child.stdout }).on("line", (line) => {
        if (proc !== child) return;
        const job = pending.shift();
        try {
          const data = JSON.parse(line);
          if (data?.length !== job.n) throw Error("编码失败");
          job.resolve(data);
        } catch (e) {
          job.reject(e);
        }
      });
    }
    const child = proc;
    const timer = setTimeout(() => {
      child.kill();
    }, 45000);
    pending.push({
      resolve: (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      reject: (e) => {
        clearTimeout(timer);
        reject(e);
      },
      n: texts.length,
    });
    proc.stdin.write(JSON.stringify(texts) + "\n");
  });
}
export function chunks(docs, state, data) {
  const all = items(docs, { ...empty, ...state }).filter(
    (x) => role(x.d, state) !== "仅阅读",
  );
  const lessons = new Map(data?.lessons.map((l) => [l.n, l]));
  const parts = [];
  function put(x, text, time) {
    text = text.toWellFormed().replace(/\s+/g, " ").trim();
    if (text.length < 2) return;
    const hash = createHash("sha256").update(text).digest("hex");
    parts.push({ key: x.key, text, time, hash });
  }
  for (const x of all) {
    const head = [x.context?.slice(-72), x.title].filter(Boolean).join(" ");
    const l =
      lessons.get(x.d.track) ||
      ((x.d.recording || x.d.compact) && data?.recordings?.get(x.d.id));
    if (l) {
      const start = readTime(x.stamp),
        end = readTime(x.endStamp);
      let part = "",
        at = start;
      for (const [t, , s] of l.rows) {
        if (t < start || t >= end || !s) continue;
        if (!part) at = t;
        part += s;
        if (part.length >= 146 || t - at > 48000) {
          put(x, x.title.slice(0, 32) + " " + part, at);
          part = "";
        }
      }
      if (part) put(x, x.title.slice(0, 32) + " " + part, at);
      put(x, head + " " + (l.notes?.[x.i] || "").slice(0, 142), start);
    } else {
      const text = x.text.replace(/\s+/g, " ").trim();
      const count = text.length;
      for (let i = 0; i < Math.max(1, count); i += 174)
        put(x, head.slice(0, 85) + " " + text.slice(i, i + 198), x.atMs);
    }
    if (x.m.note || x.m.question || x.m.answer)
      put(
        x,
        [head, x.m.question, x.m.answer, x.m.note].filter(Boolean).join(" "),
      );
  }
  return parts;
}
function decode(s) {
  const b = Buffer.from(s, "base64");
  if (b.length !== 2048) throw Error("向量格式错误");
  return new Float32Array(b.buffer, b.byteOffset, 512);
}
const indexes = new Map();
export function prepare(home, id, docs, state, data) {
  if (!enabled) return;
  const revision = JSON.stringify([
    docs.map((d) => [
      d.id,
      d.created,
      d.pages.length,
      d.pages.filter((p) => p.ocrDone).length,
    ]),
    state.exam,
    state.marks &&
      Object.entries(state.marks).map(([k, m]) => [
        k,
        m.title,
        m.note,
        m.answer,
        m.question,
        m.ocr,
      ]),
    data?.version,
  ]);
  const existing = indexes.get(id);
  if (existing?.revision === revision) return existing;
  const dir = path.join(home, "vectors");
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = path.join(dir, id + "-bge15.jsonl");
  const parts = chunks(docs, state, data);
  const index = { parts, revision, count: 0, failed: false };
  indexes.set(id, index);
  index.work = (async () => {
    const map = new Map();
    if (fs.existsSync(file))
      for (const line of fs.readFileSync(file, "utf8").split("\n")) {
        try {
          if (line) {
            const [key, value] = JSON.parse(line);
            map.set(key, decode(value));
          }
        } catch {}
      }
    for (const p of parts)
      if (map.has(p.hash)) {
        p.v = map.get(p.hash);
        index.count++;
      }
    const missing = parts
      .filter((p) => !p.v)
      .sort((a, b) => a.text.length - b.text.length);
    for (let i = 0; i < missing.length; i += 16) {
      if (indexes.get(id) !== index) return;
      const batch = missing.slice(i, i + 16);
      const vectors = await encode(batch.map((x) => x.text));
      let lines = "";
      batch.forEach((p, j) => {
        p.v = decode(vectors[j]);
        index.count++;
        lines += JSON.stringify([p.hash, vectors[j]]) + "\n";
      });
      fs.appendFileSync(file, lines, { mode: 0o600 });
    }
  })().catch((e) => {
    console.warn(e.message);
    index.failed = true;
  });
  return index;
}
export async function nearest(index, q) {
  if (!index?.count || index.failed || !q.trim()) return [];
  const [v] = await encode([q.slice(0, 320).toWellFormed()]);
  const a = decode(v);
  const best = new Map();
  for (const { key, v: b, time, text } of index.parts) {
    if (!b) continue;
    let score = 0;
    for (let i = 0; i < 512; i++) score += a[i] * b[i];
    if (!best.has(key) || best.get(key).score < score)
      best.set(key, { key, time, text, score });
  }
  return [...best.values()].sort((a, b) => b.score - a.score).slice(0, 65);
}
