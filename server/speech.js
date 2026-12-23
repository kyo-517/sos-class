import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const directory = path.resolve(".local/sensevoice");
const model = path.join(directory, "model.int8.onnx");
const tokens = path.join(directory, "tokens.txt");
let engine, lib;
try {
  if (fs.statSync(model).size === 239233841 && fs.existsSync(tokens))
    lib = require("sherpa-onnx-node");
} catch {}
export const available = Boolean(lib);
let queue = Promise.resolve();
export function transcribe(data) {
  if (!available) throw Error("未安装本地语音识别模型");
  if (!data.length || data.length % 4 || data.length > 16000 * 30 * 4)
    throw Error("音频应为不超过 30 秒的 16 kHz 单声道 PCM");
  const samples = new Float32Array(Uint8Array.from(data).buffer);
  let energy = 0;
  for (const x of samples) energy += x * x;
  if (
    !Number.isFinite(energy) ||
    energy / samples.length < 0.000001 ||
    samples.length < 4800
  )
    return { text: "", segments: [] };
  const task = queue.then(async () => {
    engine ??= await lib.OfflineRecognizer.createAsync({
      featConfig: { sampleRate: 16000, featureDim: 80 },
      modelConfig: {
        senseVoice: { model, language: "auto", useInverseTextNormalization: 1 },
        tokens,
        numThreads: 4,
        provider: "cpu",
        debug: 0,
      },
    });
    const s = engine.createStream();
    s.acceptWaveform({ sampleRate: 16000, samples });
    const result = await engine.decodeAsync(s);
    return splitSpeech(result, samples.length / 16000);
  });
  queue = task.catch(() => {});
  return task;
}

// SenseVoice emits token offsets relative to the current 16 kHz audio block.
export function splitSpeech(result, duration) {
  const text = result.text.replace(/<\|[^|]*\|>/g, "").trim();
  const { tokens = [], timestamps = [] } = result;
  if (
    !text ||
    (result.event && result.event !== "<|Speech|>") ||
    (duration < 2 &&
      text.length <= 3 &&
      !["<|zh|>", "<|en|>"].includes(result.lang))
  )
    return { text: "", segments: [] };
  if (
    !tokens.length ||
    tokens.length !== timestamps.length ||
    tokens.join("").replaceAll("▁", "").replace(/\s/g, "") !==
      text.replace(/\s/g, "")
  )
    return { text, segments: [{ time: 0, end: duration * 1000, text }] };
  const segments = [];
  let start = 0;
  for (let i = 0; i < tokens.length; i++) {
    const seconds = timestamps[i] - timestamps[start];
    if (
      i < tokens.length - 1 &&
      !/[。！？!?]/.test(tokens[i]) &&
      !(seconds > 3.5 && /[，,；;]/.test(tokens[i])) &&
      seconds < 7
    )
      continue;
    const phrase = tokens
      .slice(start, i + 1)
      .join("")
      .replaceAll("▁", " ")
      .trim();
    const time = Math.round(timestamps[start] * 1000);
    const end = Math.round(
      Math.min(timestamps[i + 1] ?? duration, timestamps[i] + 0.65) * 1000,
    );
    if (phrase) segments.push({ text: phrase, time, end });
    start = i + 1;
  }
  return { text, segments };
}
