export function settings(input, saved = {}) {
  if (input.off) return {};
  let base;
  try {
    base = new URL(input.base.trim());
  } catch {
    throw Error("请输入完整的兼容接口地址");
  }
  if (
    base.username ||
    base.password ||
    base.search ||
    base.hash ||
    (base.protocol !== "https:" &&
      !(
        base.protocol === "http:" &&
        ["localhost", "127.0.0.1", "[::1]"].includes(base.hostname)
      ))
  )
    throw Error("仅支持 HTTPS 或本机 HTTP 地址，不要在地址中放入密钥");
  const url = base.href.replace(/\/(chat\/completions\/?)?$/, "");
  const name = input.name.trim();
  if (!name || name.length > 160) throw Error("请填写模型名称");
  const key = input.key?.trim() || (url === saved.base ? saved.key : "");
  if (!key && base.protocol === "https:") throw Error("请为该地址输入 API Key");
  return { base: url, name, key };
}
export async function verifyModel({ base, key, name }) {
  const res = await fetch(base + "/models", {
    headers: key ? { Authorization: "Bearer " + key } : {},
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok)
    throw Error("无法查询模型列表（" + res.status + "），请检查接口和密钥");
  return (await res.json()).data?.some((x) => x.id === name)
    ? "连接成功，已找到该模型"
    : "已连接，列表中未找到该名称，请核对";
}
