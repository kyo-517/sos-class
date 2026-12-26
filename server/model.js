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
  const headers = {
    "Content-Type": "application/json",
    ...(key ? { Authorization: "Bearer " + key } : {}),
  };
  async function request(url, init) {
    try {
      return await fetch(url, {
        ...init,
        headers,
        redirect: "error",
        signal: AbortSignal.timeout(15000),
      });
    } catch (error) {
      if (error?.name === "TimeoutError" || error?.name === "AbortError")
        throw Error("连接模型服务超时，请检查接口地址和网络");
      throw Error("无法连接模型服务，请检查接口地址、网络或本机模型是否已启动");
    }
  }
  const res = await request(base + "/models", { method: "GET" });
  if (res.ok) {
    const data = await res.json().catch(() => null);
    const models = Array.isArray(data?.data)
      ? data.data
      : Array.isArray(data?.models)
        ? data.models
        : [];
    if (models.some((x) => (x.id || x.name) === name))
      return "连接成功，已找到该模型";
    return models.length
      ? "已连接，但列表中未找到该名称。部分服务会用别名隐藏真实模型名，请以实际提问结果为准。"
      : "已连接，但服务没有返回可核对的模型列表。请用一次实际提问确认模型可用。";
  }
  if (![404, 405, 501].includes(res.status))
    throw Error(
      "模型服务拒绝查询 (" +
        res.status +
        ")，请检查接口地址、API Key 和服务权限",
    );

  // Some compatible gateways do not expose /models. Fall back to the smallest
  // possible chat request so the test still exercises the endpoint we use.
  const probe = await request(base + "/chat/completions", {
    method: "POST",
    body: JSON.stringify({
      model: name,
      max_tokens: 8,
      messages: [{ role: "user", content: "只回复 OK" }],
    }),
  });
  const data = await probe.json().catch(() => null);
  if (probe.ok && Array.isArray(data?.choices))
    return "连接成功，模型已返回响应";
  throw Error(
    "服务可以访问，但测试对话失败 (" +
      probe.status +
      ")。请检查模型名称、接口兼容模式和访问权限",
  );
}
