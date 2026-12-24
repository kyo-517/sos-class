import https from "node:https";
import { randomBytes } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

export const blockSize = 4 * 1024 ** 2;
const maxSize = 2 * 1024 ** 3;
const attempts = 12;
const certificateError = /CERT|ALTNAME|SELF_SIGNED/;

function requestBlock(origin, ca, key, session, size, offset, data) {
  return new Promise((resolve, reject) => {
    const req = https.request(
      origin + "/v1/packs/append",
      {
        method: "POST",
        ca,
        rejectUnauthorized: true,
        agent: false,
        headers: {
          "Content-Length": data.length,
          Authorization: "Bearer " + key,
          "X-SOS-Class": "1",
          "X-Size": size,
          "X-Upload": session,
          "X-Offset": offset,
        },
      },
      (res) => {
        let body = "";
        res.setEncoding("utf8");
        res.on("data", (part) => {
          if (body.length <= 32) body += part;
        });
        res.once("error", reject);
        res.once("end", () =>
          resolve({ status: res.statusCode || 0, id: body }),
        );
      },
    );
    req.setTimeout(120000, () =>
      req.destroy(
        Object.assign(Error("中转站响应超时"), { code: "ETIMEDOUT" }),
      ),
    );
    req.once("error", reject);
    req.end(data);
  });
}

// Upload one already-buffered block. A lost acknowledgement is retried with the
// same session and offset, so the relay can return the original block ticket.
async function putBlock(
  origin,
  ca,
  key,
  session,
  size,
  offset,
  data,
  progress,
) {
  const complete = offset + data.length === size;
  for (let attempt = 0; ; attempt++) {
    try {
      const result = await requestBlock(
        origin,
        ca,
        key,
        session,
        size,
        offset,
        data,
      );
      if (complete && result.status === 201 && /^[\w-]{16}$/.test(result.id))
        return result.id;
      if (!complete && result.status === 204) return;
      if (![409, 429, 500, 502, 503, 504].includes(result.status))
        throw Object.assign(Error("中转站返回 " + result.status), {
          fatal: true,
        });
      throw Error("中转站暂时无法接收该分块");
    } catch (error) {
      if (
        error.fatal ||
        certificateError.test(error.code || "") ||
        attempt + 1 >= attempts
      )
        throw error;
      progress(offset, size, true);
      await delay(Math.min(5000, 500 * (attempt + 1)));
    }
  }
}

function reader(stream) {
  const iterator = stream[Symbol.asyncIterator]();
  let rest = Buffer.alloc(0);
  async function take(length) {
    const chunks = [];
    let received = 0;
    if (rest.length) {
      const n = Math.min(length, rest.length);
      chunks.push(rest.subarray(0, n));
      rest = rest.subarray(n);
      received = n;
    }
    while (received < length) {
      const part = await iterator.next();
      if (part.done) throw Error("上传连接中断");
      const data = Buffer.isBuffer(part.value)
        ? part.value
        : Buffer.from(part.value);
      const n = Math.min(length - received, data.length);
      if (n) chunks.push(data.subarray(0, n));
      rest = n < data.length ? data.subarray(n) : Buffer.alloc(0);
      received += n;
    }
    return chunks.length === 1 ? chunks[0] : Buffer.concat(chunks, length);
  }
  async function end() {
    if (rest.length) throw Error("上传数据超过声明长度");
    const extra = await iterator.next();
    if (!extra.done) throw Error("上传数据超过声明长度");
  }
  return { take, end };
}

// Forward an HTTP request without holding the whole package in memory. Only
// the current 4 MiB block is buffered while it is sent and, when needed, retried.
export async function uploadStream(
  stream,
  size,
  origin,
  ca,
  key,
  progress = () => {},
  session = randomBytes(24).toString("hex"),
) {
  if (
    !key ||
    !origin.startsWith("https://") ||
    !Number.isSafeInteger(size) ||
    size < 33 ||
    size > maxSize
  )
    throw Error("上传配置或文件大小异常");
  const source = reader(stream);
  for (let offset = 0; offset < size; offset += blockSize) {
    const data = await source.take(Math.min(blockSize, size - offset));
    const id = await putBlock(
      origin,
      ca,
      key,
      session,
      size,
      offset,
      data,
      progress,
    );
    if (id) {
      await source.end();
      return id;
    }
    progress(offset + data.length, size, false);
  }
  throw Error("上传未完成");
}

// Blob/File adapter used by command-line senders and tests.
export async function uploadBlocks(
  file,
  origin,
  ca,
  key,
  progress = () => {},
  session = randomBytes(24).toString("hex"),
) {
  if (
    !key ||
    !origin.startsWith("https://") ||
    file.size < 33 ||
    file.size > maxSize
  )
    throw Error("上传配置或文件大小异常");
  for (let offset = 0; offset < file.size; offset += blockSize) {
    const data = Buffer.from(
      await file.slice(offset, offset + blockSize).arrayBuffer(),
    );
    const id = await putBlock(
      origin,
      ca,
      key,
      session,
      file.size,
      offset,
      data,
      progress,
    );
    if (id) return id;
    progress(offset + data.length, file.size, false);
  }
  throw Error("上传未完成");
}
