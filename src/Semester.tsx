import { useStudy } from "./main";
import { api } from "./core";
import { localDate, transferSummary } from "./replay";
import { useEffect, useState } from "react";
type Row = {
  key: string;
  indexed: boolean;
  slides?: number;
  base?: string;
  bytes?: number;
  updated?: number;
  total?: number;
  status: string;
  subtitle: boolean;
  localTransfer: boolean;
  error?: string;
  job?: { progress: number; status: string };
};
export type Schedule = {
  course: string;
  enabled: boolean;
  online: boolean;
  rows: Row[];
  from?: string;
  to?: string;
};
function dates() {
  const today = new Date(),
    month = today.getMonth(),
    year = today.getFullYear();
  const from =
    month >= 8
      ? year + "-09-01"
      : month === 0
        ? year - 1 + "-09-01"
        : year + "-02-01";
  if (today.getHours() < 18) today.setDate(today.getDate() - 1);
  const to = localDate(today);
  return { from: from > to ? to : from, to };
}
export function supportedCourse(id?: string) {
  return !!id && id !== "demo";
}
export async function semesterAction(
  id: string,
  action: string,
  range = dates(),
): Promise<Schedule> {
  return api("semester?space=" + id, { action, ...range });
}
export function summary(p: Schedule) {
  const count = p.rows.filter((r) => r.subtitle && r.indexed).length;
  const fail = p.rows.filter(
    (r) => r.status === "失败" || r.job?.status.startsWith("未完成"),
  ).length;
  const missing = p.rows.filter((r) => r.status === "无回放").length;
  return [
    p.course + " · 已入库 " + count + " / " + (p.rows.length - missing),
    missing ? missing + " 节无回放" : "",
    fail ? fail + " 节待重试" : "",
    !p.enabled
      ? "已暂停"
      : !p.online && !p.rows.some((r) => r.localTransfer)
        ? "等待连接课程页"
        : "",
  ]
    .filter(Boolean)
    .join(" · ");
}
export function Semester({ id }: { id: string }) {
  const a = useStudy();
  const [state, set] = useState<Schedule>();
  const [range, change] = useState(dates);
  const [error, fail] = useState("");
  const [busy, wait] = useState(false);
  useEffect(() => {
    let done = false;
    const refresh = () =>
      semesterAction(id, "status")
        .then((v) => {
          if (!done) set(v);
        })
        .catch(() => {});
    refresh();
    const t = setInterval(refresh, 8000);
    return () => {
      done = true;
      clearInterval(t);
    };
  }, [id]);
  async function run(action: string) {
    wait(true);
    fail("");
    try {
      set(await semesterAction(id, action, range));
    } catch (e: any) {
      fail(e.message);
    } finally {
      wait(false);
    }
  }
  // A resumed lecture can sit in the queue for hours with non-zero bytes.
  const current = state?.rows
    .filter((r) => r.status === "下载中" && r.bytes && r.total)
    .sort((a, b) => (b.updated || 0) - (a.updated || 0))[0];
  const recent = current && Date.now() - (current.updated || 0) < 120000;
  const processing = state?.rows.filter(
    (r) => r.job?.status === "处理中" && !r.indexed,
  );
  const preview =
    current && a.docs.find((d) => d.preview && d.name.includes(current.key));
  return (
    <div className="syncCourse">
      <div className="row wrap">
        <b>{state ? summary(state) : "学期字幕"}</b>
        <button
          className="btn soft"
          disabled={busy}
          onClick={() => run("sync")}
        >
          {state?.enabled ? "补齐缺失" : "同步本学期"}
        </button>
        {state?.enabled && (
          <button className="more" disabled={busy} onClick={() => run("pause")}>
            暂停
          </button>
        )}
      </div>
      {state?.rows.some((r) => r.status === "下载中") && (
        <small>{transferSummary(state.rows)}</small>
      )}
      {processing?.map((r) => (
        <small key={r.key}>
          {r.key.slice(5, 10)} · 正在转写入库 {r.job?.progress}%
        </small>
      ))}
      {current && (
        <div className="syncProgress">
          <div className="row wrap">
            <span>
              {current.key.slice(5, 10).replace("-", "/")} ·{" "}
              {!state?.enabled ? "已暂停" : recent ? "最近传输" : "等待新分片"}{" "}
              {Math.floor((100 * current.bytes!) / current.total!)}%
            </span>
            {preview && (
              <button className="more" onClick={() => a.open(preview, 0)}>
                预览已转写部分
              </button>
            )}
          </div>
          <progress
            value={current.bytes}
            max={current.total}
            aria-label="当前课次传输进度"
          />
        </div>
      )}
      {!state?.online && (
        <small>
          在同济回放页点击扩展，连接到「{a.space?.name}」以同步字幕和课件截图。
        </small>
      )}
      {error && <p role="alert">{error}</p>}
      <details>
        <summary>查看课次与日期</summary>
        <p>
          在 Chrome 打开这门课的任一回放，点 SOS Class
          扩展中的「连接本课程」。默认按课程名匹配，也可在扩展中填写工作区名称或
          ID（{id}）。原片分片用于断点续传，入库校验通过后自动清理。
          保留字幕、分段、课件截图和关联页，点击「学校回放」返回原站。
        </p>
        <div className="row wrap">
          <input
            type="date"
            aria-label="开始日期"
            value={range.from}
            onChange={(e) => change({ ...range, from: e.target.value })}
          />
          至
          <input
            type="date"
            aria-label="截止日期"
            value={range.to}
            onChange={(e) => change({ ...range, to: e.target.value })}
          />
        </div>
        {state?.rows.map((r) => (
          <div className="row wrap" key={r.key}>
            <span>{r.key}</span>
            {r.base && r.subtitle && (
              <a
                className="more"
                download={state.course + r.key + ".zip"}
                href={
                  "/api/replay-export?space=" +
                  encodeURIComponent(id) +
                  "&base=" +
                  encodeURIComponent(r.base)
                }
              >
                {r.slides ? "导出字幕和课件" : "导出字幕"}
              </a>
            )}
            {a.docs
              .filter((d) => d.ext === "lesson" && d.name.includes(r.key))
              .map((d) => (
                <button
                  className="more"
                  key={d.id}
                  onClick={() => a.open(d, 0)}
                >
                  {d.preview ? "预览已转写部分" : "读字幕"}
                </button>
              ))}
            <small>
              {r.job?.status.startsWith("未完成")
                ? r.job.status
                : r.indexed
                  ? "已入库 · " +
                    (r.slides ? r.slides + " 张课件截图" : "未提取到课件截图")
                  : r.subtitle
                    ? "字幕已保存"
                    : r.job
                      ? r.job.status + " " + r.job.progress + "%"
                      : r.status === "已保存"
                        ? "等待入库"
                        : r.status === "失败"
                          ? r.error
                          : r.status === "下载中" && r.total
                            ? (!state.enabled
                                ? "已暂停 · "
                                : r === current && recent
                                  ? "最近传输 · "
                                  : r.localTransfer
                                    ? "排队或待续传 · "
                                    : "等待连接 · ") +
                              Math.floor((100 * (r.bytes || 0)) / r.total) +
                              "%"
                            : r.status}
            </small>
          </div>
        ))}
      </details>
    </div>
  );
}
