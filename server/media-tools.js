import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";

const bundled = path.resolve(
  "runtime",
  process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg",
);
export const ffmpeg = fs.existsSync(bundled)
  ? bundled
  : path.resolve("node_modules/@ffmpeg-installer/darwin-arm64/ffmpeg");
const apple = path.resolve(".local/media");
export const portableOcr =
  fs.existsSync("runtime/ocr/chi_sim.traineddata.gz") &&
  fs.existsSync("runtime/ocr/eng.traineddata.gz");
export const hasMedia =
  fs.existsSync(apple) || (fs.existsSync(ffmpeg) && portableOcr);

export function mediaReader(file, mode) {
  const options = { stdio: ["ignore", "pipe", "ignore"], windowsHide: true };
  return fs.existsSync(apple)
    ? spawn(apple, [file, mode], options)
    : spawn(process.execPath, ["server/media-worker.js", file, mode], options);
}
