import { useEffect, useRef, useState } from "react";
import { MonitorPlay, Square, Upload } from "lucide-react";
import { api, rank } from "./core";
import { useStudy } from "./main";

type Cue = { time: number; text: string };
function timecode(ms: number) {
  return new Date(ms).toISOString().slice(11, 23);
}
export default function Capture() {
  const a = useStudy(),
    video = useRef<HTMLVideoElement>(null),
    session = useRef<MediaStream | null>(null);
  const [live, set] = useState(false),
    [cues, append] = useState<Cue[]>([]),
    [slides, record] = useState<Cue[]>([]),
    [msg, tell] = useState("");
  const [top, crop] = useState(72),
    [bottom, end] = useState(100),
    [slideDoc, choose] = useState("");
  const cropRef = useRef([top, bottom]);
  cropRef.current = [top, bottom];
  function stop() {
    session.current?.getTracks().forEach((t) => t.stop());
    session.current = null;
    set(false);
  }
  useEffect(() => () => stop(), []);
  async function start() {
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        audio: false,
        video: true,
      });
      session.current = stream;
      stream.getVideoTracks()[0].onended = stop;
      const v = video.current!;
      v.srcObject = stream;
      await v.play();
      const origin = Date.now();
      set(true);
      tell("");
      append([]);
      record([]);
      let previous: Uint8ClampedArray | undefined;
      const pool = a.all.filter((x) =>
        slideDoc ? x.d.id === slideDoc : x.d.ext === "pdf",
      );
      async function scan() {
        if (stream !== session.current) return;
        try {
          const time = Date.now() - origin;
          function frame(w: number, h: number, y = 0, until = 100) {
            const c = document.createElement("canvas");
            c.width = w;
            c.height = Math.max(1, Math.floor((h * (until - y)) / 100));
            c.getContext("2d")!.drawImage(
              v,
              0,
              (v.videoHeight * y) / 100,
              v.videoWidth,
              (v.videoHeight * (until - y)) / 100,
              0,
              0,
              w,
              c.height,
            );
            return c;
          }
          async function ocr(y: number, b: number) {
            const w = Math.min(v.videoWidth, 1600),
              c = frame(w, (w * v.videoHeight) / v.videoWidth, y, b);
            return (
              await api(
                "ocr?space=" + a.id,
                await new Promise<Blob | null>((resolve) =>
                  c.toBlob(resolve, "image/jpeg", 0.92),
                ),
              )
            ).text as string;
          }
          const [y, b] = cropRef.current,
            txt = await ocr(y, b);
          if (stream !== session.current) return;
          if (txt)
            append((old) =>
              old.at(-1)?.text === txt ? old : [...old, { time, text: txt }],
            );
          const pixels = frame(48, 28, 0, y)
            .getContext("2d")!
            .getImageData(0, 0, 48, Math.floor((28 * y) / 100)).data;
          let diff = 0;
          if (previous?.length === pixels.length)
            for (let j = 0; j < pixels.length; j += 4)
              diff += Math.abs(previous[j] - pixels[j]);
          if (!previous || (diff * 4) / pixels.length > 12) {
            previous = pixels;
            const title = await ocr(0, y);
            const guess = rank(pool, title.slice(0, 100))[0];
            if (stream === session.current)
              record((old) => [
                ...old,
                {
                  time,
                  text:
                    (title.split("\n")[0] || "画面切换") +
                    (guess
                      ? " · 候选 " +
                        guess.d.name +
                        " 第 " +
                        (guess.i + 1) +
                        " 页"
                      : ""),
                },
              ]);
          }
        } catch (e: any) {
          tell(e.message);
          stop();
          return;
        }
        if (stream === session.current) setTimeout(scan, 900);
      }
      scan();
    } catch (e: any) {
      stop();
      tell(e.message);
    }
  }
  async function save() {
    try {
      const timeline = [
        ...cues,
        ...slides.map((s) => ({ ...s, text: "[切页] " + s.text })),
      ].sort((a, b) => a.time - b.time);
      const vtt =
        "WEBVTT\n\n" +
        timeline
          .map(
            (c, i) =>
              timecode(c.time) +
              " --> " +
              timecode(
                Math.max(c.time + 100, timeline[i + 1]?.time || c.time + 2000),
              ) +
              "\n" +
              c.text,
          )
          .join("\n\n");
      const name = "回放-" + Date.now() + ".vtt";
      await api(
        "upload?space=" + a.id + "&name=" + encodeURIComponent(name),
        new Blob([vtt]),
      );
      a.reload();
      tell("已保存到课程资料 · " + name);
    } catch (e: any) {
      tell(e.message);
    }
  }
  return (
    <section className="panel prose">
      <div className="row between wrap">
        <h2>字幕与课件切换</h2>
        <button className="btn soft" onClick={() => a.setModal("upload")}>
          <Upload size={16} />
          导入 SRT / VTT
        </button>
      </div>
      <p>
        只录制允许保存的回放。打开字幕，分享可见的窗口或屏幕，调整蓝色框覆盖字幕。若
        Chrome
        实时字幕浮窗未出现在预览内，尝试分享整个屏幕并隐藏其他私人内容。图片只发往本机识别，不录音。时间从开始采集算起。
      </p>
      <div className="row wrap">
        <select
          disabled={live}
          value={slideDoc}
          onChange={(e) => choose(e.target.value)}
        >
          <option value="">自动匹配 PDF</option>
          {a.docs
            .filter((d) => d.ext === "pdf")
            .map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
        </select>
        {live ? (
          <button className="btn soft" onClick={stop}>
            <Square size={16} />
            停止识别
          </button>
        ) : (
          <button
            className="btn primary"
            disabled={!a.config.vision}
            onClick={start}
          >
            <MonitorPlay size={16} />
            共享画面并识别
          </button>
        )}
        <button
          className="btn"
          disabled={live || (!cues.length && !slides.length)}
          onClick={save}
        >
          保存时间轴到工作区
        </button>
      </div>
      {!a.config.vision && (
        <p>屏幕文字识别需要 macOS Vision，请使用启动脚本编译。</p>
      )}
      <p>{msg}</p>
      <div style={{ position: "relative", display: live ? "block" : "none" }}>
        <video style={{ display: "block", width: "100%" }} ref={video} muted />
        <div
          style={{
            position: "absolute",
            border: "2px solid #5064ff",
            top: top + "%",
            bottom: 100 - bottom + "%",
            left: 0,
            right: 0,
          }}
        />
      </div>
      {live && (
        <div className="row">
          <label>
            上缘
            <input
              type="range"
              min="10"
              max={bottom - 2}
              value={top}
              onChange={(e) => crop(+e.target.value)}
            />
          </label>
          <label>
            下缘
            <input
              type="range"
              min={top + 2}
              max="100"
              value={bottom}
              onChange={(e) => end(+e.target.value)}
            />
          </label>
        </div>
      )}
      <h3>实时字幕 · {cues.length} 条</h3>
      {[...cues, ...slides]
        .sort((a, b) => b.time - a.time)
        .map((c, i) => (
          <p key={i}>
            {timecode(c.time)}　{c.text}
          </p>
        ))}
    </section>
  );
}
