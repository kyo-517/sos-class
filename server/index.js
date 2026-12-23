import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { homedir } from "node:os";
import { randomUUID, createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { parse, tutor } from "./agent.js";
import { demo } from "./demo.js";

if (fs.existsSync(".env")) process.loadEnvFile(".env");
const home = path.resolve(
  process.env.STUDY_HOME || path.join(homedir(), ".sos-class"),
);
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
  { id: "demo", name: "我的学习空间", root: path.join(home, "示例课件") },
]);
const db = (s) => path.join(home, s.id + ".json");
if (!fs.existsSync(registry)) {
  dir(spaces[0].root);
  save(db(spaces[0]), demo().state);
  save(registry, spaces);
}
const supported = /\.(pdf|pptx|md|txt|vtt|srt)$/i;
const cache = new Map(),
  hash = (s) => createHash("sha256").update(s).digest("hex").slice(0, 20);
const running = new Map();
async function index(s) {
  if (running.has(s.id)) return running.get(s.id);
  const task = scan(s).finally(() => running.delete(s.id));
  running.set(s.id, task);
  return task;
}
async function scan(s) {
  const docs = s.id === "demo" ? demo().docs : [],
    errors = [];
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
      try {
        const stat = fs.statSync(file);
        if (stat.size > 100 * 1024 * 1024) throw Error("文件超过 100 MB");
        const key = hash(file + ":" + stat.mtimeMs + ":" + stat.size);
        if (!cache.has(key)) {
          const ext = path.extname(file).slice(1).toLowerCase();
          const entry = path.join(home, "index", "v3-" + key + ".json");
          const pages =
            read(entry, null) ||
            (await parse(await fs.promises.readFile(file), ext));
          if (!fs.existsSync(entry)) save(entry, pages);
          if (!pages.length) throw Error("没有可读取的内容");
          cache.set(key, {
            name: path.parse(file).name,
            ext,
            pages,
            file,
            created: stat.mtimeMs,
          });
        }
        const course =
          path.relative(s.root, file).split(path.sep).length === 1
            ? s.name
            : path.relative(s.root, file).split(path.sep)[0];
        docs.push({ ...cache.get(key), id: hash(s.id + file), course });
      } catch (e) {
        errors.push(f.name + " · " + e.message);
      }
    }
  }
  await walk(s.root);
  if (s.id !== "demo")
    docs.sort((a, b) =>
      a.name.localeCompare(b.name, "zh-CN", { numeric: true }),
    );
  return { docs, errors };
}
const vision = path.resolve(".local/vision");
function ocr(bytes) {
  return new Promise((resolve, reject) => {
    const child = execFile(vision, [], { timeout: 20000 }, (err, stdout) =>
      err
        ? reject(Error("无法识别图片，请检查 Vision 环境"))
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
const model =
  process.env.MODEL_URL || process.env.MODEL_KEY
    ? process.env.MODEL_NAME || "gpt-4.1-mini"
    : "";
http
  .createServer(async (req, res) => {
    try {
      const host = req.headers.host;
      if (
        !["127.0.0.1:" + port, "localhost:" + port].includes(host) ||
        req.headers["sec-fetch-site"] === "cross-site" ||
        (req.headers.origin && req.headers.origin !== "http://" + host)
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
      let length = 0,
        chunks = [];
      for await (const chunk of req) {
        if ((length += chunk.length) > 100 * 1024 * 1024)
          throw Error("文件过大");
        chunks.push(chunk);
      }
      const bytes = Buffer.concat(chunks),
        post = req.method === "POST";
      const body =
        post && req.headers["content-type"] === "application/json"
          ? JSON.parse(bytes.toString())
          : {};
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
        return json({ spaces, model, vision: fs.existsSync(vision) });
      }
      const s = spaces.find((x) => x.id === query.get("space"));
      if (!s) throw Error("找不到工作区");
      if (route === "/api/state") {
        if (post) save(db(s), body);
        return json(post ? {} : read(db(s), {}));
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
        return json({});
      }
      if (route === "/api/ocr" && post) return json({ text: await ocr(bytes) });
      if (route === "/api/ask" && post && model)
        return json({ text: await tutor(body.prompt, body.history) });
      const { docs, errors } = await index(s);
      if (route === "/api/file") {
        const doc = docs.find(
          (x) => x.id === query.get("id") && x.ext === "pdf",
        );
        if (doc) return send(res, doc.file);
      }
      if (route === "/api/docs") {
        const version = hash(
          JSON.stringify(docs.map((x) => [x.id, x.created])) +
            JSON.stringify(errors),
        );
        return json(
          version === query.get("version")
            ? { version }
            : { docs: docs.map(({ file, ...d }) => d), errors, version },
        );
      }
      throw Error("接口不可用");
    } catch (e) {
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: e.message }));
    }
  })
  .listen(port, "127.0.0.1", () =>
    console.log("SOS Class  http://127.0.0.1:" + port),
  );
