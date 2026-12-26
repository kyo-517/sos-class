import { mediaName } from "./course.js";
import fs from "node:fs";
import path from "node:path";
import { jobStatus } from "./ingest.js";

const validDay = (d) =>
  typeof d === "string" &&
  /^20\d\d-\d\d-\d\d$/.test(d) &&
  Number.isFinite(Date.parse(d)) &&
  new Date(d).toISOString().startsWith(d);

const validKey = (k) =>
  typeof k === "string" &&
  validDay(k.slice(0, 10)) &&
  /^20\d\d-\d\d-\d\d第\d{1,2}(?:-\d{1,2})?节$/.test(k);
const read = (file, init) => {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return init;
  }
};
function save(file, value) {
  fs.writeFileSync(file + ".tmp", JSON.stringify(value, null, 2), {
    mode: 0o600,
  });
  fs.renameSync(file + ".tmp", file);
}
function publishedLessons(home, id) {
  const published = new Map();
  const archive = path.join(home, "replays", id);
  if (!fs.existsSync(archive)) return published;
  for (const name of fs.readdirSync(archive)) {
    if (!name.endsWith(".lesson.json")) continue;
    const info = read(path.join(archive, name), {});
    if (!info?.compact || !info.chapters?.length) continue;
    const base = name.slice(0, -12);
    published.set(info.title, {
      slides: info.details?.slides?.length || 0,
      base,
      recording:
        !!info.recording &&
        !!fs.statSync(path.join(archive, base + ".m4a"), {
          throwIfNoEntry: false,
        })?.size,
    });
  }
  return published;
}
export function paired(home, req) {
  const id = read(path.join(home, "extension.json"), {}).id;
  return (
    /^[a-p]{32}$/.test(id || "") &&
    req.headers.origin === "chrome-extension://" + id
  );
}
export function semester(home, s, b = {}) {
  if (!s?.name || s.id === "demo") throw Error("请选择课程工作区");
  const prefix = mediaName(s.name);
  const dir = path.join(home, "semester", s.id);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = path.join(dir, "schedule.json");
  const plan = read(file, { enabled: false, items: {} });
  const { action, key } = b;
  if (b.course !== undefined) {
    const source = b.source;
    if (!/^\d{1,30}:\d{1,30}$/.test(source || ""))
      throw Error("无法识别平台课程编号，请重新加载扩展");
    const existing = Object.values(plan.items).find((item) => item.room)?.room;
    const matches = (room) => {
      const params = new URL(room).searchParams;
      return (
        source === params.get("tenant_code") + ":" + params.get("course_id")
      );
    };
    if (
      (plan.source && plan.source !== source) ||
      (existing && !matches(existing)) ||
      (b.room && !matches(b.room))
    )
      throw Error("此工作区已关联其他课程，请使用独立工作区");
    if (!plan.source && action !== "heartbeat" && action !== "sync")
      throw Error("请先连接课程页");
    // An idle connection alone should not permanently bind an empty workspace.
    if (plan.enabled || action === "sync") plan.source = source;
  }
  const local = path.join(home, "staging", s.id);
  fs.mkdirSync(local, { recursive: true, mode: 0o700 });
  let published;
  if (action === "sync") {
    if (
      !validDay(b.from) ||
      !validDay(b.to) ||
      b.to < b.from ||
      Date.parse(b.to) - Date.parse(b.from) > 213 * 86400000
    )
      throw Error("日期区间应在一个学期内");
    Object.assign(plan, {
      first: validDay(b.first) ? b.first : undefined,
      enabled: true,
      from: b.from,
      to: b.to,
      requested: Date.now(),
      error: "",
    });
    published = publishedLessons(home, s.id);
    for (const [key, value] of Object.entries(plan.items)) {
      // Only an explicit sync may request audio for a legacy video. Never
      // re-download caption-only lessons or files awaiting local processing.
      const prior = published.get(prefix + key);
      const restore =
        value.status === "已保存" &&
        value.total &&
        prior &&
        !prior.recording &&
        validKey(key) &&
        key.slice(0, 10) >= plan.from &&
        key.slice(0, 10) <= plan.to &&
        !fs.existsSync(path.join(local, prefix + key + ".mp4"));
      if (restore) {
        value.bytes = 0;
        value.restoreBase = prior.base;
      }
      if (value.status === "失败" || restore) {
        value.status = "待处理";
        value.error = "";
        value.retries = 0;
      }
    }
  } else if (action === "pause") plan.enabled = false;
  else if (action === "heartbeat") {
    plan.online = Date.now();
    if (b.message) plan.error = String(b.message).slice(0, 100);
  } else if (action === "catalog") {
    if (!plan.enabled) return { enabled: false };
    for (const entry of b.entries.slice(0, 2000)) {
      if (!validKey(entry.key)) continue;
      const old = plan.items[entry.key];
      if (!old || old.status === "无回放" || old.status === "待处理")
        plan.items[entry.key] = {
          ...old,
          status: entry.missing ? "无回放" : "待处理",
        };
    }
    plan.scanned = Date.now();
    plan.online = Date.now();
    plan.error = "";
  } else if (["offset", "chunk", "fail", "subtitles"].includes(action)) {
    if (
      !validKey(key) ||
      !Object.hasOwn(plan.items, key) ||
      !plan.enabled ||
      key.slice(0, 10) < plan.from ||
      key.slice(0, 10) > plan.to
    )
      throw Error("任务不在本次同步范围");
    const entry = plan.items[key];
    const partial = path.join(dir, key + ".part");
    const final = path.join(local, prefix + key + ".mp4");
    const size = fs.existsSync(partial) ? fs.statSync(partial).size : 0;
    if (entry.status === "已保存") return { done: true };
    if (entry.status === "无回放") throw Error("该课次没有回放");
    if (
      b.room &&
      /^https:\/\/look\.tongji\.edu\.cn\/livingroom\?course_id=\d+&sub_id=\d+&tenant_code=\d+$/.test(
        b.room,
      )
    )
      entry.room = b.room;
    if (action === "fail") {
      entry.retries ??= 0;
      entry.status = "失败";
      entry.error = String(b.message || "无法读取").slice(0, 100);
    } else if (action === "subtitles") {
      if (entry.restoreBase && !b.withVideo)
        throw Error("已有字幕，本次未能读取视频以补齐原声");
      if (
        !/^WEBVTT\n/.test(b.text) ||
        b.text.length > 8000000 ||
        !b.text.includes("-->")
      )
        throw Error("无可用字幕");
      const captions = path.join(local, prefix + key + ".vtt");
      fs.writeFileSync(b.withVideo ? final + ".captions" : captions, b.text, {
        flag: b.withVideo ? "w" : "wx",
        mode: 0o600,
      });
      if (!b.withVideo) entry.status = "已保存";
      entry.source = "平台字幕";
    } else if (action === "offset") {
      if (
        !Number.isSafeInteger(b.total) ||
        b.total < 1024 ||
        b.total > 5 * 1024 ** 3
      )
        throw Error("媒体长度异常");
      if ((size || entry.restoreBase) && entry.total !== b.total)
        throw Error("媒体长度发生变化，请核对缓存");
      Object.assign(entry, {
        total: b.total,
        bytes: size,
        status: "下载中",
        error: "",
      });
    } else {
      const chunk = Buffer.from(b.data, "base64");
      if (
        !chunk.length ||
        chunk.length > 2 ** 21 ||
        b.offset !== size ||
        !entry.total ||
        size + chunk.length > entry.total
      )
        throw Error("分片偏移不符");
      fs.appendFileSync(partial, chunk, { mode: 0o600 });
      entry.bytes = size + chunk.length;
    }
    if (
      entry.total &&
      entry.bytes === entry.total &&
      action !== "fail" &&
      action !== "subtitles"
    ) {
      if (!fs.existsSync(final)) fs.renameSync(partial, final);
      entry.status = "已保存";
      if (!entry.source) entry.source = "本地语音识别";
    }
    entry.updated = Date.now();
    save(file, plan);
    return {
      offset: entry.bytes,
      done: entry.status === "已保存",
      enabled: plan.enabled,
    };
  } else if (action !== "status") throw Error("不支持的动作");
  if (action !== "status") save(file, plan);
  const rows = Object.entries(plan.items)
    .filter(([k]) => k.slice(0, 10) >= plan.from && k.slice(0, 10) <= plan.to)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, v]) => ({ key, ...v }));
  const retry = rows.find(
    (r) =>
      r.status === "失败" &&
      (r.retries || 0) < 4 &&
      Date.now() - r.updated >
        Math.min(30 * 60 * 1000, 60000 * 2 ** (r.retries || 0)),
  );
  if (action === "heartbeat" && plan.enabled && retry) {
    const item = plan.items[retry.key];
    item.status = "待处理";
    item.retries = (item.retries || 0) + 1;
    item.error = "";
    save(file, plan);
  }
  const next =
    rows.find(
      (r) => r.status === "待处理" && r.key.startsWith(plan.first || "n/a"),
    ) ||
    rows
      .filter(
        (r) =>
          ["待处理", "下载中"].includes(r.status) &&
          !transfers.has(s.id + "/" + r.key),
      )
      .sort(
        (a, b) => (b.bytes || 0) - (a.bytes || 0) || a.key.localeCompare(b.key),
      )[0] ||
    (action === "heartbeat" ? retry : undefined);
  const work = {
    enabled: plan.enabled,
    from: plan.from,
    to: plan.to,
    scan: !plan.scanned || plan.scanned < plan.requested,
    next: next?.key,
    ...(next?.room &&
    /^https:\/\/look\.tongji\.edu\.cn\/livingroom\?course_id=\d+&sub_id=\d+&tenant_code=\d+$/.test(
      next.room,
    )
      ? { nextRoom: next.room }
      : {}),
  };
  if (action === "heartbeat" || action === "catalog") return work;
  const jobs = jobStatus(home, s.id).jobs;
  published ??= publishedLessons(home, s.id);
  return {
    ...work,
    course: s.name,
    online: Date.now() - plan.online < 90000,
    error: plan.error,
    scanned: plan.scanned,
    rows: rows.map((r) => ({
      ...r,
      indexed: published.has(prefix + r.key),
      ...published.get(prefix + r.key),
      localTransfer: transfers.has(s.id + "/" + r.key),
      subtitle: fs.existsSync(
        path.join(home, "subtitles", s.id, prefix + r.key + ".vtt"),
      ),
      job: jobs.find((j) => j.name.startsWith(prefix + r.key + ".")),
    })),
    subtitles: path.join(home, "subtitles", s.id),
  };
}

