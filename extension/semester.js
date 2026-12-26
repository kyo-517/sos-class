// Only runs on the course tab explicitly attached by the learner.
(async () => {
  if (
    window !== top ||
    location.origin !== "https://look.tongji.edu.cn" ||
    location.pathname !== "/livingroom"
  )
    return;
  const title = document.title.replace(/\s/g, "");
  const course = document.title
    .trim()
    .match(
      /^(.+?)\s*20\d\d-\d\d-\d\d\s*第\s*\d{1,2}(?:\s*-\s*\d{1,2})?\s*节$/,
    )?.[1]
    .trim();
  const root = document.getElementById("sos-semester");
  if (root) {
    root.dispatchEvent(new Event("sos-close"));
    root.remove();
  }
  const box = document.createElement("div");
  box.id = "sos-semester";
  box.style =
    "position:fixed;bottom:20px;right:16px;z-index:2147483647;max-width:340px";
  document.body.append(box);
  const shadow = box.attachShadow({ mode: "closed" });
  shadow.innerHTML =
    '<section style="background:white;color:#24324b;padding:14px 18px;border:1px solid #caddff;border-radius:14px;box-shadow:0 6px 22px #19244f33;font:14px/1.7 system-ui"><b>SOS Class · 学期同步</b><p style="margin:6px 0"></p><input aria-label="目标工作区" placeholder="工作区名称或 ID（默认同名）" style="width:95%;margin-bottom:8px;padding:5px"><button style="border:0;padding:8px 12px;border-radius:9px;color:white;background:#375dc9;cursor:pointer">连接本课程</button></section>';
  const button = shadow.querySelector("button"),
    say = (s) => (shadow.querySelector("p").textContent = s);
  const workspace = shadow.querySelector("input");
  if (!course) {
    say("未识别课程名、日期或节次，请等播放器加载后再点扩展。");
    button.disabled = true;
    return;
  }
  say(course + " · 默认连接同名工作区，请保留此页。");
  const wait = (t) => new Promise((r) => setTimeout(r, t));
  const send = async (o) => {
    const res = await chrome.runtime.sendMessage({
      ...o,
      course,
      workspace: workspace.value.trim(),
    });
    if (res?.error || !res) throw Error(res?.error || "扩展连接中断");
    return res;
  };
  const cards = () =>
    Array.from(document.querySelectorAll(".catalogue-item"))
      .map((el) => ({
        el,
        key: el.innerText
          .replace(/\s/g, "")
          .match(/20\d\d-\d\d-\d\d第\d{1,2}(?:-\d{1,2})?节/)?.[0],
        missing: el.innerText.includes("无回放"),
      }))
      .filter((x) => x.key);
  const signature = () =>
    cards()
      .map((x) => x.key)
      .join();
  async function turn(cls) {
    const btn = document.querySelector(".item-wrapper ." + cls);
    if (!btn || btn.matches(":disabled")) return false;
    const before = signature();
    btn.click();
    for (let n = 0; n < 6; n++) {
      await wait(180);
      if (signature() && signature() !== before) return true;
    }
    return false;
  }
  async function walk(target) {
    const entries = new Map();
    function check() {
      const list = cards();
      for (const { key, missing } of list) entries.set(key, { key, missing });
      return list.find((x) => x.key === target);
    }
    let found = check();
    for (const direction of ["right_btn", "left_btn", "right_btn"]) {
      const seen = new Set();
      for (let i = 0; i < 100 && !found; i++) {
        if (seen.has(signature())) break;
        seen.add(signature());
        if (!(await turn(direction))) break;
        found = check();
      }
      if (found) break;
    }
    return { found, entries: [...entries.values()] };
  }
  let running = false;
  box.addEventListener("sos-close", () => (running = false));
  button.onclick = async () => {
    if (running) {
      workspace.disabled = false;
      running = false;
      button.textContent = "连接本课程";
      say("停止领取新任务");
      return;
    }
    workspace.disabled = true;
    running = true;
    button.textContent = "停止领取";
    try {
      while (running) {
        let task = await send({ action: "heartbeat" });
        if (!task.enabled) {
          say(course + " · 已连接，等待本机同步任务");
          await wait(10000);
          continue;
        }
        if (task.scan) {
          say("核对课程目录…");
          const { entries } = await walk();
          if (!entries.length) throw Error("未找到课程目录，请刷新课程页");
          task = await send({ action: "catalog", entries });
        }
        const key = task.next;
        if (!key) {
          say(course + " · 本轮已结束，详情见本机同步记录");
          await wait(10000);
          continue;
        }
        say(course + " · " + key + " 正在同步");
        try {
          if (title.endsWith(key)) {
            await send({ action: "current", key });
          } else if (task.nextRoom) {
            // The local task already recorded this permanent course replay
            // address. It avoids depending on catalogue popup behaviour.
            await send({ action: "savedRoom", key, target: task.nextRoom });
          } else {
            const { found } = await walk(key);
            if (!found || found.missing) throw Error("当前目录找不到这一节");
            await send({ action: "lesson", key });
          }
        } catch (e) {
          await send({ action: "fail", key, message: e.message });
          say(key + " · " + e.message);
          await wait(3000);
        }
      }
    } catch (e) {
      say("已暂停 · " + e.message);
      workspace.disabled = false;
      running = false;
      button.textContent = "重新连接";
    }
  };
})();
