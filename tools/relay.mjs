import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { pipeline } from "node:stream/promises";
// Optional ephemeral ciphertext relay. No course database or access to the local study server.
import http from "node:http";
import { randomBytes } from "node:crypto";
import { pathToFileURL } from "node:url";
export function createRelay(token, ttl = 86400000) {
  if (!token || token.length < 24)
    throw Error("请提供至少 24 位随机 SOS_UPLOAD_TOKEN");
  const packs = new Map();
  const limit =
    Math.min(2048, Math.max(2, Number(process.env.SOS_RELAY_MB) || 256)) *
    1024 ** 2;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sos-relay-"));
  function discard(file) {
    fs.rmSync(file, { force: true });
  }
  let reserved = 0;
  function expire() {
    for (const [id, p] of packs)
      if (p.until <= Date.now()) {
        packs.delete(id);
        discard(p.file);
      }
  }
  const timer = setInterval(expire, 60000).unref();
  const server = http.createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const end = (status, data) => {
      res.writeHead(status);
      res.end(data);
    };
    if (req.headers.origin) {
      if (!/^http:\/\/(127\.0\.0\.1|localhost):4317$/.test(req.headers.origin))
        return end(403);
      res.setHeader("Access-Control-Allow-Origin", req.headers.origin);
      res.setHeader("Access-Control-Allow-Methods", "POST");
      res.setHeader(
        "Access-Control-Allow-Headers",
        "Authorization, Content-Type, X-SOS-Class",
      );
    }
    if (req.method === "OPTIONS") return end(204);
    if (req.method !== "POST" || req.headers["x-sos-class"] !== "1")
      return end(403);
    expire();
    const match = /^\/v1\/packs\/([\w-]{16})\/take$/.exec(req.url);
    if (match) {
      const data = packs.get(match[1]);
      if (!data) return end(404);
      packs.delete(match[1]);
      res.setHeader("Content-Type", "application/octet-stream");
      res.setHeader("Content-Length", data.size);
      try {
        await pipeline(fs.createReadStream(data.file), res);
      } catch {
        res.destroy();
      } finally {
        discard(data.file);
      }
      return;
    }
    if (req.url !== "/v1/packs") return end(404);
    if (req.headers.authorization !== "Bearer " + token) return end(403);
    const size = Number(req.headers["content-length"]);
    if (!Number.isSafeInteger(size) || size < 33 || size > limit)
      return end(413);
    if (
      packs.size >= 512 ||
      reserved + size + [...packs.values()].reduce((n, p) => n + p.size, 0) >
        Math.max(limit * 2, 64 * 1024 * 1024)
    )
      return end(503);
    reserved += size;
    const id = randomBytes(12).toString("base64url"),
      file = path.join(dir, id);
    try {
      await pipeline(
        req,
        fs.createWriteStream(file, { flags: "wx", mode: 0o600 }),
      );
      const magic = Buffer.alloc(4),
        fd = fs.openSync(file, "r");
      try {
        fs.readSync(fd, magic, 0, 4, 0);
      } finally {
        fs.closeSync(fd);
      }
      if (
        fs.statSync(file).size !== size ||
        !/^SOS[12]$/.test(magic.toString())
      ) {
        discard(file);
        return end(400);
      }
      packs.set(id, { file, size, until: Date.now() + ttl });
      end(201, id);
    } catch {
      discard(file);
      if (!res.destroyed) end(400);
    } finally {
      reserved -= size;
    }
  });
  server.requestTimeout = 1800000;
  server.on("close", () => {
    clearInterval(timer);
    fs.rmSync(dir, { force: true, recursive: true });
  });
  return server;
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const relay = createRelay(process.env.SOS_UPLOAD_TOKEN).listen(
    Number(process.env.RELAY_PORT || 4321),
    "127.0.0.1",
  );
  for (const signal of ["SIGTERM", "SIGINT"])
    process.once(signal, () => relay.close());
}
