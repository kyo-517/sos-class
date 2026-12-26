// Portable decoder for platforms without AVFoundation or Vision. One bounded
// stream, with the same timestamped records as media.swift. No network input.
import { spawn } from "node:child_process";
import { once } from "node:events";
import path from "node:path";
import { ffmpeg } from "./media-tools.js";
const [, , file, mode] = process.argv;
const audio = mode === "audio";
const stable = mode === "stable";
const step = stable ? 10 : 6;
const output = audio
  ? [
      "-vn",
      "-af",
      "aresample=async=1000:first_pts=0",
      "-ac",
      "1",
      "-ar",
      "16000",
      "-f",
      "f32le",
    ]
  : [
      "-an",
      "-vf",
      `fps=1/${step}:start_time=0:round=up,scale='min(iw,1280)':-2`,
      "-c:v",
      "mjpeg",
      "-q:v",
      "4",
      "-f",
      "image2pipe",
    ];
const child = spawn(
  ffmpeg,
  [
    "-nostdin",
    "-hide_banner",
    "-protocol_whitelist",
    "file,pipe",
    "-threads",
    "3",
    "-i",
    file,
    ...output,
    "pipe:1",
  ],
  { stdio: ["ignore", "pipe", "pipe"], windowsHide: true },
);
const done = once(child, "close").catch(() => [-1]);
let header = "",
  total = 0;
child.stderr.on("data", (chunk) => {
  if (total || header.length > 32768) return;
  header += chunk;
  const m = header.match(/Duration: (\d+):(\d+):([\d.]+)/);
  if (m) total = Math.round((+m[1] * 3600 + +m[2] * 60 + +m[3]) * 1000);
});
async function send(row) {
  if (!process.stdout.write(JSON.stringify({ total, ...row }) + "\n"))
    await once(process.stdout, "drain");
}
let worker;
async function run() {
  let buf = Buffer.alloc(0),
    offset = 0,
    frames = 0;
  const candidates = [];
  const jpeg = audio ? null : (await import("jpeg-js")).default;
  for await (const chunk of child.stdout) {
    buf = Buffer.concat([buf, chunk]);
    if (audio) {
      while (buf.length >= 16 * 64000) {
        let cut = 15 * 64000,
          best = Infinity;
        const samples = new Float32Array(
          buf.buffer,
          buf.byteOffset,
          16 * 16000,
        );
        for (let i = 11 * 16000; i < 16 * 16000 - 1920; i += 640) {
          let sum = 0;
          for (let j = i; j < i + 1920; j++) sum += Math.abs(samples[j]);
          if (sum < best) {
            best = sum;
            cut = (i + 960) * 4;
          }
        }
        await send({
          time: offset / 64,
          pcm: buf.subarray(0, cut).toString("base64"),
        });
        buf = buf.subarray(cut);
        offset += cut;
      }
      continue;
    }
    if (buf.length > 8 * 1024 * 1024) throw Error("画面过大");
    let end;
    while ((end = buf.indexOf(Buffer.from([255, 217]))) >= 0) {
      const frame = buf.subarray(0, end + 2);
      buf = buf.subarray(end + 2);
      const time = frames++ * step * 1000;
      const { width, height, data } = jpeg.decode(frame, {
        maxResolutionInMP: 12,
        maxMemoryUsageInMB: 192,
      });
      const pixels = new Uint8Array(96 * 54);
      for (let y = 0; y < 54; y++)
        for (let x = 0; x < 96; x++) {
          const p =
            (Math.floor((y * height) / 54) * width +
              Math.floor((x * width) / 96)) *
            4;
          pixels[y * 96 + x] = (data[p] + 2 * data[p + 1] + data[p + 2]) / 4;
        }
      while (candidates.length && time - candidates[0].time > 90000)
        candidates.shift();
      const prev = candidates.find((c) => {
        let delta = 0;
        for (let i = 0; i < 96 * 46; i++)
          delta += Math.abs(c.pixels[i] - pixels[i]);
        return delta < 96 * 46 * 10;
      });
      const shot = prev || { time, pixels, seen: 0 };
      if (!prev) candidates.push(shot);
      if (++shot.seen !== (stable ? 3 : 1)) continue;
      if (!worker) {
        const { createWorker } = await import("tesseract.js");
        worker = await createWorker(["chi_sim", "eng"], 1, {
          langPath: path.resolve("runtime/ocr"),
          cacheMethod: "none",
        });
      }
      const result = await worker.recognize(frame);
      const text = result.data.text.trim().replace(/\s+/g, " ").slice(0, 450);
      if (text.length < 5) continue;
      await send({ time: shot.time, text, jpg: frame.toString("base64") });
    }
  }
  const [code] = await done;
  if (code !== 0 && (audio || frames)) throw Error("媒体解码失败");
  if (audio) {
    if (!total || (!offset && !buf.length)) throw Error("未识别到有效音轨");
    if (buf.length)
      await send({ time: offset / 64, pcm: buf.toString("base64") });
  }
}
process.once("exit", () => child.kill());
process.once("SIGTERM", () => {
  child.kill();
  process.exit(1);
});
try {
  await run();
} catch (e) {
  child.kill();
  await send({ error: e.message });
  process.exitCode = 1;
} finally {
  await worker?.terminate();
}
