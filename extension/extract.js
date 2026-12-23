(async () => {
  if (
    location.origin !== "https://look.tongji.edu.cn" &&
    location.pathname !== "/lesson-map" &&
    !document.title.includes("同济大学操作系统课程")
  )
    return;
  const players = [...document.querySelectorAll("video,audio")].filter(
    (el) => el.currentSrc || el.srcObject,
  );
  const player =
    players.find((el) => !el.paused) ||
    players.find((el) => el.getBoundingClientRect().width > 100) ||
    players[0];
  if (!player && window !== top) return;
  if (!player && document.querySelector('iframe[src*="lesson-map"]')) return;
  if (document.getElementById("sos-reader")) return;
  const panel = document.createElement("div");
  panel.id = "sos-reader";
  panel.style.cssText =
    "position:fixed;top:16px;right:16px;z-index:2147483647;width:min(360px,90vw);text-align:left";
  const shadow = panel.attachShadow({ mode: "closed" });
  shadow.innerHTML =
    '<style>section{padding:18px;background:white;color:#222e45;font:14px/1.65 system-ui;border:1px solid #dce1fc;box-shadow:0 6px 24px #17254638;border-radius:16px}button{border:0;background:#525fef;color:white;padding:9px;border-radius:8px;cursor:pointer;margin:6px 8px 0 0}button:disabled{opacity:.55}#close{float:right;background:#eff1ff;color:#525fef;margin:0;padding:4px 10px}small{color:#64718d}</style><section><button id="close">关闭</button><b>SOS Class · 当前回放</b><p>检查字幕中…</p><small>仅保存获准离线学习的内容。导出后在 SOS Class 的课堂回放中导入文件。关闭可取消。</small><div></div></section>';
  document.body.append(panel);
  const say = (t) => (shadow.querySelector("p").textContent = t);
  const controller = new AbortController();
  shadow.querySelector("#close").onclick = () => {
    controller.abort();
    panel.remove();
  };
  if (!player) {
    say("请在回放播放器加载后再试。");
    return;
  }
  const title = (
    document.querySelector(".lst.on")?.title ||
    document.title ||
    "课堂回放"
  )
    .replace(/[^\p{L}\p{N}_-]/gu, "")
    .slice(0, 58);
  const stamp = (n) => new Date(n * 1000).toISOString().slice(11, 23);
  const save = (blob, ext) => {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = title + "." + ext;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
    say("已交给浏览器保存。请核对课次、时长及字幕覆盖范围。");
  };
  function button(text, action) {
    const b = document.createElement("button");
    b.textContent = text;
    b.onclick = async () => {
      b.disabled = true;
      try {
        await action();
      } catch (e) {
        say(e.message);
      } finally {
        b.disabled = false;
      }
    };
    shadow.querySelector("div").append(b);
  }
  const tracks = [...player.textTracks].filter((t) =>
    ["subtitles", "captions", "chapters"].includes(t.kind),
  );
  for (const t of tracks) {
    const mode = t.mode;
    if (mode === "disabled") t.mode = "hidden";
    try {
      for (let i = 0; i < 12 && !t.cues?.length; i++)
        await new Promise((r) => setTimeout(r, 200));
      const cues = Array.from(t.cues || []).filter(
        (c) => c.text && Number.isFinite(c.endTime),
      );
      if (!cues.length) continue;
      const chapter = t.kind === "chapters";
      const body =
        "WEBVTT\n\n" +
        cues
          .map(
            (c) =>
              stamp(c.startTime) +
              " --> " +
              stamp(c.endTime) +
              "\n" +
              (chapter ? "[章节] " : "") +
              c.text,
          )
          .join("\n\n");
      button(
        (chapter ? "章节" : "字幕") +
          " " +
          t.language +
          " · " +
          cues.length +
          " 条，至 " +
          stamp(cues.at(-1).endTime).slice(0, 8),
        () => save(new Blob([body]), "vtt"),
      );
    } finally {
      t.mode = mode;
    }
  }
  const found = shadow.querySelector("div").childElementCount;
  say(
    found
      ? "已读到播放器公开的轨道。请核对末条时间是否接近课程结束。"
      : "没有可直接读取的字幕轨道。",
  );
  if (player.mediaKeys) return;
  const same = (link) => {
    const url = new URL(link, location.href);
    if (url.origin !== location.origin)
      throw Error("只支持当前站点提供的同源资源。");
    return url;
  };
  async function get(link) {
    const r = await fetch(same(link), {
      signal: controller.signal,
      mode: "same-origin",
      redirect: "error",
    });
    if (!r.ok) throw Error("播放器未提供可用的离线内容。");
    return r;
  }
  const source = player.currentSrc;
  const resources = performance
    .getEntriesByType("resource")
    .map((e) => e.name)
    .filter((u) => u.startsWith(location.origin + "/"));
  if (
    source.startsWith(location.origin + "/") &&
    /\.(mp4|m4a|mov|mp3)(\?|$)/i.test(source)
  ) {
    const ext = same(source).pathname.split(".").pop();
    button("保存本节媒体", async () => {
      say("正在读取当前回放…");
      const r = await get(source);
      if (/text|json/.test(r.headers.get("content-type") || ""))
        throw Error("未返回可读媒体");
      save(await r.blob(), ext);
    });
  } else {
    const manifest = /\.m3u8(\?|$)/.test(source)
      ? source
      : resources.filter((u) => /\.m3u8(\?|$)/.test(u)).at(-1);
    if (!manifest) {
      if (!found)
        say(
          "没有找到可用字幕或当前清单。开始播放数秒后再试，或使用标签页转写。",
        );
      return;
    }
    button("保存本节 HLS 回放", async () => {
      const body = await (await get(manifest)).text();
      if (
        !body.startsWith("#EXTM3U") ||
        !body.includes("#EXT-X-ENDLIST") ||
        /#EXT-X-(KEY|SESSION-KEY|BYTERANGE|MAP|DISCONTINUITY|STREAM-INF)/.test(
          body,
        )
      )
        throw Error(
          "只支持普通未加密、已完结的 TS 点播清单。请使用平台导出或实时转写。",
        );
      const segments = body
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter((s) => s && !s.startsWith("#"))
        .map((s) => same(new URL(s, manifest)).href);
      if (
        !segments.length ||
        segments.some((s) => !same(s).pathname.endsWith(".ts"))
      )
        throw Error("该格式暂不支持。");
      if (
        !/\.m3u8(\?|$)/.test(source) &&
        !segments.includes(resources.filter((u) => /\.ts(\?|$)/.test(u)).at(-1))
      )
        throw Error("无法确认当前课次，请刷新后播放本节几秒再试。");
      const parts = [];
      let size = 0;
      for (let i = 0; i < segments.length; i += 3) {
        if (player.currentSrc !== source)
          throw Error("回放已切换，请在目标章节重新开始。");
        say(
          "按清单读取本节回放 " +
            i +
            " / " +
            segments.length +
            "，无需持续播放。",
        );
        const group = await Promise.all(
          segments.slice(i, i + 3).map(async (s) => {
            const b = await (await get(s)).blob();
            if (
              !b.size ||
              new Uint8Array(await b.slice(0, 1).arrayBuffer())[0] !== 0x47
            )
              throw Error("分片不可用，已停止。");
            return b;
          }),
        );
        for (const b of group) {
          size += b.size;
          if (size > 4 * 1024 ** 3) throw Error("单次保存上限为 4 GB。");
          parts.push(b);
        }
      }
      save(new Blob(parts, { type: "video/mp2t" }), "ts");
    });
  }
})();
