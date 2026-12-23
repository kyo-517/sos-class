import type { Cue } from "./replay";
import type { Marker } from "./chapters";

export async function readLesson(
  file: File,
  space: string,
  slides: boolean,
  signal: AbortSignal,
  report: (s: string) => void,
) {
  const r = await fetch(
    "/api/batch?space=" +
      space +
      "&ext=" +
      encodeURIComponent(file.name.split(".").at(-1)!) +
      "&slides=" +
      Number(slides),
    { method: "POST", headers: { "X-Study": "1" }, signal, body: file },
  );
  if (!r.ok) throw Error((await r.json()).error);
  const reader = r.body!.pipeThrough(new TextDecoderStream()).getReader();
  const cues: Cue[] = [],
    frames: Marker[] = [];
  let buffer = "",
    finished = false,
    total = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value;
    const lines = buffer.split("\n");
    buffer = lines.pop()!;
    for (const line of lines) {
      const row = JSON.parse(line);
      if (row.error) throw Error(row.error);
      if (row.total) total = row.total;
      if (row.cues) cues.push(...row.cues);
      if (row.slide) frames.push(row.slide);
      if (row.progress !== undefined)
        report(
          row.progress === 100
            ? "正在整理课件画面…"
            : "本机转写 " + row.progress + "% · " + cues.length + " 条字幕",
        );
      if (row.done) finished = true;
    }
  }
  if (!finished) throw Error("转写中断，请检查本机服务。");
  if (!cues.length) throw Error("没有识别到语音，请确认音轨有声。");
  return { cues, frames, total };
}
