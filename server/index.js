import { extensionInfo, extensionPairing, revealExtension } from "./extension.js";
import { connector } from "./connector.js";
import { inventory, issue, deliver, receive } from "./packages.js";
import { replaySource, semesterRange } from "../src/replay.ts";
import { replayExport } from "./replay-export.js";
import { replayFrames, replayPages } from "./replay-doc.js";
import { courseSpace } from "./course.js";
import { workspaceSave } from "./flash-state.js";
import { semester, paired, offer } from "./semester.js";
import {
  watchInboxes,
  jobStatus,
  replayCapabilities,
  watchPreviews,
  previewDir,
} from "./ingest.js";
import { prepare, nearest } from "./vectors.js";
import { settings, verifyModel } from "./model.js";
import { restore, recognize } from "./scan.js";
import { concept } from "./agent.js";
import {
  streamFile,
  studioDir,
  bundle,
  studioAsset,
  addStudyData,
} from "./studio.js";
import { hasMedia, portableOcr } from "./media-tools.js";
import { batch, frameDir } from "./batch.js";
import { available as speech, transcribe } from "./speech.js";
import { promisify } from "node:util";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { homedir } from "node:os";
import { randomUUID, createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { parse, tutor } from "./agent.js";
import { demo } from "./demo.js";
import { researchConcept } from "./web-research.js";

if (fs.existsSync(".env")) process.loadEnvFile(".env");
const home = path.resolve(
  process.env.STUDY_HOME || path.join(homedir(), ".sos-class"),
);
const relay = connector(home);
const pairing = extensionPairing(home);
const port = Number(process.env.PORT || 4317);
const dir = (p) => fs.mkdirSync(p, { recursive: true, mode: 0o700 });
const save = (p, o) => {
  fs.writeFileSync(p + ".tmp", JSON.stringify(o), { mode: 0o600 });
  fs.renameSync(p + ".tmp", p);
};
const read = (p, init) =>
  fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, "utf8")) : init;
dir(home);
dir(path.join(home, "index"));
const registry = path.join(home, "spaces.json");
const spaces = read(registry, [
  { id: "demo", name: "示例空间", root: path.join(home, "示例课件") },
]);
const db = (s) => path.join(home, s.id + ".json");
if (!fs.existsSync(registry)) {
  dir(spaces[0].root);
  save(db(spaces[0]), demo().state);
  save(registry, spaces);
}
const supported = /\.(pdf|pptx|docx|md|txt|vtt|srt|png|jpe?g|webp)$/i;
const cache = new Map(),
  hash = (s) => createHash("sha256").update(s).digest("hex").slice(0, 20);
