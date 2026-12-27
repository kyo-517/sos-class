import { useCallback, useEffect, useRef, useState } from "react";
import { Check, CircleCheck, Copy, FolderOpen, Puzzle, X } from "lucide-react";
import { api } from "./core";

type Installation = { id: string; version: string };
type Setup = { folder: string | null; version?: string; paired: string | null };
const manager = "chrome://extensions/";

function confirmPair(id: string, token: string) {
  return new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(
      () => finish("扩展未响应，请刷新页面后重试"),
      8000,
    );
    function finish(error?: string) {
      clearTimeout(timer);
      window.removeEventListener("sos:paired", receive);
      if (error) reject(Error(error));
      else resolve();
    }
    function receive(event: Event) {
      const data = (event as CustomEvent).detail;
      if (data?.token === token) finish(data.error);
    }
    window.addEventListener("sos:paired", receive);
    window.dispatchEvent(
      new CustomEvent("sos:pair", { detail: { id, token } }),
    );
  });
}

function CopyButton({ value, label }: { value: string; label: string }) {
  const [status, set] = useState("");
  useEffect(() => {
    if (!status) return;
    const timer = setTimeout(() => set(""), 2200);
    return () => clearTimeout(timer);
  }, [status]);
  return (
    <button
      className="more"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          set("已复制");
        } catch {
          set("请手动复制");
        }
      }}
    >
      {status === "已复制" ? <Check size={14} /> : <Copy size={14} />}
      {status || label}
    </button>
  );
}

export function useExtensionSetup() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [setup, setSetup] = useState<Setup>();
  const [found, setFound] = useState<Installation[]>([]);
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  const detect = useCallback(() => {
    setFound([]);
    window.dispatchEvent(new Event("sos:detect"));
    api("extension")
      .then(setSetup)
      .catch(() => fail("无法读取扩展信息，请重启新版 SOS Class 后重试。"));
  }, []);
  useEffect(() => {
    function receive(event: Event) {
      const info = (event as CustomEvent).detail;
      if (
        typeof info?.id !== "string" ||
        !/^[a-p]{32}$/.test(info.id) ||
        typeof info.version !== "string"
      )
        return;
      setFound((list) => [...list.filter((item) => item.id !== info.id), info]);
    }
    window.addEventListener("sos:extension", receive);
    window.addEventListener("focus", detect);
    detect();
    return () => {
      window.removeEventListener("sos:extension", receive);
      window.removeEventListener("focus", detect);
    };
  }, [detect]);
  const active = found.find((item) => item.id === setup?.paired);
  const candidate = found.length === 1 ? found[0] : null;
  const paired = !!active;
  const ready = setup && candidate && !paired;
  function open() {
    fail("");
    detect();
    dialog.current?.showModal();
  }
  async function pair() {
    if (!setup || !candidate || busy) return;
    fail("");
    wait(true);
    try {
      const id = candidate.id;
      const { token } = await api("extension/begin", {
        id,
        previous: setup.paired,
      });
      await confirmPair(id, token);
      const updated = await api("extension");
      if (updated.paired !== id) throw Error("配对未完成，请重新检测");
      setSetup(updated);
    } catch (e: any) {
      fail(e.message);
      dialog.current?.showModal();
    } finally {
      wait(false);
    }
  }
  const direct = ready && !setup.paired;
  const button = (
    <button
      className={"btn " + (paired ? "extensionReady" : "soft")}
      disabled={busy}
      onClick={direct ? pair : open}
    >
      {paired ? <CircleCheck size={16} /> : <Puzzle size={16} />}
      {busy
        ? "正在配对…"
        : paired
          ? "扩展已配对"
          : direct
            ? "一键配对"
            : setup?.paired
              ? "扩展设置"
              : "安装扩展"}
    </button>
  );
  return {
    button,
    paired,
    guide: (
      <dialog
        ref={dialog}
        className="dialog extensionSetup"
        aria-labelledby="extension-title"
      >
        <div className="row between">
          <h2 id="extension-title">
            <Puzzle size={20} /> SOS Class · 同济回放
          </h2>
          <button
            aria-label="关闭扩展设置"
            onClick={() => dialog.current?.close()}
          >
            <X size={19} />
          </button>
        </div>
        {!active && !candidate && (
          <ol>
            <li>
              <b>在 Chrome 打开扩展程序管理页</b>
              <p>
                将下面的地址粘贴到新标签页的地址栏，打开右上角的「开发者模式」。
              </p>
              <div className="extensionPath">
                <code>{manager}</code>
                <CopyButton value={manager} label="复制地址" />
              </div>
            </li>
            <li>
              <b>点击「加载已解压的扩展程序」</b>
              <p>
                选择 SOS Class 里的 <strong>extension</strong>{" "}
                文件夹。安装后请保留该目录。
              </p>
              {setup?.folder ? (
                <>
                  <div className="extensionPath">
                    <code>{setup.folder}</code>
                    <CopyButton value={setup.folder} label="复制路径" />
                  </div>
                  <button
                    className="btn"
                    onClick={() =>
                      api("extension/reveal", {}).catch((e) => fail(e.message))
                    }
                  >
                    <FolderOpen size={16} />
                    打开所在目录
                  </button>
                </>
              ) : (
                setup && (
                  <a
                    href="https://github.com/kyo-517/sos-class/releases/latest"
                    target="_blank"
                    rel="noreferrer"
                  >
                    未找到内置扩展，下载独立扩展包并解压
                  </a>
                )
              )}
            </li>
            <li>
              <b>回到本页，点击「一键配对」</b>
              <p>
                已安装旧版？用新版覆盖原扩展文件夹，在 Chrome 点「重新加载」。
              </p>
            </li>
          </ol>
        )}
        <div className="extensionState" role="status">
          {active ? (
            <>
              <b>
                <CircleCheck size={18} /> 已配对 · v{active.version}
              </b>
              <p>
                现在可以「选择课程导入」。也可以打开单节回放，点 Chrome
                右上角的拼图图标，选择「SOS Class ·
                同济回放」后点「连接本课程」。
              </p>
            </>
          ) : candidate ? (
            <>
              <b>已检测到同济回放扩展 · v{candidate.version}</b>
              <p>
                {setup?.paired
                  ? "本机已配对另一份扩展。更换后，原扩展将无法继续同步。"
                  : "配对后，允许此扩展向本机 SOS Class 同步你选择的课程回放。"}
              </p>
            </>
          ) : found.length > 1 ? (
            "检测到多份扩展，请在 Chrome 中只启用一份，再重新检测。"
          ) : setup?.paired ? (
            "本机已有配对记录，当前页面未检测到新版扩展。请确认已启用，或刷新本页。"
          ) : (
            "等待检测扩展。请在安装扩展的 Chrome 中打开本页，若未识别请刷新。"
          )}
        </div>
        {error && <p role="alert">{error}</p>}
        <div className="row between wrap extensionFooter">
          <small>{setup?.version && "内置扩展 v" + setup.version}</small>
          {paired ? (
            <button
              className="btn primary"
              onClick={() => dialog.current?.close()}
            >
              完成
            </button>
          ) : ready ? (
            <button className="btn primary" disabled={busy} onClick={pair}>
              {busy ? "正在配对…" : setup.paired ? "更换并配对" : "一键配对"}
            </button>
          ) : (
            <button
              className="btn soft"
              onClick={() => {
                fail("");
                detect();
              }}
            >
              重新检测
            </button>
          )}
        </div>
      </dialog>
    ),
  };
}
