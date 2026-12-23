import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { transcribe } from "./speech.js";

export const media = path.resolve(".local/media");
export const frameDir = (home, id) => path.join(home, "frames", id);
export async function batch(req, res, url, home, id) {
  const ext = url.searchParams.get("ext")?.toLowerCase();
  if (
    !["m4a", "mp3", "mp4", "mov", "m4v", "wav", "aac", "aiff", "ts"].includes(
      ext,
    )
  )
    throw Error("请选择 MP4、MOV、M4A、MP3、AAC、AIFF 或 WAV");
  const max = 10 * 1024 ** 3;
  if (+req.headers["content-length"] > max) throw Error("单个音视频最多 10 GB");
  const temp = fs.mkdtempSync(path.join(tmpdir(), "sos-class-"));
  let file = path.join(temp, "replay." + ext);
  const children = new Set();
  const emit = (data) => {
    if (!res.destroyed) res.write(JSON.stringify(data) + "\n");
  };
  const cancel = () => {
    for (const p of children) p.kill();
  };
  res.once("close", cancel);
  async function processTrack(mode) {
    const child = spawn(media, [file, mode], {
      stdio: ["ignore", "pipe", "ignore"],
    });
    children.add(child);
    const done = once(child, "close").catch(() => [-1]);
    let rows = 0;
    // Pause stdout between ASR blocks so the decoder cannot queue a whole lecture.
    const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
    for await (const line of lines) {
      if (res.destroyed) return;
      const { time, total, error, pcm, text, jpg } = JSON.parse(line);
      if (error) throw Error(error);
      rows++;
      if (pcm) {
        const data = Buffer.from(pcm, "base64");
        const { segments } = await transcribe(data);
        emit({
          progress: Math.min(
            100,
            Math.floor(((time + data.length / 64) * 100) / total),
          ),
          total,
          cues: segments.map((s) => ({
            ...s,
            time: s.time + time,
            end: s.end + time,
          })),
        });
      } else {
        let image;
        if (jpg) {
          const dir = frameDir(home, id);
          fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
          image = randomUUID();
          fs.writeFileSync(
            path.join(dir, image + ".jpg"),
            Buffer.from(jpg, "base64"),
            { mode: 0o600 },
          );
        }
        emit({ total, slide: { time, text, image } });
      }
    }
    const [code] = await done;
    children.delete(child);
    if (code !== 0 || (!rows && mode === "audio"))
      throw Error("无法完成解码，请检查本地媒体格式。");
  }
  try {
    const f = await fs.promises.open(file, "wx", 0o600);
    let size = 0;
    try {
      for await (const chunk of req) {
        if ((size += chunk.length) > max) throw Error("文件过大");
        await f.writeFile(chunk);
      }
    } finally {
      await f.close();
    }
    if (res.destroyed) return;
    res.writeHead(200, {
      "Content-Type": "application/x-ndjson",
      "Cache-Control": "no-store",
    });
    emit({ progress: 0 });
    if (ext === "ts") {
      const ffmpeg = path.resolve(
        "node_modules/@ffmpeg-installer/darwin-arm64/ffmpeg",
      );
      if (!fs.existsSync(ffmpeg))
        throw Error("未安装 TS 转封装组件，请导入 MP4");
      const output = path.join(temp, "lecture.mp4");
      const proc = spawn(
        ffmpeg,
        [
          "-nostdin",
          "-loglevel",
          "error",
          "-protocol_whitelist",
          "file",
          "-f",
          "mpegts",
          "-i",
          file,
          "-map",
          "0:v:0?",
          "-map",
          "0:a:0",
          "-c",
          "copy",
          output,
        ],
        { stdio: "ignore" },
      );
      children.add(proc);
      const [code] = await once(proc, "close");
      children.delete(proc);
      if (code !== 0)
        throw Error("该 TS 文件无法转封装为 MP4，请检查文件是否完整。");
      file = output;
    }
    await Promise.all([
      processTrack("audio"),
      ...(url.searchParams.get("slides") === "1"
        ? [processTrack("frames")]
        : []),
    ]);
    emit({ done: true });
  } catch (e) {
    if (!res.headersSent) throw e;
    emit({ error: e.message });
  } finally {
    cancel();
    fs.rmSync(temp, { recursive: true, force: true });
    if (res.headersSent) res.end();
  }
}