const recorded = new Map();
const running = new Map();
async function index(s) {
  if (running.has(s.id)) return running.get(s.id);
  const task = scan(s).finally(() => running.delete(s.id));
  running.set(s.id, task);
  return task;
}
const archive = (s) => path.join(home, "replays", s.id);
async function scan(s) {
  const docs = s.id === "demo" ? demo().docs : [],
    errors = [];
  const receivedCaptions = new Set();
  if (s.id !== "demo" && fs.existsSync(archive(s))) {
    for (const name of fs
      .readdirSync(archive(s))
      .filter((n) => n.endsWith(".lesson.json"))) {
      try {
        const info = read(path.join(archive(s), name), null);
        if (info?.automatic && info.details?.cues?.length)
          receivedCaptions.add(info.title);
      } catch {
        // A damaged replay is reported by the lesson scan below.
      }
    }
  }
  async function walk(root) {
    for (const f of await fs.promises.readdir(root, { withFileTypes: true })) {
      if (f.name.startsWith(".") || ["node_modules", "dist"].includes(f.name))
        continue;
      const file = path.join(root, f.name);
      if (f.isDirectory()) {
        await walk(file);
        continue;
      }
      if (!f.isFile() || !supported.test(f.name)) continue;
      // Older recipients kept imported subtitle copies beside the course.
      // They are already represented by the lesson transcript, so do not
      // index every cue again as a separate study document.
      if (
        root === s.root &&
        /^\d+-.*\.(?:vtt|srt)$/i.test(f.name) &&
        receivedCaptions.has(path.parse(f.name.replace(/^\d+-/, "")).name)
      )
        continue;
      try {
        const stat = fs.statSync(file);
        if (stat.size > 100 * 1024 * 1024) throw Error("文件超过 100 MB");
        const key = hash(file + ":" + stat.mtimeMs + ":" + stat.size);
        if (!cache.has(key)) {
          const ext = path.extname(file).slice(1).toLowerCase();
          // PDF v8 records pages with substantial image content, even when
          // selectable text exists. Other formats and OCR sidecars stay valid.
          const prefix = ext === "pdf" ? "v8-" : "v7-";
          const entry = path.join(home, "index", prefix + key + ".json");
          const pages =
            read(entry, null) ||
            (/^(png|jpe?g|webp)$/.test(ext)
              ? [
                  concept(
                    hasVision
                      ? await ocr(await fs.promises.readFile(file))
                      : "",
                    path.parse(file).name,
                  ),
                ]
              : await parse(await fs.promises.readFile(file), ext));
          if (!fs.existsSync(entry)) save(entry, pages);
          if (!pages.length) throw Error("没有可读取的内容");
          cache.set(key, {
            name: path.parse(file).name,
            ext,
            pages,
            file,
            key,
            created: stat.mtimeMs,
          });
          if (ext === "pdf") restore(cache.get(key), scanPath(key));
        }
        const course =
          root === archive(s)
            ? "课堂回放"
            : path.relative(s.root, file).split(path.sep).length === 1
              ? s.name
              : path.relative(s.root, file).split(path.sep)[0];
        docs.push({ ...cache.get(key), id: hash(s.id + file), course });
      } catch (e) {
        errors.push(f.name + " · " + e.message);
      }
    }
  }
  await walk(s.root);
  const recordings = new Map();
  const preview = previewDir(home, s.id);
  const titles = new Set();
  for (const folder of [archive(s), preview]) {
    if (!fs.existsSync(folder)) continue;
    if (folder !== preview) await walk(folder);
    for (const name of fs
      .readdirSync(folder)
      .filter((n) =>
        n.endsWith(folder === preview ? ".json" : ".lesson.json"),
      )) {
      const file = path.join(folder, name);
      try {
        const stat = fs.statSync(file);
        if (cache.get(file)?.created !== stat.mtimeMs) {
          const info = read(file, null);
          if (info.preview && titles.has(info.original)) continue;
          recorded.delete(file);
          if (info.automatic && info.details?.cues)
            recorded.set(file, {
              rows: info.details.cues.map((c) => [c.time, c.end, c.text]),
            });
          const pages = replayPages(info);
          cache.set(file, {
            recording: !!info.recording,
            frames: replayFrames(info.details?.slides),
            subtitled: !!info.details?.cues?.length,
            mediaExt: ["m4a", "mp4", "mp3", "mov", "m4v", "wav"].includes(
              info.mediaExt,
            )
              ? info.mediaExt
              : "m4a",
            room: info.room,
            compact: !!info.compact,
            preview: !!info.preview,
            original: info.original,
            name: info.title,
            course: "课堂回放",
            ext: "lesson",
            id: hash(
              s.id + (info.compact ? info.original || info.title : file),
            ),
            created: stat.mtimeMs,
            pages,
            base: info.preview ? undefined : name.slice(0, -12),
          });
        }
        const doc = cache.get(file);
        if (doc.preview && titles.has(doc.original)) continue;
        if (recorded.has(file)) recordings.set(doc.id, recorded.get(file));
        titles.add(doc.name);
        docs.push(doc);
      } catch (e) {
        errors.push("回放索引读取失败 " + name);
      }
    }
  }
  addStudyData(docs, bundle(studioDir(home, s.id)));
  // An optional, workspace-local map can restore verified links in archives
  // created before source URLs were saved, without modifying the lessons.
  const linksFile = path.join(archive(s), "replay-links.json");
  if (fs.existsSync(linksFile)) {
    try {
      const links = read(linksFile, {});
      for (const [i, d] of docs.entries()) {
        if (d.ext !== "lesson" || !d.base || replaySource(d.room)) continue;
        const room = links?.[d.base];
        if (replaySource(room)) docs[i] = { ...d, room };
      }
    } catch {
      errors.push("无法读取本地回放链接索引");
    }
  }
  if (s.id !== "demo")
    docs.sort((a, b) =>
      a.name.localeCompare(b.name, "zh-CN", { numeric: true }),
    );
  const studio = bundle(studioDir(home, s.id));
  const vectors = prepare(home, s.id, docs, read(db(s), {}), {
    ...studio,
    lessons: studio?.lessons || [],
    recordings,
  });
  return { docs, errors, vectors };
}
const vision = path.resolve(".local/vision");
const hasVision = fs.existsSync(vision) || portableOcr;
const hasBook = fs.existsSync(".local/book") || portableOcr;
function ocr(bytes) {
  return new Promise((resolve, reject) => {
    const native = fs.existsSync(vision);
    const child = execFile(
      native ? vision : process.execPath,
      native ? [] : ["server/ocr.js"],
      { timeout: 30000, windowsHide: true },
      (err, stdout) =>
      err
        ? reject(Error("无法识别图片，请检查本地 OCR 组件"))
        : resolve(stdout.trim()),
    );
    child.stdin.on("error", () => {});
    child.stdin.end(bytes);
  });
}
const types = {
  ".html": "text/html",
  ".css": "text/css",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".svg": "image/svg+xml",
  ".pdf": "application/pdf",
  ".jpg": "image/jpeg",
  ".bcmap": "application/octet-stream",
  ".wasm": "application/wasm",
};
function send(res, file) {
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
    res.writeHead(404);
    return res.end();
  }
  res.setHeader(
    "Content-Type",
    types[path.extname(file).toLowerCase()] || "application/octet-stream",
  );
  fs.createReadStream(file).pipe(res);
}
const scanPath = (key) => path.join(home, "index", key + ".ocr");
const modelPath = path.join(home, "assistant.json");
const defaultModel =
  process.env.MODEL_URL || process.env.MODEL_KEY
    ? process.env.MODEL_NAME || "gpt-4.1-mini"
    : "";
