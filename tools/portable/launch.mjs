import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
process.chdir(fileURLToPath(new URL(".", import.meta.url)));
const url = "http://127.0.0.1:" + (process.env.PORT || 4317);
const version = JSON.parse(readFileSync("package.json", "utf8")).version;
async function running() {
  try {
    const response = await fetch(url + "/api/spaces", {
      redirect: "error",
      signal: AbortSignal.timeout(1500),
    });
    const config = await response.json();
    return Array.isArray(config.spaces) && config;
  } catch {
    return false;
  }
}
let server;
const existing = await running();
if (existing && existing.relay?.clientVersion !== version) {
  console.error(
    "检测到其他版本正在运行。请在原启动窗口按 Ctrl+C 停止服务，再重新启动新版 SOS Class。",
  );
  process.exit(1);
}
if (!existing) {
  server = spawn(process.execPath, ["server/index.js"], { stdio: "inherit" });
  server.on("exit", (code) => {
    process.exitCode = code ?? 0;
  });
  for (
    let i = 0;
    i < 100 && server.exitCode === null && !(await running());
    i++
  )
    await new Promise((r) => setTimeout(r, 150));
  if (!(await running())) {
    server.kill();
    throw Error("启动失败，请检查本机端口 " + url);
  }
}
console.log("在浏览器打开 " + url + " ，使用期间请保持此窗口开启。");
if (!process.env.SOS_NO_OPEN) {
  const [app, ...args] =
    process.platform === "win32"
      ? ["rundll32.exe", "url.dll,FileProtocolHandler", url]
      : [process.platform === "darwin" ? "open" : "xdg-open", url];
  const child = spawn(app, args, { stdio: "ignore", detached: true });
  child.once("error", () => console.log(url));
  child.unref();
}
if (server) await once(server, "exit");
