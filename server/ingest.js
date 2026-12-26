import { mediaName } from "./course.js";
import { align } from "./align.js";
// Process course media from configured inboxes. No browser session data or remote URLs.
import fs from "node:fs";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { once } from "node:events";
import { chapters } from "../src/chapters.ts";
import { readTime, stamp } from "../src/replay.ts";
import { role, isScope } from "../src/exam.ts";
import { parse } from "./agent.js";
import { transcribe, available } from "./speech.js";
import { ffmpeg, hasMedia, mediaReader } from "./media-tools.js";
const formats = /\.(mp4|m4a|mp3|wav|mov|aac|m4v|ts|vtt|srt)$/i;
export function replayCapabilities() {
  const media = fs.existsSync(ffmpeg) && hasMedia;
  return { media, transcribe: media && available };
}
const jobs = new Map(),
  seen = new Map();
export function courseFor(name, workspace) {
  if (
    workspace &&
    name.startsWith(mediaName(workspace)) &&
    /^20\d\d-\d\d-\d\d(?:第\d+(?:[-–]\d+)?节)?(?: \(\d+\))?\.[^.]+$/.test(
      name.slice(mediaName(workspace).length),
    ) &&
    formats.test(name)
  )
    return workspace;
  const m = name.match(
    /^(机器学习|计算机数学基础(?:I|Ⅰ|1)?|数学分析)(?:[ _-]*)(20\d\d-\d\d-\d\d)(?:第\d+[-–]\d+节)?(?: \(\d+\))?\.(?:mp4|m4a|mp3|wav|mov|aac|m4v|ts|vtt|srt)$/i,
  );
  return m ? (m[1] === "机器学习" ? "机器学习" : "数学分析") : "";
}
function write(file, data) {
  fs.writeFileSync(file + ".tmp", JSON.stringify(data), { mode: 0o600 });
  fs.renameSync(file + ".tmp", file);
}
export function inbox(home, id) {
  return path.join(home, "inbox", id);
}
export function jobStatus(home, id) {
  const dir = inbox(home, id);
  const current = [...jobs.values()].filter((j) => j.id === id);
  return {
    dir,
    jobs: current.map(({ name, progress, status }) => ({
      name,
      progress,
      status,
    })),
  };
}
// Both platform captions and local transcription need a seekable recording.
// Publish it atomically, before the staging video is eligible for cleanup.
async function extractAudio(file, output) {
  if (!fs.statSync(output, { throwIfNoEntry: false })?.size) {
    if (!fs.existsSync(ffmpeg)) throw Error("请检查本地音频提取组件");
    const child = spawn(
      ffmpeg,
      [
        "-nostdin",
        "-loglevel",
        "error",
        "-protocol_whitelist",
        "file,pipe",
        "-i",
        file,
        "-map",
        "0:a:0",
        "-vn",
        "-af",
        "aresample=async=1000:first_pts=0",
        "-ac",
        "1",
        "-ar",
        "16000",
        "-c:a",
        "aac",
        "-b:a",
        "56k",
        "-y",
        output + ".tmp.m4a",
      ],
      { stdio: "ignore" },
    );
    const [code] = await once(child, "close");
    if (
      code !== 0 ||
      !fs.statSync(output + ".tmp.m4a", { throwIfNoEntry: false })?.size
    )
      throw Error("音轨无法解码，请核对完整性");
    fs.chmodSync(output + ".tmp.m4a", 0o600);
    fs.renameSync(output + ".tmp.m4a", output);
  }
}
async function mediaCues(output, job) {
  if (!available || !hasMedia)
    throw Error("请检查本地语音识别与媒体组件");
  const reader = mediaReader(output, "audio");
  const exit = once(reader, "close").catch(() => [-1]);
  const cues = [];
  let total = 0,
    end = 0;
  try {
    for await (const line of createInterface({ input: reader.stdout })) {
      const row = JSON.parse(line);
      if (row.error) throw Error(row.error);
      total = row.total;
      const data = Buffer.from(row.pcm, "base64");
      const { segments } = await transcribe(data);
      cues.push(
        ...segments.map((v) => ({
          ...v,
          time: v.time + row.time,
          end: v.end + row.time,
        })),
      );
      end = row.time + data.length / 64;
      job.progress = Math.min(99, Math.floor((100 * end) / total));
    }
  } catch (e) {
    if (reader.exitCode === null) reader.kill();
    throw e;
  }
  if ((await exit)[0] !== 0 || end < total - 2500)
    throw Error("音频读取不完整，未发布");
  return { cues, total };
}
// Only frames that remain readable for at least 20 seconds and have distinct text survive.
export async function stableSlides(file, dir) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const proc = mediaReader(file, "stable");
  const done = once(proc, "close").catch(() => [-1]);
  const slides = [];
  const seen = [];
  try {
    for await (const line of createInterface({ input: proc.stdout })) {
      const row = JSON.parse(line);
      if (row.error) throw Error(row.error);
      if (!row.jpg || !row.text || slides.length >= 120) continue;
      const t = row.text.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]/g, "");
      const grams = new Set(
        Array.from(t.slice(2), (_, i) => t.slice(i, i + 3)),
      );
      if (
        grams.size < 8 ||
        seen.some(
          (s) =>
            [...grams].filter((w) => s.has(w)).length >
            0.8 * Math.min(s.size, grams.size),
        )
      )
        continue;
      seen.push(grams);
      const image = randomUUID();
      fs.writeFileSync(
        path.join(dir, image + ".jpg"),
        Buffer.from(row.jpg, "base64"),
        { mode: 0o600 },
      );
      slides.push({ time: row.time, text: row.text, image });
    }
    if ((await done)[0] !== 0) throw Error("课件画面分析未完成");
    return slides.sort((a, b) => a.time - b.time);
  } catch (e) {
    proc.kill();
    throw e;
  }
}
export async function importOne(
  home,
  id,
  file,
  docs,
  state,
  job,
  compact = false,
) {
  const dir = path.join(home, "replays", id);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const title = path.parse(file).name;
  const key = title.match(/20\d\d-\d\d-\d\d第\d+(?:-\d+)?节$/)?.[0];
  let entry;
  if (compact && key) {
    const schedule = path.join(home, "semester", id, "schedule.json");
    if (fs.existsSync(schedule))
      entry = JSON.parse(fs.readFileSync(schedule, "utf8")).items[key];
  }
  // Preserve the old chapter boundaries, links and notes even if the
  // platform has revised its captions since the initial sync.
  if (entry?.restoreBase && file.endsWith(".mp4")) {
    const base = entry.restoreBase;
    if (!/^replay-[a-f0-9]{20}-\d{13}$/.test(base))
      throw Error("原课次编号无效");
    const dest = path.join(dir, base + ".lesson.json");
    const prior = JSON.parse(fs.readFileSync(dest, "utf8"));
    if (
      !prior.compact ||
      prior.title !== title ||
      (prior.room && prior.room !== entry.room) ||
      fs.statSync(file).size !== entry.total
    )
      throw Error("原声与原课次不一致，保留缓存");
    await extractAudio(file, path.join(dir, base + ".m4a"));
    Object.assign(prior, {
      recording: true,
      mediaExt: "m4a",
      room: entry.room || prior.room,
    });
    write(dest, prior);
    return prior;
  }
  const hash = createHash("sha256");
  for await (const b of fs.createReadStream(file)) hash.update(b);
  const sidecar =
    compact && file.endsWith(".mp4") && fs.existsSync(file + ".captions");
  if (sidecar) hash.update(fs.readFileSync(file + ".captions"));
  const digest = hash.digest("hex");
  const base =
    "replay-" +
    digest.slice(0, 20) +
    "-" +
    String((parseInt(digest.slice(0, 10), 16) % 9000000000000) + 1000000000000);
  const dest = path.join(dir, base + ".lesson.json");
  const audio = path.join(dir, base + ".m4a");
  const ext = path.extname(file).slice(1).toLowerCase();
  const subtitle = ["srt", "vtt"].includes(ext);
  if (fs.existsSync(dest)) {
    const prior = JSON.parse(fs.readFileSync(dest, "utf8"));
    if (prior.compact && !subtitle) {
      await extractAudio(file, audio);
      if (!prior.recording) {
        Object.assign(prior, { recording: true, mediaExt: "m4a" });
        write(dest, prior);
      }
    }
    if (prior.compact || !compact) return prior;
    throw Error("已有同内容的本地资料，保留原件");
  }
  if (!subtitle) await extractAudio(file, audio);
  let cues, total;
  if (subtitle || sidecar) {
    const pages = await parse(
      await fs.promises.readFile(sidecar ? file + ".captions" : file),
      sidecar ? "vtt" : ext,
    );
    cues = pages.map((p) => ({
      text: p.text,
      time: readTime(p.stamp),
      end: readTime(p.endStamp),
    }));
    total = cues.at(-1)?.end;
  } else ({ cues, total } = await mediaCues(audio, job));
  if (!cues?.length || !total) throw Error("没有识别到可用讲解");
  const folder = path.join(home, "subtitles", id);
  fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
  const output = path.join(folder, title + ".vtt");
  const vtt =
    "WEBVTT\n\n" +
    cues
      .map(
        (c) =>
          stamp(c.time) +
          " --> " +
          stamp(c.end ?? c.time + 2000) +
          "\n" +
          c.text +
          "\n",
      )
      .join("\n");
  fs.writeFileSync(output + ".tmp", vtt, { mode: 0o600 });
  fs.renameSync(output + ".tmp", output);
  const pool = docs.filter(
    (d) => role(d, state) !== "仅阅读" && !isScope(role(d, state)),
  );
  const slides =
    compact && !subtitle
      ? await stableSlides(file, path.join(home, "frames", id))
      : [];
  const parts = chapters(cues, [], slides, pool, "", total);
  for (const part of parts) {
    const frame = slides.find(
      (slide) =>
        slide.time >= readTime(part.start) && slide.time < readTime(part.stop),
    );
    if (frame) {
      part.image = frame.image;
      part.note += "\n" + frame.text;
    }
  }
  if (!parts.length) throw Error("无法分章");
  align(parts, pool, slides);
  const info = {
    title,
    automatic: true,
    compact,
    room: entry?.room,
    recording: !subtitle,
    mediaExt: subtitle ? undefined : "m4a",
    chapters: parts,
    details: { total, cues, slides, markers: [] },
  };
  write(dest, info);
  return info;
}
let serial = Promise.resolve();
export function watchInboxes(home, spaces, index, stateFor) {
  const config = path.join(home, "replay-inboxes.json");
  const inspect = () => {
    let routes = {};
    try {
      routes = JSON.parse(fs.readFileSync(config, "utf8"));
    } catch {}
    for (const s of spaces) {
      if (s.id === "demo") continue;
      const root = inbox(home, s.id);
      fs.mkdirSync(root, { recursive: true, mode: 0o700 });
      const extra = routes[s.id];
      const optional = extra?.directory || extra?.pausedDirectory;
      const staging = path.join(home, "staging", s.id);
      for (const dir of new Set([
        root,
        staging,
        ...(optional ? [optional] : []),
      ])) {
        if (!fs.existsSync(dir)) continue;
        let entries;
        try {
          entries = fs.readdirSync(dir);
        } catch {
          continue;
        }
        for (const name of entries) {
          if (
            !formats.test(name) ||
            name.startsWith(".") ||
            (dir !== root && courseFor(name, s.name) !== s.name)
          )
            continue;
          const file = path.join(dir, name);
          const st = fs.lstatSync(file, { throwIfNoEntry: false });
          if (!st) continue;
          if (!st.isFile() || !st.size || st.size > 10 * 1024 ** 3) continue;
          const version = st.size + "-" + st.mtimeMs;
          if (seen.get(file) !== version) {
            seen.set(file, version);
            continue;
          }
          const last = jobs.get(file);
          if (
            last?.version === version &&
            (!last.retryAfter ||
              Date.now() < last.retryAfter ||
              last.attempts >= 3)
          )
            continue;
          const job = {
            id: s.id,
            name,
            version,
            attempts: last?.version === version ? last.attempts + 1 : 1,
            status: "排队中",
            progress: 0,
          };
          jobs.set(file, job);
          serial = serial
            .then(async () => {
              job.status = "处理中";
              const { docs } = await index(s);
              const compact = dir === staging;
              const info = await importOne(
                home,
                s.id,
                file,
                docs,
                stateFor(s),
                job,
                compact,
              );
              const updated = await index(s);
              if (compact) {
                const out = path.join(
                  home,
                  "subtitles",
                  s.id,
                  info.title + ".vtt",
                );
                if (
                  !info.compact ||
                  !info.details?.cues?.length ||
                  !updated.docs.some(
                    (d) =>
                      d.ext === "lesson" &&
                      d.name === info.title &&
                      (name.endsWith(".vtt") ||
                        (d.recording &&
                          fs.statSync(
                            path.join(home, "replays", s.id, d.base + ".m4a"),
                            { throwIfNoEntry: false },
                          )?.size > 0)) &&
                      d.pages.length === info.chapters.length,
                  ) ||
                  !fs.existsSync(out) ||
                  fs.readFileSync(out, "utf8").split("-->").length - 1 !==
                    info.details.cues.length
                )
                  throw Error("字幕核验未通过，保留缓存");
                const now = fs.lstatSync(file);
                if (
                  !fs.existsSync(
                    path.join(home, "semester", s.id, "schedule.json"),
                  )
                )
                  throw Error("找不到课次记录，保留缓存");
                const manifest = JSON.parse(
                  fs.readFileSync(
                    path.join(home, "semester", s.id, "schedule.json"),
                    "utf8",
                  ),
                );
                const entry =
                  manifest.items[info.title.slice(mediaName(s.name).length)];
                if (
                  entry?.status !== "已保存" ||
                  (!name.endsWith(".vtt") && entry.total !== st.size)
                )
                  throw Error("缓存与课次不一致，保留原件");
                if (
                  now.isFile() &&
                  now.ino === st.ino &&
                  now.size === st.size &&
                  now.mtimeMs === st.mtimeMs &&
                  name === info.title + path.extname(file)
                ) {
                  fs.unlinkSync(file);
                  if (name.endsWith(".mp4"))
                    fs.rmSync(file + ".captions", { force: true });
                }
              }
              job.status = "已入库";
              job.progress = 100;
            })
            .catch((e) => {
              job.retryAfter = Date.now() + 120000;
              job.status = "未完成 · " + e.message.slice(0, 80);
            });
        }
      }
    }
  };
  function tick() {
    try {
      inspect();
    } catch {
      console.warn("回放收件箱暂不可用");
    }
  }
  tick();
  setInterval(tick, 8000).unref();
}