let assistant = read(
  modelPath,
  defaultModel
    ? {
        name: defaultModel,
        base: process.env.MODEL_URL || "https://api.openai.com/v1",
        key: process.env.MODEL_KEY || "",
      }
    : {},
);
http
  .createServer({ requestTimeout: 1800000 }, async (req, res) => {
    try {
      const host = req.headers.host;
      const bridge =
        req.url === "/api/course-bridge" &&
        req.method === "POST" &&
        paired(home, req);
      const confirming = pairing.accepts(req);
      const fromExtension = bridge || confirming;
      if (req.url === "/api/course-bridge" && !bridge)
        throw Error("请先在 SOS Class 的「回放与录制」中配对扩展");
      // Allow links from other sites to open the app, never its APIs.
      const homeNavigation =
        req.method === "GET" &&
        (req.url === "/" ||
          req.url === "/index.html" ||
          /^\/\?space=[a-z0-9-]+$/.test(req.url)) &&
        req.headers["sec-fetch-mode"] === "navigate" &&
        req.headers["sec-fetch-dest"] === "document";
      if (
        !["127.0.0.1:" + port, "localhost:" + port].includes(host) ||
        (!fromExtension &&
          !homeNavigation &&
          req.headers["sec-fetch-site"] === "cross-site") ||
        (!fromExtension &&
          req.headers.origin &&
          req.headers.origin !== "http://" + host)
      )
        throw Error("仅允许本机同源访问");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("X-Frame-Options", "DENY");
      const url = new URL(req.url, "http://" + host),
        route = url.pathname,
        query = url.searchParams;
      if (!route.startsWith("/api/")) {
        const base = path.resolve("dist"),
          file = path.resolve(
            base,
            "." + (route === "/" ? "/index.html" : route),
          );
        if (!file.startsWith(base + path.sep)) throw Error("路径错误");
        return send(res, file);
      }
      res.setHeader("Cache-Control", "no-store");
      const json = (o) => {
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify(o));
      };
      if (req.method === "POST" && req.headers["x-study"] !== "1")
        throw Error("请求无效");
      if (
        ["/api/extension/reveal", "/api/extension/begin"].includes(route) &&
        req.headers.origin !== "http://" + host
      )
        throw Error("请从本机 SOS Class 打开扩展设置");
      if (route === "/api/extension" && req.method === "GET")
        return json(extensionInfo(home));
      if (route === "/api/extension/reveal" && req.method === "POST") {
        await revealExtension();
        return json({ ok: true });
      }
      if (relay && (route === "/api/relay" || route.startsWith("/api/relay/"))) return await relay.send(req,res,route);
      if (route === "/api/share/download" && req.method === "GET")
        return await deliver(query.get("ticket"), res);
      if (
        ["/api/share/preview", "/api/share/import"].includes(route) &&
        req.method === "POST"
      ) {
        const preview = route.endsWith("preview");
        const result = await receive(req, home, preview);
        if (preview) return json(result);
        const { space, state, cleanup } = result;
        try {
          save(db(space), state);
          save(registry, [...spaces, space]);
          spaces.push(space);
        } catch (e) {
          cleanup();
          fs.rmSync(db(space), { force: true });
          throw e;
        }
        return json({ id: space.id });
      }
      const space = spaces.find((x) => x.id === query.get("space"));
      if (space && (req.method === "GET" || req.method === "HEAD")) {
        const dir = studioDir(home, space.id);
        if (route === "/api/studio") {
          const data = bundle(dir);
          if (!data) return json(null);
          const { cards, ...info } = data;
          return json(info);
        }
        if (route === "/api/studio/asset")
          return studioAsset(req, res, dir, query.get("key"));
      }
      if (space && route === "/api/batch" && req.method === "POST") {
        if (!speech || !hasMedia) throw Error("未启用本地整节转写");
        return await batch(req, res, url, home, space.id);
      }
      if (
        space &&
        route === "/api/frame" &&
        /^[a-f0-9-]{36}$/.test(query.get("id"))
      ) {
        return send(
          res,
          path.join(frameDir(home, space.id), query.get("id") + ".jpg"),
        );
      }
      let length = 0,
        chunks = [];
      const maxLength = route.startsWith("/api/extension/") ? 1024 : 100 * 1024 * 1024;
      for await (const chunk of req) {
        if ((length += chunk.length) > maxLength)
          throw Error("文件过大");
        chunks.push(chunk);
      }
      const bytes = Buffer.concat(chunks),
        post = req.method === "POST";
      const body =
        post && req.headers["content-type"] === "application/json"
          ? JSON.parse(bytes.toString())
          : {};
      if (route === "/api/extension/begin" && post)
        return json(pairing.begin(body));
      if (confirming) return json(pairing.confirm(req, body.token));
      if (route === "/api/web-repair" && post)
        return json(await researchConcept(body));
      if (bridge && body.action === "capabilities")
        return json(replayCapabilities());
      // Only a click in the paired extension can create a course from the
      // platform. The new directory is always inside the local study home.
      if (bridge && body.action === "syncTerm") {
        const { course, workspace, source } = body;
        if (!/^\d{1,30}:\d{1,30}$/.test(source || ""))
          throw Error("无法识别平台课程编号");
        const target = courseSpace(spaces, course, workspace, (name) => {
          const id = randomUUID();
          return { id, name, root: path.join(home, id) };
        });
        semester(home, target, {
          action: "sync", course, source, ...semesterRange(),
        });
        if (!spaces.includes(target)) {
          dir(target.root);
          save(registry, [...spaces, target]);
          spaces.push(target);
        }
        return json({ id: target.id });
      }
      if (bridge && body.action === "offer")
        return json(
          await offer(
            home,
            courseSpace(spaces, body.course, body.workspace),
            body,
          ),
        );
      if (
        bridge &&
        [
          "catalog",
          "heartbeat",
          "offset",
          "chunk",
          "subtitles",
          "fail",
        ].includes(body.action)
      )
        return json(
          semester(
            home,
            courseSpace(spaces, body.course, body.workspace),
            body,
          ),
        );
      if (
        route === "/api/semester" &&
        space &&
        post &&
        ["sync", "pause", "status"].includes(body.action)
      )
        return json(semester(home, space, body));
      if (route === "/api/model" && post) {
        const config = settings(body, assistant);
        if (body.test) return json({ message: await verifyModel(config) });
        save(modelPath, config);
        assistant = config;
        return json({ ok: true });
      }
      if (route === "/api/spaces") {
        if (post) {
          const id = randomUUID(),
            name = body.name.trim().slice(0, 60);
          if (!name) throw Error("请填写工作区名称");
          let root = body.root.trim();
          if (!root) {
            root = path.join(home, id);
            dir(root);
          } else {
            if (!path.isAbsolute(root) || !fs.statSync(root).isDirectory())
              throw Error("请输入已有文件夹的绝对路径");
            root = fs.realpathSync(root);
            if ([homedir(), home, "/"].includes(root))
              throw Error("请选择单独的课程目录");
          }
          spaces.push({ id, name, root });
          save(registry, spaces);
        }
        return json({
          spaces: spaces.map((s) => ({
            ...s,
            studio: !!bundle(studioDir(home, s.id)),
          })),
          model: assistant.name || "",
          modelBase: assistant.base || "",
          hasKey: !!assistant.key,
          book: hasBook,
          osCourse: process.env.OS_COURSE_URL || "",
          speech,
          batch: speech && hasMedia,
          timetable: fs.existsSync(".local/timetable"),
          sharing: true,
          relay: relay?.info,
          vision: hasVision,
        });
      }
      const s = spaces.find((x) => x.id === query.get("space"));
      if (!s) throw Error("找不到工作区");
      if (route === "/api/speech" && post) return json(await transcribe(bytes));
      if (route === "/api/timetable" && post) {
        const { stdout } = await promisify(execFile)(
          path.resolve(".local/timetable"),
          [],
          { timeout: 12000 },
        );
        return json(JSON.parse(stdout));
      }
      if (route === "/api/replay-export" && req.method === "GET") {
        const base = query.get("base");
        const zip = replayExport(home, s.id, base);
        res.setHeader("Content-Type", "application/zip");
        res.setHeader("Content-Disposition", "attachment");
        return res.end(zip);
      }
      if (route === "/api/lesson" && !post) {
        const base = query.get("base") || "";
        if (!/^[\p{L}\p{N}()（） _-]+-\d{13}$/u.test(base))
          throw Error("无效的课程编号");
        return json(read(path.join(archive(s), base + ".lesson.json"), {}));
      }
      if (route === "/api/replay" && post) {
        const title = String(body.title || "")
          .replace(/[^\p{L}\p{N}()（） _-]/gu, "")
          .trim()
          .slice(0, 55);
        const hasText =
          body.vtt?.startsWith("WEBVTT") && body.vtt.includes("-->");
        const indexed =
          Array.isArray(body.chapters) && body.chapters.length > 0;
        if (!title || (!hasText && !indexed))
          throw Error("请检查标题和课程内容");
        dir(archive(s));
        const base = title + "-" + Date.now();
        const file = path.join(archive(s), base);
        const written = [];
        function put(ext, data) {
          fs.writeFileSync(file + ext, data, { mode: 0o600, flag: "wx" });
          written.push(file + ext);
        }
        try {
          if (hasText) put(".vtt", body.vtt);
          if (body.summary?.trim()) put("-总结.md", body.summary);
          if (indexed)
            put(
              ".lesson.json",
              JSON.stringify({
                title,
                chapters: body.chapters,
                details: body.details,
              }),
            );
        } catch (e) {
          written.forEach((p) => fs.unlinkSync(p));
          throw e;
        }
        return json({ name: base });
      }
      if (route === "/api/state") {
        if (!post) return json(read(db(s), {}));
        const next = workspaceSave(body, read(db(s), {}));
        if (!next) {
          res.statusCode = 409;
          return json({ error: "其他窗口已更新这门课。本页更改尚未保存，请先复制需要保留的内容，再刷新页面。" });
        }
        save(db(s), next);
        return json({ _revision: next._revision });
      }
      if (route === "/api/upload" && post) {
        const name = path.basename(query.get("name") || "");
        if (!supported.test(name) || name.startsWith("."))
          throw Error("不支持该格式");
        try {
          fs.writeFileSync(path.join(s.root, name), bytes, { flag: "wx" });
        } catch (e) {
          throw Error(
            e.code === "EEXIST" ? name + " 已存在，请更名后重试" : e.message,
          );
        }
        return json({ id: hash(s.id + path.join(s.root, name)) });
      }
      if (route === "/api/ocr" && post) return json({ text: await ocr(bytes) });
      if (route === "/api/ask" && post && assistant.name) {
        const requested = Number(body.maxTokens);
        const limit = Number.isFinite(requested)
          ? Math.min(8000, Math.max(256, Math.round(requested)))
          : body.brief
            ? 250
            : 2400;
        const controller = new AbortController();
        const cancel = () => controller.abort();
        res.once("close", cancel);
        try {
          return json(await tutor(body.prompt, body.history, assistant, limit, controller.signal, body.purpose));
        } finally {
          res.off("close", cancel);
        }
      }
      if (route === "/api/inbox") return json(jobStatus(home, s.id));
      const { docs, errors, vectors } = await index(s);
      if (
        route === "/api/share/files" ||
        (route === "/api/share/export" && post)
      ) {
        const rows = inventory(home, s, docs, read(db(s), {}));
        if (route === "/api/share/files")
          return json(rows.map(({ file, doc, refs, ...info }) => info));
        return json(issue(rows, body.ids, body.pack));
      }
      if (route === "/api/recording") {
        const doc = docs.find((d) => d.id === query.get("id") && d.recording);
        if (doc)
          return streamFile(
            req,
            res,
            path.join(archive(s), doc.base + "." + doc.mediaExt),
            {
              mp4: "video/mp4",
              m4v: "video/mp4",
              mov: "video/quicktime",
              mp3: "audio/mpeg",
              wav: "audio/wav",
            }[doc.mediaExt] || "audio/mp4",
          );
      }
      if (route === "/api/semantic" && post) {
        const q = String(body.q || "").slice(0, 320);
        const hits = await nearest(vectors, q);
        return json({
          hits,
          count: vectors?.count || 0,
          total: vectors?.parts.length || 0,
          enabled: !!vectors && !vectors.failed,
        });
      }
      if (route === "/api/recognize" && post) {
        const doc = docs.find(
          (x) => x.id === body.id && x.ext === "pdf" && x.file,
        );
        if (!doc || !hasBook)
          throw Error("无法识别该文件");
        const source = cache.get(doc.key);
        if (body.page !== undefined) {
          const i = body.page;
          if (!Number.isInteger(i) || !source.pages[i]) throw Error("页码无效");
          if (source.scanning && !source.pages[i].ocrDone)
            throw Error("正在识别图片文字，请稍后再生成学习卡");
          await recognize(source, scanPath(doc.key), i);
          if (!source.pages[i].ocrDone && source.scanError) throw Error(source.scanError);
          return json({ page: source.pages[i] });
        }
        recognize(source, scanPath(doc.key));
        return json({ ok: true });
      }
      if (route === "/api/file") {
        const doc = docs.find(
          (x) =>
            x.id === query.get("id") &&
            x.file &&
            /^(pdf|png|jpe?g|webp)$/.test(x.ext),
        );
        if (doc)
          return streamFile(
            req,
            res,
            doc.file,
            doc.ext === "pdf"
              ? "application/pdf"
              : "image/" + (doc.ext === "jpg" ? "jpeg" : doc.ext),
          );
      }
      if (route === "/api/docs") {
        const version = hash(
          JSON.stringify(
            docs.map((x) => [
              x.id,
              x.created,
              x.room,
              x.scanning,
              x.scanError,
              x.pages.filter((p) => p.ocrDone).length,
            ]),
          ) + JSON.stringify(errors),
        );
        return json(
          version === query.get("version")
            ? { version }
            : { docs: docs.map(({ file, key, ...d }) => d), errors, version },
        );
      }
      throw Error("接口不可用");
    } catch (e) {
      if (res.headersSent || res.destroyed) return res.destroy();
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: e.message }));
    }
  })
  .listen(port, "127.0.0.1", () =>
    console.log("SOS Class  http://127.0.0.1:" + port),
  );

watchInboxes(home, spaces, index, (s) => read(db(s), {}));

watchPreviews(home, spaces, index, (s) => read(db(s), {}));
