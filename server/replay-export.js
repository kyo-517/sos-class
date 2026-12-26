import fs from "node:fs";
import path from "node:path";
import { strToU8, zipSync } from "fflate";
import { stamp } from "../src/replay.ts";

export function replayExport(home, id, base) {
  if (!/^replay-[a-f0-9]{20}-\d{13}$/.test(base)) throw Error("课次编号无效");
  const info = JSON.parse(
    fs.readFileSync(
      path.join(home, "replays", id, base + ".lesson.json"),
      "utf8",
    ),
  );
  if (!info.compact || path.basename(info.title) !== info.title)
    throw Error("请选择已同步的课次");
  const files = {
    "字幕.vtt": fs.readFileSync(
      path.join(home, "subtitles", id, info.title + ".vtt"),
    ),
  };
  const index = [];
  for (const slide of info.details.slides || []) {
    if (!/^[a-f0-9-]{36}$/.test(slide.image) || !Number.isFinite(slide.time))
      throw Error("课件索引异常");
    const time = stamp(slide.time);
    const name =
      String(index.length + 1).padStart(3, "0") +
      "_" +
      time.replaceAll(":", "-") +
      ".jpg";
    files["课件/" + name] = fs.readFileSync(
      path.join(home, "frames", id, slide.image + ".jpg"),
    );
    index.push([time, name, slide.text].join("\t"));
  }
  if (index.length) files["课件时间轴.txt"] = strToU8(index.join("\n"));
  return zipSync(files, { level: 0 });
}