// A short preview is kept separate from published VTTs and never counts as a
// completed lesson. A media fragment may lack a decodable index until the end.
export function previewDir(home, id) {
  return path.join(home, "previews", id);
}
export async function previewPartial(home, s, key, docs, state) {
  if (!/^20\d\d-\d\d-\d\d第\d{1,2}(?:-\d{1,2})?节$/.test(key))
    throw Error("课次格式无效");
  const root = previewDir(home, s.id);
  const file = path.join(home, "semester", s.id, key + ".part");
  const preview = path.join(root, key + ".json");
  const title = mediaName(s.name) + key;
  if (
    fs.existsSync(preview) ||
    fs.existsSync(path.join(home, "subtitles", s.id, title + ".vtt"))
  )
    return;
  const source = fs.lstatSync(file);
  if (!source.isFile() || source.size < 32 * 1024 ** 2) return;
  fs.mkdirSync(root, { mode: 0o700, recursive: true });
  const tmp = fs.mkdtempSync(path.join(root, ".work-"));
  try {
    const mp4 = path.join(tmp, title + ".mp4");
    const child = spawn(
      ffmpeg,
      [
        "-nostdin",
        "-loglevel",
        "quiet",
        "-protocol_whitelist",
        "file,pipe",
        "-i",
        file,
        "-map",
        "0:v:0?",
        "-map",
        "0:a:0",
        "-t",
        "600",
        "-c",
        "copy",
        mp4,
      ],
      { stdio: "ignore" },
    );
    if ((await once(child, "close"))[0] !== 0)
      throw Error("等待可解码的回放分片");
    const info = await importOne(tmp, s.id, mp4, docs, state, {}, true);
    if (!info?.details?.cues?.length || info.details.total < 60000) return;
    const plan = JSON.parse(
      fs.readFileSync(
        path.join(home, "semester", s.id, "schedule.json"),
        "utf8",
      ),
    );
    info.room = plan.items[key].room;
    info.preview = true;
    info.recording = false;
    info.original = title;
    info.title =
      "转写中 · " +
      title +
      " · 前 " +
      Math.floor(info.details.total / 60000) +
      " 分钟";
    const images = path.join(home, "frames", s.id);
    fs.mkdirSync(images, { mode: 0o700, recursive: true });
    for (const slide of info.details.slides) {
      const f = slide.image + ".jpg";
      fs.renameSync(path.join(tmp, "frames", s.id, f), path.join(images, f));
    }
    fs.copyFileSync(
      path.join(tmp, "subtitles", s.id, title + ".vtt"),
      path.join(root, key + ".vtt"),
    );
    write(preview, info);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
export function watchPreviews(home, spaces, index, stateFor) {
  const attempts = new Map();
  let busy = false;
  async function poll() {
    if (busy) return;
    busy = true;
    try {
      for (const s of spaces) {
        const root = path.join(home, "semester", s.id);
        if (!fs.existsSync(root)) continue;
        for (const name of fs.readdirSync(root)) {
          if (!name.endsWith(".part")) continue;
          const key = name.slice(0, -5),
            file = path.join(root, name);
          if (fs.existsSync(path.join(previewDir(home, s.id), key + ".json")))
            continue;
          const stat = fs.lstatSync(file);
          if (
            !stat.isFile() ||
            stat.size < (attempts.get(file) || 0) + 32 * 1024 ** 2
          )
            continue;
          attempts.set(file, stat.size);
          const { docs } = await index(s);
          await previewPartial(home, s, key, docs, stateFor(s));
        }
      }
    } catch {
      console.warn("等待更多可解码的回放分片");
    } finally {
      busy = false;
    }
  }
  setTimeout(poll, 2500).unref();
  setInterval(poll, 45000).unref();
}
