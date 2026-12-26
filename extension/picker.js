// Shown only after following the import link or clicking the extension.
// Only a selected course name and its position leave this isolated script.
(() => {
  const manual = globalThis.sosOpenPicker;
  delete globalThis.sosOpenPicker;
  if (
    window !== top ||
    location.pathname !== "/" ||
    location.origin !== "https://look.tongji.edu.cn" ||
    (!manual && new URL(location.href).searchParams.get("sos_import") !== "1")
  )
    return;
  const old = document.getElementById("sos-course-picker");
  if (old) return;
  const box = document.createElement("div");
  box.id = "sos-course-picker";
  box.style =
    "position:fixed;right:18px;top:80px;z-index:2147483647;width:min(380px,calc(100vw - 36px))";
  const shadow = box.attachShadow({ mode: "closed" });
  shadow.innerHTML = `<style>
    section{background:white;border:1px solid #d6def5;border-radius:16px;box-shadow:0 12px 42px #14275124;padding:18px;font:14px/1.6 system-ui;color:#253350}
    header,article,footer{display:flex;gap:10px;align-items:center;justify-content:space-between}
    header{font-size:16px;font-weight:650}small{display:block;color:#607191;font-size:12px}
    input{width:100%;box-sizing:border-box;border:1px solid #cfd7eb;border-radius:9px;padding:10px;margin:12px 0;font:inherit}
    main{overflow:auto;max-height:42vh}article{padding:11px 0;border-top:1px solid #edf0f7;overflow-wrap:anywhere}
    button{background:#4354ce;color:white;font:inherit;font-size:13px;cursor:pointer;white-space:nowrap;border:0;border-radius:8px;padding:7px 11px}
    button:disabled{opacity:.6;cursor:wait}header button,footer button{background:#eef1ff;color:#3649bd}
    footer{margin-top:10px}p{font-size:13px;color:#475677;margin:8px 0}
  </style><section>
    <header>SOS Class · 选择课程导入<button aria-label="关闭选课">关闭</button></header>
    <input type="search" placeholder="输入课程名筛选本周回放" aria-label="搜索课程名">
    <main></main><p role="status"></p>
    <footer><small>同步到同名课程知识库，已有课次自动跳过。</small><button>刷新课表</button></footer>
  </section>`;
  document.body.append(box);
  const search = shadow.querySelector("input"),
    list = shadow.querySelector("main"),
    status = shadow.querySelector("p");
  let busy = false,
    last = "";
  const norm = (s) => s.replace(/\s/g, "").toLowerCase();
  function render(force = false) {
    if (busy) return;
    const entries = Array.from(
      document.querySelectorAll(".course_table_list .status_video_complete"),
      (card, index) => {
        const course =
          card.querySelector(".course_name")?.innerText.trim() || "";
        const label = card.innerText
          .replace(course, "")
          .replace(/回放|仅学员/g, "")
          .trim()
          .replace(/\s+/g, " ");
        return { course, index, label };
      },
    ).filter(
      (row) => row.course && norm(row.course).includes(norm(search.value)),
    );
    const signature = JSON.stringify([entries, search.value]);
    if (!force && signature === last) return;
    last = signature;
    list.replaceChildren();
    status.textContent = entries.length
      ? "选一节即可同步整学期。请保留新打开的课程页。"
      : "请登录并显示课表，可切换周次或更换搜索词。";
    for (const { course, index, label } of entries) {
      const row = document.createElement("article"),
        text = document.createElement("div"),
        sub = document.createElement("small"),
        button = document.createElement("button");
      text.textContent = course;
      sub.textContent = label;
      text.append(sub);
      button.textContent = "同步本学期";
      button.setAttribute("aria-label", "同步本学期 · " + course);
      button.onclick = async (event) => {
        if (!event.isTrusted || busy) return;
        busy = true;
        for (const b of list.querySelectorAll("button")) b.disabled = true;
        status.textContent = "正在核对「" + course + "」的课程页…";
        try {
          const result = await chrome.runtime.sendMessage({
            action: "pickCourse",
            course,
            index,
          });
          if (!result?.ok)
            throw Error(result?.error || "请在回放页点扩展同步。");
          status.textContent =
            "已打开「" + course + "」，请在课程页查看同步状态。";
        } catch (e) {
          status.textContent = e.message;
        } finally {
          busy = false;
          for (const b of list.querySelectorAll("button")) b.disabled = false;
        }
      };
      row.append(text, button);
      list.append(row);
    }
  }
  const timer = setInterval(
    () => (box.isConnected ? render() : clearInterval(timer)),
    1500,
  );
  shadow.querySelector("header button").onclick = () => {
    clearInterval(timer);
    box.remove();
  };
  shadow.querySelector("footer button").onclick = () => render(true);
  search.oninput = () => render(true);
  render();
})();
