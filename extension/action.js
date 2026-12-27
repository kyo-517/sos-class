chrome.action.onClicked.addListener(async (tab) => {
  if (
    new URL(tab.url).origin !== "https://look.tongji.edu.cn" &&
    !tab.title?.includes("同济大学操作系统课程")
  ) {
    await chrome.action.setBadgeText({ tabId: tab.id, text: "课程页" });
    return;
  }
  try {
    if (
      new URL(tab.url).pathname === "/" &&
      new URL(tab.url).origin === campus
    ) {
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: () => {
          globalThis.sosOpenPicker = true;
        },
      });
      return await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ["picker.js"],
      });
    }
    await chrome.scripting.executeScript({
      target: { tabId: tab.id, allFrames: true },
      files: ["extract.js", "semester.js"],
    });
  } catch {
    await chrome.action.setBadgeText({ tabId: tab.id, text: "重试" });
  }
});

// The worker only accepts requests from this extension on a Tongji lesson page.
const campus = "https://look.tongji.edu.cn";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const workbench = ["http://127.0.0.1:4317", "http://localhost:4317"];

// Tabs that were already open when Chrome loaded the extension did not run
// its document_idle script. Let the installation dialog detect it in place.
chrome.runtime.onInstalled?.addListener(async () => {
  const tabs = await chrome.tabs.query({
    url: ["http://127.0.0.1/*", "http://localhost/*"],
  });
  for (const tab of tabs) {
    if (!tab.url || !workbench.includes(new URL(tab.url).origin)) continue;
    await chrome.scripting
      .executeScript({
        target: { tabId: tab.id },
        files: ["pair.js"],
      })
      .catch(() => {});
  }
});

