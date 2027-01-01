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
    const url = same(source);
    const ext = url.pathname.split(".").pop();
    const lesson = location.href;
    const checkPlayer = () => {
      controller.signal.throwIfAborted();
      if (player.mediaKeys) throw Error("无法保存受保护的回放。");
      if (
        !player.isConnected ||
        player.currentSrc !== source ||
        location.href !== lesson
      )
        throw Error("回放已切换，请关闭面板并在目标课次重新打开扩展。");
    };
    const mb = (size) => (size / 1024 ** 2).toFixed(1) + " MB";
    button("保存本节媒体", async () => {
      say("正在读取当前回放…");
      const parts = [];
      let size = 4 * 1024 ** 2,
        offset = 0,
        total,
        validator;
      // Retry only the missing range. Keep the browser's Blob backing store
      // instead of copying a whole lecture into a JavaScript byte array.
      async function readPart(signal, timer) {
        checkPlayer();
        const end = Math.min(offset + size, total ?? Infinity) - 1;
        const r = await fetch(url, {
          mode: "same-origin",
          cache: "no-store",
          headers: { Range: "bytes=" + offset + "-" + end },
          signal,
        });
        function reject(message) {
          r.body?.cancel().catch(() => {});
          throw Error(message);
        }
        if (r.status === 401 || r.status === 403)
          reject("回放链接可能已失效，请刷新页面并登录后重新播放本节。");
        if ([408, 429].includes(r.status) || r.status >= 500) {
          await r.body?.cancel();
          return false;
        }
        if (r.status !== 206 && r.status !== 200)
          reject("无法读取回放（HTTP " + r.status + "），请刷新页面再试。");
        if (/text|json|xml/i.test(r.headers.get("Content-Type") || ""))
          reject("返回的不是媒体文件，请刷新页面并确认本节可以播放。");
        const range = r.headers.get("Content-Range");
        const tag = r.headers.get("ETag") || r.headers.get("Last-Modified");
        let expected = Number(r.headers.get("Content-Length"));
        if (r.status === 206) {
          const match = /^bytes (\d+)-(\d+)\/(\d+)$/i.exec(range);
          if (!match) reject("回放分段信息不完整，请刷新后重试。");
          const [, start, last, length] = match.map(Number);
          if (
            !Number.isSafeInteger(length) ||
            start !== offset ||
            last < start ||
            last > end ||
            last >= length ||
            (total !== undefined && (total !== length || tag !== validator))
          )
            reject("回放文件或分段位置已变化，已停止保存。请刷新后重试。");
          total = length;
          validator = tag;
          expected = last - start + 1;
        } else {
          // Servers that ignore Range may need longer than a chunk timeout
          // to send the whole file. Never append a full response to a prefix.
          if (range || total !== undefined)
            reject("回放不再支持分段读取，请刷新页面后重试。");
          clearTimeout(timer);
          say("正在读取完整回放，请保留此页…");
        }
        const part = await r.blob();
        checkPlayer();
        if (!part.size || (expected && part.size !== expected)) return false;
        total ??= part.size;
        parts.push(part);
        offset += part.size;
        return true;
      }
      let failures = 0;
      do {
        const timeout = new AbortController();
        const timer = setTimeout(() => timeout.abort(), 90000);
        try {
          const signal = AbortSignal.any([controller.signal, timeout.signal]);
          if (await readPart(signal, timer)) {
            failures = 0;
            say("正在保存本节 · " + mb(offset) + " / " + mb(total));
            continue;
          }
        } catch (error) {
          checkPlayer();
          if (!["TypeError", "NetworkError", "AbortError"].includes(error.name))
            throw error;
        } finally {
          clearTimeout(timer);
        }
        size = 1024 ** 2;
        if (++failures > 3)
          throw Error(
            "下载中断，已重试 3 次。请检查网络，刷新回放页并重新播放本节后再试。",
          );
        say("已读取 " + mb(offset) + "，正在重试 " + failures + " / 3…");
        await new Promise((resolve) =>
          setTimeout(resolve, 500 * 2 ** (failures - 1)),
        );
      } while (total === undefined || offset < total);
      checkPlayer();
      save(new Blob(parts, { type: parts[0].type }), ext);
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
