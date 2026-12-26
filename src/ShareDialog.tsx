import { useEffect, useState } from "react";
import { api } from "./core";
import { useStudy } from "./main";
import {
  candidates,
  groups,
  limit,
  readCode,
  seal,
  selectPack,
  studyData,
  unseal,
  type Pack,
} from "./share";
import "./share.css";

type Asset = { id: string; name: string; kind: string; size: number };
const mb = (size: number) => (size / 1048576).toFixed(2) + " MB";
const onlineMax = 2 * 1024 ** 3;
function startDownload(url: string) {
  const a = document.createElement("a");
  a.href = url;
  a.download = "SOS-Class.sosclass";
  a.click();
}
async function archiveRequest(
  route: string,
  code: string,
  body: Blob,
  check = "",
) {
  const res = await fetch("/api/share/" + route, {
    method: "POST",
    headers: {
      "X-Study": "1",
      "X-Package-Key": code,
      "X-Package-Check": check,
    },
    body,
  });
  const data = await res.json();
  if (!res.ok) throw Error(data.error || "请使用新版 SOS Class");
  return data;
}
function relayOrigin(value: string) {
  let url;
  try {
    url = new URL(value.trim());
  } catch {
    throw Error("请填写双方约定的中转站地址");
  }
  if (
    url.origin !== value.trim().replace(/\/$/, "") ||
    !(
      url.protocol === "https:" ||
      (url.protocol === "http:" &&
        ["localhost", "127.0.0.1"].includes(url.hostname))
    )
  )
    throw Error("请填写可信的 HTTPS 站点根地址");
  return url.origin;
}
async function transfer(
  origin: string,
  id: string,
  file?: Blob,
  token?: string,
  connected = false,
) {
  const base = connected ? "" : relayOrigin(origin);
  let res: Response;
  try {
    res = await fetch(
      (connected ? "/api/relay" : base + "/v1/packs") +
        (id ? "/" + id + "/take" : ""),
      {
        method: "POST",
        credentials: "omit",
        redirect: "error",
        referrerPolicy: "no-referrer",
        headers: {
          ...(connected ? { "X-Study": "1" } : { "X-SOS-Class": "1" }),
          ...(!connected && token ? { Authorization: "Bearer " + token } : {}),
        },
        body: file,
        signal: AbortSignal.timeout(1800000),
      },
    );
  } catch (error) {
    const timeout =
      error instanceof DOMException && error.name === "TimeoutError";
    throw Error(
      timeout
        ? "中转站传输超时，请核对网络后重试"
        : connected
          ? "本机中转服务未响应，请关闭后重新启动 SOS Class"
          : "无法连接中转站。请核对完整地址（含端口）、HTTPS 证书和网络；使用自签证书时请改用已配置中转站的客户端",
    );
  }
  if (!res.ok)
    throw Error(
      res.status === 413
        ? "超出中转站限制，请分批或使用离线分享"
        : res.status === 404
          ? "未找到可领取的资料包，请核对完整分享码和中转站，或联系分享者确认状态"
          : res.status === 403
            ? "请检查上传口令与站点授权"
            : "中转站暂不可用",
    );
  if (!connected) localStorage.setItem("shareRelay", base);
  return res;
}
function download(file: Blob) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(file);
  a.download = "SOS-Class.sosclass";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
