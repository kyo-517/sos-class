import fs from "node:fs";
import path from "node:path";
import https from "node:https";
import { randomBytes } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { uploadStream } from "./relay-upload.js";

const maxSize = 2 * 1024 ** 3;
const certificateError = /CERT|ALTNAME|SELF_SIGNED/;

// Local server selects a fixed endpoint. A share code cannot supply a URL,
// change the CA or cause the upload credential to be forwarded elsewhere.
export function connector(home, bundled = path.resolve("relay-public")) {
  const own = path.join(home, "relay");
  const local = fs.existsSync(path.join(own, "origin"));
  const root = local ? own : bundled;
  if (!fs.existsSync(path.join(root, "origin"))) return;
  const read = (n) => fs.readFileSync(path.join(root, n), "utf8").trim();
  const origin = read("origin");
  const url = new URL(origin);
  if (url.protocol !== "https:" || origin !== url.origin)
    throw Error("中转服务地址无效");
  const ca = read("cert.pem");
  const key =
    local && fs.existsSync(path.join(own, "upload.key"))
      ? read("upload.key")
      : "";
  const info = {
    origin,
    send: !!key,
    clientVersion: JSON.parse(
      fs.readFileSync(new URL("../package.json", import.meta.url), "utf8"),
    ).version,
  };
  // A retry of the local download reuses this recipient's claim. The relay
  // lets only this connector resume that claim, including after a reset.
  const claims = new Map();

  function claim(id) {
    let value = claims.get(id);
    if (!value) {
      value = randomBytes(24).toString("hex");
      claims.set(id, value);
    }
    return value;
  }

  function request(target, headers = {}, timeout = 160000) {
    return new Promise((resolve, reject) => {
      const upstream = https.request(target, {
        ca,
        rejectUnauthorized: true,
        method: "POST",
        agent: false,
        headers: {
          "X-SOS-Class": "1",
          "Content-Length": 0,
          ...headers,
        },
      });
      upstream.setTimeout(timeout, () =>
        upstream.destroy(
          Object.assign(Error("中转站响应超时"), { code: "ETIMEDOUT" }),
        ),
      );
      upstream.once("error", reject);
      upstream.once("response", (reply) => {
        reply.setTimeout(timeout, () =>
          reply.destroy(
            Object.assign(Error("中转站传输超时"), { code: "ETIMEDOUT" }),
          ),
        );
        resolve(reply);
      });
      upstream.end();
    });
  }

  async function discard(reply) {
    for await (const _ of reply) {
      // Drain the small error body before opening the next connection.
    }
  }

  async function acknowledge(id, receivingClaim, size) {
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        const reply = await request(
          origin + "/v1/packs/" + id + "/take",
          { "X-Claim": receivingClaim, "X-Offset": size },
          20000,
        );
        const status = reply.statusCode;
        await discard(reply);
        if (status === 204 || status === 404) {
          claims.delete(id);
          return;
        }
        if (status !== 503) return;
      } catch (error) {
        if (certificateError.test(error.code || "")) return;
      }
      await delay(400 * (attempt + 1));
    }
  }

  async function receive(id, res) {
    const receivingClaim = claim(id);
    let offset = 0;
    let total;
    let failures = 0;
    let localClosed = false;
    const closed = () => {
      if (!res.writableFinished) localClosed = true;
    };
    res.once("close", closed);
    const fail = (status) => {
      if (!res.headersSent && !res.destroyed) {
        res.writeHead(status);
        res.end();
      } else if (!res.destroyed) res.destroy();
    };
    try {
      while (total === undefined || offset < total) {
        if (localClosed) return;
        let reply;
        try {
          reply = await request(origin + "/v1/packs/" + id + "/take", {
            "X-Claim": receivingClaim,
            "X-Offset": offset,
          });
        } catch (error) {
          if (certificateError.test(error.code || "")) return fail(502);
          if (++failures >= 12) return fail(502);
          await delay(Math.min(5000, 400 * failures));
          continue;
        }
        if (reply.statusCode === 404) {
          await discard(reply);
          return fail(404);
        }
        if (reply.statusCode === 503) {
          await discard(reply);
          if (++failures >= 12) return fail(503);
          await delay(Math.min(5000, 400 * failures));
          continue;
        }
        if (reply.statusCode !== 200) {
          await discard(reply);
          return fail(reply.statusCode === 413 ? 413 : 502);
        }
        const returned = Number(reply.headers["x-offset"]);
        const remaining = Number(reply.headers["content-length"]);
        if (returned !== offset || !Number.isSafeInteger(remaining)) {
          reply.destroy();
          return fail(502);
        }
        if (total === undefined) {
          total = offset + remaining;
          if (!Number.isSafeInteger(total) || total < 33 || total > maxSize) {
            reply.destroy();
            return fail(413);
          }
          res.writeHead(200, {
            "Content-Type": "application/octet-stream",
            "Content-Length": total,
          });
        }
        if (remaining !== total - offset) {
          reply.destroy();
          return fail(502);
        }
        let received = 0;
        try {
          for await (const part of reply) {
            if (localClosed) {
              reply.destroy();
              return;
            }
            const data = Buffer.isBuffer(part) ? part : Buffer.from(part);
            received += data.length;
            if (offset + data.length > total) {
              reply.destroy();
              throw Error("中转站返回的数据超过声明长度");
            }
            const writable = res.write(data);
            offset += data.length;
            if (!writable && !localClosed)
              await new Promise((resolve) => {
                const done = () => {
                  res.off("drain", done);
                  res.off("close", done);
                  resolve();
                };
                res.once("drain", done);
                res.once("close", done);
              });
          }
          if (!reply.complete || received !== remaining)
            throw Error("中转站连接提前结束");
          failures = 0;
        } catch {
          if (localClosed) return;
          if (++failures >= 12) return fail(502);
          await delay(Math.min(5000, 400 * failures));
        }
      }
      if (offset !== total || total === undefined) return fail(502);
      await new Promise((resolve, reject) => {
        if (res.writableFinished) return resolve();
        res.once("finish", resolve);
        res.once("error", reject);
        res.end();
      });
      await acknowledge(id, receivingClaim, total);
    } catch {
      fail(502);
    } finally {
      res.off("close", closed);
    }
  }

  async function send(req, res, route) {
    res.setHeader("Cache-Control", "no-store");
    const end = (code) => {
      if (!res.headersSent) res.writeHead(code);
      if (!res.writableEnded) res.end();
    };
    const upload = route === "/api/relay";
    const take = /^\/api\/relay\/([\w-]{16})\/take$/.exec(route);
    if (!upload && !take) return end(404);
    if (req.method !== "POST" || req.headers["x-study"] !== "1")
      return end(403);
    if (upload && !key) return end(403);
    const length = Number(req.headers["content-length"] ?? 0);
    if (
      !Number.isSafeInteger(length) ||
      (upload && (length < 33 || length > maxSize)) ||
      (!upload && length !== 0)
    )
      return end(413);
    if (upload) {
      try {
        const id = await uploadStream(req, length, origin, ca, key);
        res.writeHead(201, { "Content-Type": "text/plain" });
        res.end(id);
      } catch {
        if (!req.aborted && !res.destroyed) end(502);
      }
      return;
    }
    await receive(take[1], res);
  }

  return { info, send };
}