// Player-selected ordinary same-origin MP4 only. Never reuse cookies or persist URLs.
const transfers = new Set();
const queues = new Map();
// Keep a small number of lessons moving at once. Each lesson already has two
// bounded range requests in flight, so three keeps memory and server pressure
// predictable while still allowing independent player tabs to make progress.
const parallel = Math.max(
  1,
  Math.min(6, Math.floor(Number(process.env.STUDY_DOWNLOAD_CONCURRENCY)) || 3),
);
function drain(id) {
  const queue = queues.get(id);
  if (!queue) return;
  while (queue.running < parallel && queue.waiting.length) {
    const task = queue.waiting.shift();
    queue.running++;
    Promise.resolve()
      .then(task)
      .catch(() => {})
      .finally(() => {
        queue.running--;
        drain(id);
      });
  }
  if (!queue.running && !queue.waiting.length) queues.delete(id);
}
function enqueue(id, task) {
  let queue = queues.get(id);
  if (!queue) {
    queue = { running: 0, waiting: [] };
    queues.set(id, queue);
  }
  queue.waiting.push(task);
  drain(id);
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function requestRange(url, start, end, length) {
  const r = await fetch(url, {
    headers: { Range: "bytes=" + start + "-" + end },
    redirect: "error",
    signal: AbortSignal.timeout(100000),
  });
  if (
    r.status !== 206 ||
    r.headers.get("content-range") !==
      "bytes " + start + "-" + end + "/" + length ||
    Number(r.headers.get("content-length")) !== end - start + 1
  ) {
    await r.body?.cancel();
    throw Error("平台未返回预期媒体范围");
  }
  const b = Buffer.from(await r.arrayBuffer());
  if (b.length !== end - start + 1) throw Error("数据不完整");
  return b;
}
export async function offer(home, s, b) {
  const { key, total } = b;
  if (
    !s ||
    !validKey(key) ||
    !Number.isSafeInteger(total) ||
    total < 1024 ||
    total > 5 * 1024 ** 3
  )
    return { accepted: false };
  const spec = semester(home, s, { ...b, action: "status" });
  if (
    !spec.enabled ||
    !spec.rows.some((r) => r.key === key && r.status === "下载中")
  )
    return { accepted: false };
  const tag = s.id + "/" + key;
  if (transfers.has(tag)) return { accepted: true };
  const url = new URL(b.url);
  if (
    url.origin !== "https://look.tongji.edu.cn" ||
    url.username ||
    url.password ||
    url.hash ||
    !url.pathname.toLowerCase().endsWith(".mp4") ||
    url.href.length > 4096 ||
    /session|cookie|access.token|password|ticket|bearer/i.test(url.search)
  )
    return { accepted: false };
  try {
    const first = await requestRange(url, 0, 1023, total);
    if (
      first.toString("base64") !== b.prefix ||
      first.toString("ascii", 4, 8) !== "ftyp"
    )
      return { accepted: false };
    const partial = path.join(home, "semester", s.id, key + ".part");
    if (fs.existsSync(partial) && fs.statSync(partial).size >= 1024) {
      const fd = fs.openSync(partial, "r");
      try {
        const data = Buffer.alloc(1024);
        fs.readSync(fd, data, 0, data.length, 0);
        if (!data.equals(first)) throw Error("分片与本次文件不一致");
      } finally {
        fs.closeSync(fd);
      }
    }
  } catch (e) {
    if (e.message === "分片与本次文件不一致") throw e;
    return { accepted: false };
  }
  transfers.add(tag);
  const task = async () => {
    try {
      const state = semester(home, s, { action: "offset", key, total });
      if (state.done) return;
      let offset = state.offset,
        failures = 0;
      // Keep two bounded requests in flight. Append only verified, contiguous blocks.
      let pending;
      while (offset < total) {
        const length = failures ? 1048576 : 4194304;
        const end = Math.min(total, offset + length) - 1;
        const fetchPart = (a, z) =>
          requestRange(url, a, z, total).catch(() => null);
        const current = pending || fetchPart(offset, end);
        const following =
          !failures && end + 1 < total
            ? fetchPart(end + 1, Math.min(total, end + 1 + length) - 1)
            : undefined;
        const chunk = await current;
        if (!chunk) {
          pending = null;
          if (++failures > 5) throw Error("连接中断");
          await wait(1000 * 2 ** failures);
          continue;
        }
        pending = following;
        for (let i = 0; i < chunk.length; i += 1048576) {
          const v = semester(home, s, {
            action: "chunk",
            key,
            offset,
            data: chunk.subarray(i, i + 1048576).toString("base64"),
          });
          if (v.done) return;
          offset = v.offset;
        }
        failures = 0;
      }
    } catch {
      try {
        semester(home, s, {
          action: "fail",
          key,
          message: "传输中断，已保留进度",
        });
      } catch {}
    } finally {
      transfers.delete(tag);
    }
  };
  enqueue(s.id, task);
  return { accepted: true };
}
