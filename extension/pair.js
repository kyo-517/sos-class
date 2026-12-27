// Only expose discovery and a single-use pairing reply on the local app.
// Neither the page nor a message can choose a network destination.
(() => {
  if (
    !["http://127.0.0.1:4317", "http://localhost:4317"].includes(
      location.origin,
    ) ||
    window !== top ||
    globalThis.sosPairing
  )
    return;
  globalThis.sosPairing = true;
  const announce = () => {
    if (!chrome.runtime?.id) return;
    window.dispatchEvent(
      new CustomEvent("sos:extension", {
        detail: {
          id: chrome.runtime.id,
          version: chrome.runtime.getManifest().version,
        },
      }),
    );
  };
  window.addEventListener("sos:detect", announce);
  window.addEventListener("sos:pair", async ({ detail }) => {
    if (!chrome.runtime?.id || detail?.id !== chrome.runtime.id) return;
    const token = detail.token;
    if (typeof token !== "string" || !/^[a-f0-9-]{36}$/.test(token)) return;
    const result = await chrome.runtime
      .sendMessage({ action: "pairExtension", token })
      .catch(() => null);
    window.dispatchEvent(
      new CustomEvent("sos:paired", {
        detail: {
          token,
          error: result?.ok
            ? ""
            : result?.error || "扩展连接中断，请刷新页面后重试",
        },
      }),
    );
  });
  announce();
})();
