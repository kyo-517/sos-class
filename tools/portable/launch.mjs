import { spawn } from "node:child_process";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
process.chdir(fileURLToPath(new URL(".", import.meta.url)));
const url = "http://127.0.0.1:" + (process.env.PORT || 4317);
async function running() {
  try {
    const response = await fetch(url + "/api/spaces", {
      redirect: "error",
      signal: AbortSignal.timeout(1500),
    });
    return Array.isArray((await response.json()).spaces);
  } catch {
    return false;
  }
}
let server;
if (!(await running())) {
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
