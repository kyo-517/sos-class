import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { pipeline } from "node:stream/promises";
// Optional ephemeral ciphertext relay. No course database or access to the local study server.
import http from "node:http";
import https from "node:https";
import { randomBytes } from "node:crypto";
import { pathToFileURL } from "node:url";
export function createRelay(token, ttl = 86400000, options = {}) {
  if (!token || token.length < 24)
    throw Error("请提供至少 24 位随机 SOS_UPLOAD_TOKEN");
  const maxRecipients = options.maxRecipients ?? 10;
  if (
    !Number.isInteger(maxRecipients) ||
    maxRecipients < 1 ||
    maxRecipients > 100
  )
    throw Error("每码领取人数上限须为 1–100 的整数");
  const packs = new Map();
  // Only the operator can place ciphertext here. Public uploads stay temporary.
  function pinned(id) {
    if (!options.pinnedDir) return;
    const file = path.join(options.pinnedDir, id);
    try {
      const stat = fs.lstatSync(file);
      if (stat.isFile() && stat.size >= 33 && stat.size <= limit)
        return { file, size: stat.size };
    } catch {
      // A removed file revokes the code immediately.
    }
  }
  const uploads = new Map();
  const block = 4 * 1024 ** 2;
  const limit =
    Math.min(2048, Math.max(2, Number(process.env.SOS_RELAY_MB) || 256)) *
    1024 ** 2;
  const capacity = options.capacity ?? Math.max(limit * 2, 64 * 1024 * 1024);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sos-relay-"));
  function discard(file) {
    fs.rmSync(file, { force: true });
  }
  let reserved = 0;
  function reclaim(id, data) {
    if (
      data.claims.size >= maxRecipients &&
      [...data.claims.values()].every((claim) => claim.complete)
    ) {
      packs.delete(id);
      discard(data.file);
    }
  }
  function expire() {
    for (const [id, p] of uploads) {
      if (!p.busy && p.until <= Date.now()) {
        uploads.delete(id);
        if (!p.complete) {
          reserved -= p.size;
          discard(p.file);
        }
      }
    }
    for (const [id, p] of packs)
      if (p.until <= Date.now()) {
        packs.delete(id);
        discard(p.file);
      }
  }
  const timer = setInterval(expire, 60000).unref();
  const server = options.tls
    ? https.createServer(options.tls)
    : http.createServer();
  server.on("request", async (req, res) => {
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
      const data = packs.get(match[1]) ?? pinned(match[1]);
      if (!data) return end(404);
      const claim = req.headers["x-claim"];
      const start = claim ? Number(req.headers["x-offset"]) : 0;
      if (claim && !/^[a-f0-9]{48}$/.test(claim)) return end(400);
      if (!Number.isSafeInteger(start) || start < 0 || start > data.size)
        return end(400);

      // Pinned packs support stateless retries, even after a server restart.
      let receiver;
      if (data.claims) {
        const key = claim || "guest:" + randomBytes(24).toString("hex");
        receiver = data.claims.get(key);
        if (!receiver) {
          if (start !== 0 || data.claims.size >= maxRecipients) return end(404);
          receiver = { complete: false };
          data.claims.set(key, receiver);
        }
      }
      function complete() {
        if (!receiver) return;
        receiver.complete = true;
        reclaim(match[1], data);
      }
      if (start === data.size) {
        complete();
        return end(204);
      }
      res.setHeader("Content-Type", "application/octet-stream");
      res.setHeader("Content-Length", data.size - start);
      if (claim) res.setHeader("X-Offset", start);
      try {
        await pipeline(fs.createReadStream(data.file, { start }), res);
        if (!claim) complete();
      } catch {
        res.destroy();
      }
      return;
    }
    if (req.url === "/v1/packs/append") {
      if (req.headers.authorization !== "Bearer " + token) return end(403);
      const session = req.headers["x-upload"];
      const size = Number(req.headers["x-size"]);
      const offset = Number(req.headers["x-offset"]);
      const length = Number(req.headers["content-length"]);
      if (
        !/^[a-f0-9]{48}$/.test(session || "") ||
        !Number.isSafeInteger(size) ||
        size < 33 ||
        size > limit ||
        !Number.isSafeInteger(offset) ||
        offset < 0 ||
        offset >= size ||
        offset % block ||
        length !== Math.min(size - offset, block)
      )
        return end(400);
      let item = uploads.get(session);
      if (!item) {
        if (offset !== 0) return end(409);
        if (
          packs.size + uploads.size >= 512 ||
          reserved +
            size +
            [...packs.values()].reduce((n, p) => n + p.size, 0) >
            capacity
        )
          return end(503);
        if (options.minFree) {
          try {
            const disk = fs.statfsSync(dir);
            if (disk.bavail * disk.bsize < options.minFree + reserved + size)
              return end(503);
          } catch {
            return end(503);
          }
        }
        const id = randomBytes(12).toString("base64url");
        item = {
          id,
          file: path.join(dir, id),
          size,
          received: 0,
          until: Date.now() + 1800000,
        };
        uploads.set(session, item);
        reserved += size;
      }
      if (size !== item.size || item.busy || offset > item.received)
        return end(409);
      item.busy = true;
      try {
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        const data = Buffer.concat(chunks);
        if (
          data.length !== length ||
          (!offset && !/^SOS[12]$/.test(data.toString("ascii", 0, 4)))
        )
          return end(400);
        if (offset < item.received)
          return item.complete ? end(201, item.id) : end(204);
        const f = await fs.promises.open(item.file, offset ? "r+" : "w", 0o600);
        try {
          if ((await f.write(data, 0, length, offset)).bytesWritten !== length)
            return end(503);
        } finally {
          await f.close();
        }
        item.received += length;
        item.until = Date.now() + 1800000;
        if (item.received < size) return end(204);
        item.complete = true;
        reserved -= size;
        packs.set(item.id, {
          file: item.file,
          size,
          until: Date.now() + ttl,
          claims: new Map(),
        });
        return end(201, item.id);
      } catch {
        if (!res.destroyed) end(503);
        return;
      } finally {
        item.busy = false;
      }
    }
    if (req.url !== "/v1/packs") return end(404);
    if (req.headers.authorization !== "Bearer " + token) return end(403);
    const size = Number(req.headers["content-length"]);
    if (!Number.isSafeInteger(size) || size < 33 || size > limit)
      return end(413);
    if (
      packs.size >= 512 ||
      reserved + size + [...packs.values()].reduce((n, p) => n + p.size, 0) >
        capacity
    )
      return end(503);
    if (options.minFree) {
      try {
        const disk = fs.statfsSync(dir);
        if (disk.bavail * disk.bsize < options.minFree + reserved + size)
          return end(503);
      } catch {
        return end(503);
      }
    }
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
      packs.set(id, {
        file,
        size,
        until: Date.now() + ttl,
        claims: new Map(),
      });
      end(201, id);
    } catch {
      discard(file);
      if (!res.destroyed) end(400);
    } finally {
      reserved -= size;
    }
  });
  server.requestTimeout = 1800000;
  server.headersTimeout = 15000;
  server.maxConnections = 64;
  server.setTimeout(120000);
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
