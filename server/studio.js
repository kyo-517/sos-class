import fs from "node:fs";
import { replayFrames } from "./replay-doc.js";
import { replaySource } from "../src/replay.ts";
import path from "node:path";
import { pipeline } from "node:stream";

export function studioDir(home, id) {
  if (!/^[a-z0-9-]+$/.test(id)) throw Error("无效工作区");
  return path.join(home, "studio", id);
}
const manifests = new Map();
export function bundle(dir) {
  const file = path.join(dir, "index.json");
  if (!fs.existsSync(file)) return null;
  const version = fs.statSync(file).mtimeMs;
  if (manifests.get(file)?.version !== version)
    manifests.set(file, {
      version,
      data: JSON.parse(fs.readFileSync(file, "utf8")),
    });
  return manifests.get(file).data;
}

// Files are prepared locally, never resolved from a path sent by the browser.
const mediaTypes = {
  m4a: "audio/mp4",
  jpg: "image/jpeg",
  png: "image/png",
  vtt: "text/vtt; charset=utf-8",
  md: "text/plain; charset=utf-8",
};
export function streamFile(req, res, file, type) {
  if (!fs.existsSync(file) || !fs.lstatSync(file).isFile()) {
    res.writeHead(404);
    return res.end();
  }
  const size = fs.statSync(file).size;
  res.setHeader("Content-Type", type);
  res.setHeader("Accept-Ranges", "bytes");
  let start = 0,
    end = size - 1;
  if (req.headers.range) {
    const r = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
    if (r && (r[1] || r[2])) {
      start = r[1] ? Number(r[1]) : Math.max(0, size - Number(r[2]));
      if (r[1] && r[2]) end = Math.min(end, Number(r[2]));
    } else start = size;
    if (start > end) {
      res.writeHead(416, { "Content-Range": "bytes */" + size });
      return res.end();
    }
    res.statusCode = 206;
    res.setHeader("Content-Range", "bytes " + start + "-" + end + "/" + size);
  }
  res.setHeader("Content-Length", end - start + 1);
  if (req.method === "HEAD" || size === 0) return res.end();
  pipeline(fs.createReadStream(file, { start, end }), res, () => {});
}
export function studioAsset(req, res, dir, key) {
  if (!/^[a-zA-Z0-9_-]+\.(m4a|jpg|png|vtt|md)$/.test(key || ""))
    throw Error("资源名称无效");
  const ext = key.split(".").pop();
  if (["vtt", "md"].includes(ext))
    res.setHeader("Content-Disposition", 'attachment; filename="' + key + '"');
  return streamFile(req, res, path.join(dir, key), mediaTypes[ext]);
}
// Match the prepared lecture number to its slide deck. A deck can have multiple recordings.
export function addStudyData(docs, data) {
  if (!data) return;
  const decks = new Map();
  for (const doc of docs) {
    const id = doc.name.match(/^S(\d+)(?!\d)/i);
    if (doc.ext === "pdf" && id) decks.set(+id[1], doc);
  }
  const prepared = new Set();
  for (const l of data.lessons || []) {
    const idx = docs.findIndex((x) => x.ext === "lesson" && x.base === l.base);
    if (idx >= 0) {
      const pages = docs[idx].pages.map((p, i) => ({
        ...p,
        concepts: (l.sections?.[i]?.[3] || [])
          .map((k) => data.graph?.[k]?.label)
          .filter(Boolean),
      }));
      docs[idx] = {
        ...docs[idx],
        track: l.n,
        lecture: l.num,
        pages,
        room: replaySource(l.room) ? l.room : docs[idx].room,
        studioAudio: /^\d+[A-Za-z]?$/.test(l.sn) ? l.sn + ".m4a" : undefined,
        frames: l.slides?.length
          ? replayFrames(l.slides.map(([time, image]) => ({ time, image })))
          : docs[idx].frames,
      };
    }
    const deck = decks.get(l.num);
    if (!deck) continue;
    if (!prepared.has(deck)) {
      deck.pages = deck.pages.map((p) => ({ ...p, moments: [] }));
      deck.lecture = l.num;
      prepared.add(deck);
    }
    function add(page, time, kind) {
      const arr = deck.pages[page - 1]?.moments;
      if (!arr || !Number.isFinite(time) || time < 0 || time >= l.total) return;
      if (
        arr.some(
          (r) =>
            r.track === l.n &&
            (Math.abs(r.time - time) < 45000 || kind === "section"),
        )
      )
        return;
      arr.push({ track: l.n, time, kind });
    }
    for (const [time, , page] of l.slides || []) add(page, time, "slide");
    for (const [time, , , , page] of l.sections || [])
      add(page, time, "section");
  }
  for (const g of Object.values(data.graph || {}))
    for (const [num, page] of g.pages || []) {
      const p = decks.get(num)?.pages[page - 1];
      if (p?.moments)
        p.concepts = [...new Set([...(p.concepts || []), g.label])];
    }
  if (data.cards?.length)
    docs.push({
      name: data.title + " · 精选自测",
      ext: "quiz",
      id: "studio-quiz",
      course: "课堂复习",
      created: data.version,
      pages: data.cards,
    });
}