async function bridge(body, route = "course-bridge") {
  const r = await fetch("http://127.0.0.1:4317/api/" + route, {
    method: "POST",
    redirect: "error",
    headers: { "Content-Type": "application/json", "X-Study": "1" },
    body: JSON.stringify(body),
  });
  const v = await r.json();
  if (!r.ok) throw Error(v.error || "请启动 SOS Class");
  return v;
}
// Resolve only the course link produced by this exact catalogue selection.
// Open a background tab so a long queue never grabs focus from studying.
async function courseLink(key, selection) {
  const card = selection
    ? document.querySelectorAll(".course_table_list .status_video_complete")[
        selection.index
      ]
    : Array.from(document.querySelectorAll(".catalogue-item")).find(
        (el) =>
          el.innerText.replace(/\s/g, "").includes(key) &&
          !el.innerText.includes("无回放"),
      );
  if (!card) return "missing";
  if (
    selection &&
    card.querySelector(".course_name")?.innerText.trim() !== selection.course
  )
    return "missing";
  const anchor = card.querySelector("a[href]");
  if (anchor?.pathname === "/livingroom") return anchor.href;
  let target = "";
  const original = window.open;
  try {
    window.open = function (url, ...rest) {
      const u = new URL(url, location.href);
      if (u.origin === location.origin && u.pathname === "/livingroom") {
        target = u.href;
        return null;
      }
      return original.call(window, url, ...rest);
    };
    card.click();
    for (let n = 0; !target && n < 50; n++)
      await new Promise((r) => setTimeout(r, 120));
  } finally {
    window.open = original;
  }
  return target;
}
function courseSource(url) {
  const u = new URL(url);
  const source =
    u.searchParams.get("tenant_code") + ":" + u.searchParams.get("course_id");
  if (
    u.origin !== campus ||
    u.pathname !== "/livingroom" ||
    !/^\d{1,30}:\d{1,30}$/.test(source)
  )
    throw Error("请在同济课程播放器中连接");
  return source;
}
async function useRoom(tabId, { course, workspace, source, key }, temporary) {
  const limit = Date.now() + 110000;
  while (Date.now() < limit) {
    const t = await chrome.tabs.get(tabId);
    if (
      t.url?.startsWith(campus + "/livingroom") &&
      t.title?.replace(/\s/g, "").endsWith(key)
    ) {
      if (
        courseSource(t.url) !== source ||
        t.title.replace(/\s/g, "") !== course.replace(/\s/g, "") + key
      )
        throw Error("课程或课次不符");
      try {
        const [r] = await chrome.scripting.executeScript({
          target: { tabId },
          func: downloadLesson,
          args: [course, workspace, key, temporary],
        });
        if (!r?.result?.ok) throw Error(r?.result?.error || "页面已关闭");
        return { ok: true };
      } finally {
        if (temporary) {
          const cur = await chrome.tabs.get(tabId).catch(() => null);
          if (cur?.url === t.url) await chrome.tabs.remove(tabId);
        }
      }
    }
    await sleep(450);
  }
  throw Error("未能打开匹配的课次");
}
async function pickCourse({ course, index }, t) {
  const portal = new URL(t.url);
  if (
    portal.origin !== campus ||
    portal.pathname !== "/" ||
    !Number.isInteger(index) ||
    index < 0 ||
    !course.trim()
  )
    throw Error("请在同济课表中选择课程");
  const [link] = await chrome.scripting.executeScript({
    target: { tabId: t.id },
    world: "MAIN",
    func: courseLink,
    args: [null, { course, index }],
  });
  if (!link?.result || link.result === "missing")
    throw Error("未找到该课次，请在课表打开回放后点扩展同步。");
  const u = new URL(link.result);
  const source = courseSource(u.href);
  if (u.username || u.password) throw Error("课次链接无效");
  const child = await chrome.tabs.create({ windowId: t.windowId, url: u.href });
  await chrome.tabs.update(child.id, { muted: true });
  // A timetable card determines the intended class. Check the actual player
  // title and course number again before asking the local app to sync.
  for (let i = 0; i < 60; i++) {
    const tab = await chrome.tabs.get(child.id);
    const title = tab.title?.replace(/\s/g, "") || "";
    const name = course.replace(/\s/g, "");
    if (
      tab.url?.startsWith(campus + "/livingroom") &&
      /^.+20\d\d-\d\d-\d\d第\d{1,2}(?:-\d{1,2})?节$/.test(title)
    ) {
      if (
        courseSource(tab.url) !== source ||
        title.replace(/20\d\d-\d\d-\d\d第\d{1,2}(?:-\d{1,2})?节$/, "") !== name
      )
        throw Error("打开的回放与所选课程不符，未启动同步");
      const target = { tabId: child.id };
      await chrome.scripting.executeScript({
        target,
        func: (name, url) => {
          globalThis.sosSelectedCourse = { name, url };
        },
        args: [name, tab.url],
      });
      await chrome.scripting.executeScript({ target, files: ["semester.js"] });
      return { ok: true };
    }
    await sleep(400);
  }
  throw Error("请在登录后的回放页点扩展同步。");
}
async function dispatch(m, t) {
  if (!t?.url || !m.course || typeof m.course !== "string")
    throw Error("请在本课程播放器中连接");
  if (m.action === "pickCourse") return pickCourse(m, t);
  m.source = courseSource(t.url);
  const title = t.title?.replace(/\s/g, "") || "";
  const name = m.course.replace(/\s/g, "");
  if (
    !title.startsWith(name) ||
    !/^20\d\d-\d\d-\d\d第\d{1,2}(?:-\d{1,2})?节$/.test(title.slice(name.length))
  )
    throw Error("课程页已变更，请重新连接");
  if (m.room && (courseSource(m.room) !== m.source || title !== name + m.key))
    throw Error("回放与课次不符");
  if (m.action === "lesson") {
    const [link] = await chrome.scripting.executeScript({
      target: { tabId: t.id },
      world: "MAIN",
      func: courseLink,
      args: [m.key],
    });
    if (link?.result === "missing") throw Error("目录页已变更");
    if (!link?.result) throw Error("当前课次没有可用的回放链接");
    const u = new URL(link.result);
    if (
      courseSource(u) !== m.source ||
      u.pathname !== "/livingroom" ||
      u.username ||
      u.password
    )
      throw Error("非学校回放");
    const child = await chrome.tabs.create({
      windowId: t.windowId,
      active: false,
      url: u.href,
    });
    await chrome.tabs.update(child.id, { muted: true });
    return useRoom(child.id, m, true);
  }
  if (m.action === "savedRoom") {
    if (
      !/^20\d\d-\d\d-\d\d第\d{1,2}(?:-\d{1,2})?节$/.test(m.key || "") ||
      !/^https:\/\/look\.tongji\.edu\.cn\/livingroom\?course_id=\d+&sub_id=\d+&tenant_code=\d+$/.test(
        m.target || "",
      ) ||
      courseSource(m.target) !== m.source
    )
      throw Error("课次回放地址无效");
    const child = await chrome.tabs.create({
      windowId: t.windowId,
      active: false,
      url: m.target,
    });
    await chrome.tabs.update(child.id, { muted: true });
    return useRoom(child.id, m, true);
  }
  if (m.action === "current") return useRoom(t.id, m, false);
  return bridge(m);
}
chrome.runtime.onMessage.addListener((m, s, reply) => {
  if (m?.action === "pairExtension") {
    if (s.frameId !== 0 || !s.url || !workbench.includes(new URL(s.url).origin))
      return false;
    bridge({ token: m.token }, "extension/confirm").then(reply, (e) =>
      reply({ error: e.message }),
    );
    return true;
  }
  dispatch(m, s.tab).then(reply, (e) =>
    reply({ error: e.message.slice(0, 120) }),
  );
  return true;
});
async function downloadLesson(course, workspace, key, temporary) {
  const params = new URLSearchParams(location.search);
  const room =
    location.origin +
    location.pathname +
    "?" +
    new URLSearchParams(
      ["course_id", "sub_id", "tenant_code"].map((k) => [k, params.get(k)]),
    );
  const send = async (o) => {
    const r = await chrome.runtime.sendMessage({
      ...o,
      key,
      course,
      workspace,
      room,
    });
    if (r?.error || !r) throw Error(r?.error || "服务未连接");
    return r;
  };
  try {
    const wait = (t) => new Promise((r) => setTimeout(r, t));
    let v;
    for (let n = 0; n < 70; n++) {
      v =
        [...document.querySelectorAll("video,audio")].find(
          (el) => el.currentSrc && el.getBoundingClientRect().width > 100,
        ) || document.querySelector("video");
      if (v?.currentSrc) {
        v.pause();
        break;
      }
      await wait(500);
    }
    if (!v?.currentSrc) throw Error("未提供回放文件");
    const u = new URL(v.currentSrc);
    const video =
      !v.mediaKeys &&
      u.origin === location.origin &&
      u.pathname.toLowerCase().endsWith(".mp4");
    let captions;
    const fmt = (t) => new Date(t * 1000).toISOString().slice(11, 23);
    for (const t of v.textTracks) {
      if (!["subtitles", "captions"].includes(t.kind)) continue;
      const mode = t.mode;
      try {
        if (mode === "disabled") t.mode = "hidden";
        await wait(900);
        const cues = Array.from(t.cues || []);
        if (
          cues.length > 0 &&
          (cues.length > 10 || v.duration <= 120) &&
          v.duration > 0 &&
          cues.at(-1).endTime >= v.duration * 0.93 &&
          cues[0].startTime < 90
        ) {
          const text =
            "WEBVTT\n\n" +
            cues
              .map(
                (c) =>
                  fmt(c.startTime) +
                  " --> " +
                  fmt(c.endTime) +
                  "\n" +
                  c.text +
                  "\n",
              )
              .join("\n");
          captions = text;
          break;
        }
      } finally {
        t.mode = mode;
      }
    }
    const features = video ? await send({ action: "capabilities" }) : null;
    if (video && !captions && features?.transcribe === false)
      throw Error("平台无完整字幕，需安装本地转写和媒体组件");
    if (!video || features?.media === false) {
      if (!captions) throw Error("没有可用字幕或同源普通 MP4");
      await send({ action: "subtitles", text: captions });
      return { ok: true };
    }
    const range = async (start, end, total) => {
      let reason = "网络超时";
      for (let i = 0; i < 4; i++) {
        try {
          const r = await fetch(u, {
            cache: "no-store",
            signal: AbortSignal.timeout(60000),
            mode: "same-origin",
            redirect: "error",
            headers: { Range: "bytes=" + start + "-" + end },
          });
          const actual = r.headers.get("Content-Range") || "";
          const length = Number(actual.split("/")[1]);
          if (
            r.status !== 206 ||
            actual !== "bytes " + start + "-" + end + "/" + length ||
            (total && length !== total)
          ) {
            await r.body?.cancel();
            throw Error("不支持分段读取 " + r.status);
          }
          const bytes = new Uint8Array(await r.arrayBuffer());
          if (bytes.length !== end - start + 1) throw Error("分片不完整");
          return { length, bytes };
        } catch (e) {
          reason = e.message;
          await wait(900 * (i + 1));
        }
      }
      throw Error(reason);
    };
    if (temporary)
      for (const player of document.querySelectorAll("video,audio")) {
        player.pause();
        player.removeAttribute("src");
        player.load();
      }
    const first = await range(0, 1023).catch(async (error) => {
      if (!captions) throw error;
      await send({ action: "subtitles", text: captions });
      return null;
    });
    if (!first) return { ok: true };
    const { length: total, bytes: prefix } = first;
    if (captions)
      await send({ action: "subtitles", text: captions, withVideo: true });
    let { offset, done } = await send({ action: "offset", total });
    if (done) return { ok: true };
    if (!/session|cookie|access.token|password|ticket|bearer/i.test(u.search)) {
      const reply = await send({
        action: "offer",
        url: u.href,
        prefix: btoa(String.fromCharCode(...prefix)),
        total,
      }).catch(() => null);
      if (reply?.accepted) return { ok: true };
    }
    while (offset < total) {
      const { bytes } = await range(
        offset,
        Math.min(total, offset + 1048576) - 1,
        total,
      );
      let raw = "";
      for (let i = 0; i < bytes.length; i += 32768)
        raw += String.fromCharCode(...bytes.subarray(i, i + 32768));
      const r = await send({ action: "chunk", offset, data: btoa(raw) });
      if (r.done) return { ok: true };
      offset = r.offset;
    }
    return { ok: true };
  } catch (e) {
    return { error: e.message.slice(0, 120) };
  }
}
