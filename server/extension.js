import { execFile } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";

const validId = (id) => typeof id === "string" && /^[a-p]{32}$/.test(id);

export function extensionId(home) {
  try {
    const { id } = JSON.parse(
      fs.readFileSync(path.join(home, "extension.json"), "utf8"),
    );
    return validId(id) ? id : null;
  } catch {
    return null;
  }
}

export function extensionPairing(home) {
  // The app chooses a specific extension. Only its worker can redeem the
  // single-use challenge, and only while the existing pairing is unchanged.
  let pending;
  return {
    begin({ id, previous }) {
      if (!validId(id)) throw Error("未识别扩展，请重新检测");
      if (previous !== extensionId(home))
        throw Error("配对状态已变化，请重新检测");
      const token = randomUUID();
      pending = { id, previous, token, expires: Date.now() + 30000 };
      return { token };
    },
    accepts(req) {
      return (
        !!pending &&
        req.method === "POST" &&
        req.url === "/api/extension/confirm" &&
        req.headers.origin === "chrome-extension://" + pending.id &&
        Date.now() < pending.expires
      );
    },
    confirm(req, token) {
      if (
        !this.accepts(req) ||
        token !== pending.token ||
        extensionId(home) !== pending.previous
      )
        throw Error("配对请求已失效，请重新配对");
      const { id } = pending;
      pending = undefined;
      const file = path.join(home, "extension.json");
      fs.writeFileSync(file + ".tmp", JSON.stringify({ id }), { mode: 0o600 });
      fs.renameSync(file + ".tmp", file);
      return { ok: true };
    },
  };
}

const folder = path.resolve("extension");
const manifest = path.join(folder, "manifest.json");

export function extensionInfo(home) {
  const bundled = fs.existsSync(manifest)
    ? JSON.parse(fs.readFileSync(manifest, "utf8"))
    : null;
  return {
    paired: extensionId(home),
    folder: bundled ? folder : null,
    version: bundled?.version,
  };
}

export async function revealExtension() {
  if (!fs.existsSync(manifest)) throw Error("未找到扩展目录");
  // Only reveal the bundled directory, never a client-supplied path.
  const [app, ...args] =
    process.platform === "darwin"
      ? ["open", "-R", folder]
      : process.platform === "win32"
        ? ["explorer.exe", path.dirname(folder)]
        : ["xdg-open", path.dirname(folder)];
  try {
    await once(execFile(app, args, { windowsHide: true }), "spawn");
  } catch {
    throw Error("无法打开目录，请复制上方路径");
  }
}