function Entry({ card: c }: { card: Pack["cards"][number] }) {
  return (
    <span>
      <b>{c.title}</b>
      <small>
        {c.kind} · {c.q}
      </small>
      {c.a}
    </span>
  );
}
export function Share() {
  const a = useStudy();
  const [custom, setCustom] = useState(false);
  const [receive, toggle] = useState(a.id === "demo"),
    [online, mode] = useState(false);
  const connected =
    !!a.config.relay && !custom && (receive || a.config.relay.send);
  const [origin, address] = useState(localStorage.getItem("shareRelay") || ""),
    [token, password] = useState("");
  const [name, rename] = useState((a.space?.name || "").slice(0, 50));
  const [data, show] = useState<ReturnType<typeof candidates>>(),
    [chosen, pick] = useState(new Set<string>());
  const [code, setCode] = useState(""),
    [file, attach] = useState<Blob>(),
    [preview, open] = useState<Pack>(),
    [result, done] = useState<{ code: string; file?: Blob }>();
  const [assets, setAssets] = useState<Asset[]>([]),
    [selected, select] = useState(new Set<string>()),
    [rights, confirm] = useState(false),
    [manifest, inspect] = useState<{ files: Asset[]; check: string }>();
  const size = assets
    .filter((r) => selected.has(r.id))
    .reduce((n, r) => n + r.size, 0);
  const [message, notice] = useState(""),
    [busy, wait] = useState(false),
    [copied, copy] = useState(false);
  useEffect(() => {
    if (receive || data || a.loading) return;
    let gone = false;
    async function load() {
      if (a.config.sharing) {
        const rows = await api("share/files?space=" + a.id);
        if (!gone) setAssets(rows);
      }
      const graph = a.space?.studio
        ? (await api("studio?space=" + a.id))?.graph
        : {};
      if (gone) return;
      const list = candidates(a.docs, a.state, graph, a.id === "demo");
      show(list);
      pick(
        new Set(
          list.rows
            .filter((r) => r.card.kind === "概念" || r.card.kind === "自测卡")
            .map((r) => r.id),
        ),
      );
    }
    load().catch((e) => notice(e.message));
    return () => {
      gone = true;
    };
  }, [a.id, a.loading, receive, data]);
  async function run(fn: () => Promise<void>) {
    wait(true);
    notice("");
    try {
      await fn();
    } catch (e) {
      notice(e instanceof Error ? e.message : "操作失败");
    } finally {
      wait(false);
    }
  }
  const pack = data && selectPack(data, name, chosen);
  function check(ids: string[], on: boolean) {
    const next = new Set(chosen);
    ids.forEach((id) => (on ? next.add(id) : next.delete(id)));
    pick(next);
  }
  async function send() {
    if (online && !connected && !token.trim()) throw Error("请填写上传口令");
    if (online && !connected) relayOrigin(origin);
    async function create() {
      if (!selected.size) return seal(pack!);
      if (!rights) throw Error("请确认有权分享勾选的文件");
      const r = await api("share/export?space=" + a.id, {
        ids: [...selected],
        pack,
      });
      const url = "/api/share/download?ticket=" + r.ticket;
      if (!online) {
        startDownload(url);
        done({ code: r.code });
        return;
      }
      if (r.size > onlineMax)
        throw Error("单码中转每包上限 2 GB，请分批或使用离线包");
      const res = await fetch(url);
      if (!res.ok) throw Error("文件已更新，请重试");
      const file = await res.blob();
      if (file.size !== r.size) throw Error("文件读取中断");
      return { code: r.code, file };
    }
    const sealed = await create();
    if (!sealed) return;
    if (online) {
      if (!connected && !token.trim()) throw Error("请填写上传口令");
      const res = await transfer(
        origin,
        "",
        sealed.file,
        token.trim(),
        connected,
      );
      const id = await res.text();
      if (!/^[\w-]{16}$/.test(id)) throw Error("中转站响应异常");
      sealed.code += "." + id;
      password("");
    } else download(sealed.file);
    done(sealed);
  }
  async function unpack() {
    const full = code.trim().startsWith("SOS2.");
    const { id } = readCode(code.trim().replace(/^SOS2\./, "SOS1."));
    const localCode = code.trim().split(".").slice(0, 2).join(".");
    async function previewFile(blob: Blob) {
      inspect(undefined);
      if (full) {
        if (blob.size < 8) throw Error("文件不完整");
        const length = new DataView(
          await blob.slice(0, 8).arrayBuffer(),
        ).getUint32(4);
        if (length > limit) throw Error("资料包头部异常");
        const r = await archiveRequest(
          "preview",
          localCode,
          blob.slice(0, length + 8),
        );
        if (r.size !== blob.size) throw Error("资料包不完整");
        inspect(r);
        open(r.pack);
      } else open(await unseal(blob, localCode));
    }
    if (id) {
      const r = await transfer(origin, id, undefined, undefined, connected);
      if (
        !r.headers.get("content-length") ||
        Number(r.headers.get("content-length")) > (full ? onlineMax : limit)
      ) {
        await r.body?.cancel();
        throw Error("文件大小异常");
      }
      let blob: Blob;
      try {
        blob = await r.blob();
      } catch {
        throw Error(
          connected
            ? "本机中转服务中断，请保持本窗口打开并重试领取"
            : "中转下载中断，请核对网络后重试领取",
        );
      }
      attach(blob);
      setCode(code.trim().split(".").slice(0, 2).join("."));
      await previewFile(blob);
    } else {
      if (!file) throw Error("请先选择同学发来的资料包");
      await previewFile(file);
    }
  }
  async function install() {
    const p = preview!;
    const hash = Array.from(
      new Uint8Array(
        await crypto.subtle.digest(
          "SHA-256",
          new TextEncoder().encode(JSON.stringify(p)),
        ),
      ),
    ).join("-");
    const key = "import-" + hash + (manifest?.check || ""),
      prior = localStorage.getItem(key);
    if (prior && a.config.spaces.some((x) => x.id === prior)) {
      a.switchSpace(prior);
      return;
    }
    if (manifest && file) {
      const { id } = await archiveRequest(
        "import",
        code.trim(),
        file,
        manifest.check,
      );
      localStorage.setItem(key, id);
      a.switchSpace(id);
      return;
    }
    const cfg = await api("spaces", { name: p.name + " · 同学分享", root: "" });
    const id = cfg.spaces.at(-1).id;
    const { id: doc } = await api(
      "upload?space=" + id + "&name=" + encodeURIComponent("复习知识库.md"),
      new Blob([studyData(p, "").text]),
    );
    await api("state?space=" + id, studyData(p, doc).state);
    localStorage.setItem(key, id);
    a.switchSpace(id);
  }
  const remote = receive ? code.trim().split(".").length === 3 : online;
  const site = connected ? (
    <>
      <small>
        已配置中转站 · {a.config.relay?.origin}
        {receive && " · 可直接领取"}
      </small>
      <button type="button" className="more" onClick={() => setCustom(true)}>
        使用其他中转站
      </button>
    </>
  ) : (
    <>
      <label>
        双方使用的中转站
        <input
          value={origin}
          placeholder="https://…"
          onChange={(e) => address(e.target.value)}
        />
      </label>
      <small>
        仅使用可信站点。有效期和领取人数由中转站设置。
        {receive && a.config.relay && (
          <button
            type="button"
            className="more"
            onClick={() => {
              setCustom(false);
              notice("");
            }}
          >
            恢复已配置的中转站
          </button>
        )}
      </small>
    </>
  );
  return (
    <fieldset className="sharing" disabled={busy}>
      <div className="shareTabs">
        {["分享课程", "导入分享"].map((t, i) => (
          <button
            key={t}
            aria-pressed={receive === !!i}
            onClick={() => {
              toggle(!!i);
              notice("");
            }}
          >
            {t}
          </button>
        ))}
      </div>
      {receive ? (
        preview ? (
          <>
            <h3>{preview.name}</h3>
            <small>
              {preview.cards.length} 条内容 · {preview.links.length} 组关联 ·
              独立保存，不覆盖你的课程。请核对来源。
            </small>
            <div className="packList">
              {manifest?.files.map((f, i) => (
                <div key={"f" + i}>
                  {f.kind} · {f.name} · {mb(f.size)}
                </div>
              ))}
              {preview.cards.map((c, i) => (
                <div key={i}>
                  <Entry card={c} />
                </div>
              ))}
            </div>
            <button className="btn" onClick={() => run(install)}>
              导入并打开课程
            </button>
            <button
              onClick={() => {
                open(undefined);
                notice("");
              }}
            >
              返回
            </button>
          </>
        ) : (
          <>
            <label>
              同学发来的分享码
              <input
                autoComplete="off"
                spellCheck={false}
                placeholder="SOS1.… 或 SOS2.…"
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            </label>
            {remote ? (
              site
            ) : (
              <label>
                加密资料包
                <input
                  type="file"
                  accept=".sosclass"
                  onChange={(e) => attach(e.target.files?.[0])}
                />
              </label>
            )}
            <small>只在本机解密。导入前可预览文字和文件清单。</small>
            <button
              className="btn"
              disabled={!code.trim() || (!remote && !file)}
              onClick={() => run(unpack)}
            >
              {remote ? "领取并预览" : "解锁并预览"}
            </button>
          </>
        )
      ) : result ? (
        <>
          <h3>{online ? "多人分享码已生成" : "加密资料包已生成"}</h3>
          <small>
            {online
              ? "有效期和领取人数由中转站设置。请只发给有权领取的同学。"
              : "请确认 .sosclass 下载完成，并将文件和解锁码分开发送。关闭窗口前请保存解锁码。"}
          </small>
          <input
            aria-label="分享码"
            readOnly
            value={result.code}
            onFocus={(e) => e.target.select()}
          />
          <button
            className="btn"
            onClick={() =>
              run(async () => {
                await navigator.clipboard.writeText(result.code);
                copy(true);
              })
            }
          >
            {copied ? "已复制" : "复制分享码"}
          </button>
          {!online && result.file && (
            <button onClick={() => download(result.file!)}>
              再次下载资料包
            </button>
          )}
          <button
            onClick={() => {
              done(undefined);
              copy(false);
              notice("");
            }}
          >
            重新选择
          </button>
        </>
      ) : data && pack ? (
        <>
          <label>
            分享名称
            <input
              maxLength={50}
              value={name}
              onChange={(e) => rename(e.target.value)}
            />
          </label>
          <small>只导出勾选的内容。个人笔记、聊天和进度留在本机。</small>
          <div className="shareOptions">
            {groups.map((g) => {
              const ids = data.rows
                .filter((r) => r.card.kind === g)
                .map((r) => r.id);
              if (!ids.length) return null;
              const n = ids.filter((id) => chosen.has(id)).length;
              return (
                <label key={g}>
                  <input
                    type="checkbox"
                    ref={(e) => {
                      if (e) e.indeterminate = n > 0 && n < ids.length;
                    }}
                    checked={n === ids.length}
                    onChange={(e) => check(ids, e.target.checked)}
                  />
                  {g} {n}/{ids.length}
                </label>
              );
            })}
          </div>
          {!a.config.sharing && (
            <small>当前后台仍在运行旧版本。升级后台后可附加原件和回放。</small>
          )}
          {assets.length > 0 && (
            <details>
              <summary>
                附加原件与课堂资料 · {selected.size} 个，{mb(size)}
              </summary>
              <small>
                只列出本机现有文件。精简保存的回放可能仅有字幕和截图。原件可能含姓名、批注和文件元数据。
              </small>
              {["原课件", "回放", "完整字幕", "课堂截图"].map((kind) => {
                const list = assets.filter((r) => r.kind === kind);
                const n = list.filter((r) => selected.has(r.id)).length;
                const choose = (rows: Asset[], on: boolean) => {
                  const next = new Set(selected);
                  rows.forEach((r) =>
                    on ? next.add(r.id) : next.delete(r.id),
                  );
                  select(next);
                  confirm(false);
                };
                return list.length ? (
                  <details key={kind}>
                    <summary>
                      {kind} · {n}/{list.length} ·{" "}
                      {mb(list.reduce((n, r) => n + r.size, 0))}
                    </summary>
                    <label>
                      <input
                        type="checkbox"
                        checked={n === list.length}
                        onChange={(e) => choose(list, e.target.checked)}
                      />
                      全选{kind}
                    </label>
                    <div className="packList">
                      {list.map((r) => (
                        <label key={r.id}>
                          <input
                            type="checkbox"
                            checked={selected.has(r.id)}
                            onChange={(e) => choose([r], e.target.checked)}
                          />
                          {r.name} · {mb(r.size)}
                        </label>
                      ))}
                    </div>
                  </details>
                ) : null;
              })}
            </details>
          )}
          {!!selected.size && (
            <label>
              <input
                type="checkbox"
                checked={rights}
                onChange={(e) => confirm(e.target.checked)}
              />
              我已核对文件，并有权将这些原件分享给接收人
            </label>
          )}
          {data.skipped > 0 && (
            <small>
              已跳过 {data.skipped} 条含潜在隐私、超长或不完整的内容。
            </small>
          )}
          {data.rows.length ? (
            <details>
              <summary>
                逐条核对 · 已选 {chosen.size} 条，{pack.links.length} 组关联
              </summary>
              <div className="packList">
                {data.rows.map((r) => (
                  <label key={r.id}>
                    <input
                      type="checkbox"
                      checked={chosen.has(r.id)}
                      onChange={(e) => check([r.id], e.target.checked)}
                    />
                    <Entry card={r.card} />
                  </label>
                ))}
              </div>
            </details>
          ) : (
            <p>
              这门课暂无可分享卡片。请先编辑卡片的题目与答案，或添加复习清单。
            </p>
          )}
          <label>
            <input
              type="checkbox"
              checked={online}
              onChange={(e) => mode(e.target.checked)}
            />
            使用自建中转站，只发一个码
          </label>
          {online && (
            <>
              {site}
              {!connected && (
                <label>
                  上传口令
                  <input
                    autoComplete="off"
                    type="password"
                    value={token}
                    onChange={(e) => password(e.target.value)}
                  />
                </label>
              )}
            </>
          )}
          <small>
            请核对文字，只分享有权转发的内容。持码人可以转发，系统不会核验是否同班。
          </small>
          <button
            className="btn"
            disabled={
              (!chosen.size && !selected.size) ||
              !name.trim() ||
              (!!selected.size && !rights)
            }
            onClick={() => run(send)}
          >
            {online ? "上传加密包并生成分享码" : "下载加密包并生成解锁码"}
          </button>
        </>
      ) : (
        <small>正在整理…</small>
      )}
      {message && (
        <div role="alert" className="alert">
          {message}
        </div>
      )}
      {busy && <small role="status">处理中…</small>}
    </fieldset>
  );
}
