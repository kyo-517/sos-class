import { useState, useEffect } from "react";
import { ChevronDown } from "lucide-react";
import { normalize } from "./retrieve";
import { useStudy } from "./main";
import { api, type Doc } from "./core";
import {
  outlinePrompt,
  readTargets,
  type Target,
  headings,
  role,
  roles,
  roleLabel,
  omitted,
  isScope,
  atPage,
  type Role,
} from "./exam";
import { countLabel, docFace } from "./docMeta";

export function Title({ d, i }: { d: Doc; i: number }) {
  const a = useStudy(),
    rows = headings(d, a.state),
    cur = atPage(rows, i);
  const title =
    cur &&
    (a.state.exam?.outlines?.[d.id] ||
      d.pages.some((p) => p.bookmarks) ||
      d.ext === "lesson" ||
      d.ext === "md" ||
      a.state.marks[d.id + ":" + i]?.title)
      ? cur.title
      : d.name;
  return (
    <button
      className="chooseTitle"
      aria-haspopup="dialog"
      title={d.name + " · 选择章节"}
      onClick={() => {
        a.select(d.id + ":" + i);
        a.setModal("chapters");
      }}
    >
      <span>{title}</span>
      <ChevronDown size={20} />
    </button>
  );
}
export function Chapters() {
  const a = useStudy(),
    [doc, setDoc] = useState(a.active?.d.id),
    [q, setQ] = useState("");
  const d = a.docs.find((x) => x.id === doc) || a.active?.d;
  useEffect(() => {
    const el = document.querySelector<HTMLElement>(".chapterRows .active");
    if (el && !q) el.scrollIntoView({ block: "center" });
  }, [d?.id, q]);
  if (!d) return null;
  const rows = headings(d, a.state),
    active = atPage(
      rows,
      a.active?.d === d ? a.active.i : (a.state.progress[d.id]?.p ?? 0),
    );
  const hits = rows.filter((h) =>
    normalize(h.title).includes(normalize(q.trim())),
  );
  const page = Number(q) - 1;
  const face = docFace(d);
  return (
    <>
      <div className="chapterCurrent">
        <span className="typeBadge" data-kind={face.key}>
          {face.label}
        </span>
        <small>{countLabel(d)} · 可搜索章节名称或输入页码</small>
      </div>
      <label className="whichPicker">
        <span>切换资料</span>
        <select
          className="which"
          value={d.id}
          aria-label="选择资料"
          onChange={(e) => {
            setDoc(e.target.value);
            setQ("");
          }}
        >
          {a.recent.map((x) => (
            <option key={x.id} value={x.id}>
              {"[" + docFace(x).label + "] " + x.name}
            </option>
          ))}
        </select>
      </label>
      <input
        autoFocus
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="搜索章节名称，或输入页码"
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing) {
            if (d.pages[page]) a.open(d, page);
            else if (hits[0]) a.open(d, hits[0].i);
          }
        }}
      />
      <div className="chapterRows">
        {d.pages[page] && (
          <button onClick={() => a.open(d, page)}>跳至第 {page + 1} 页</button>
        )}
        {hits.map((h, j) => (
          <button
            key={j}
            style={{ paddingLeft: 10 + Math.min(3, h.depth) * 17 }}
            className={(h === active ? "active " : "") + "level" + h.depth}
            onClick={() => a.open(d, h.i)}
          >
            <span>{h.title}</span>
            {omitted(a.state, d, h.i) ||
            (h.depth === 1 && omitted(a.state, d, h.i + 1)) ? (
              <em>正考不考</em>
            ) : null}
            <small>{d.pages[h.i]?.stamp || h.i + 1}</small>
          </button>
        ))}
        {!hits.length && !d.pages[page] && <p>没有匹配的章节</p>}
      </div>
    </>
  );
}
export function ExamForm() {
  const a = useStudy();
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        a.update((s) => ({
          ...s,
          exam: {
            ...s.exam,
            date: String(data.get("date")),
            notes: String(data.get("notes")).trim(),
          },
        }));
        a.setModal("");
      }}
    >
      <label>
        考试日期
        <input name="date" type="date" defaultValue={a.state.exam?.date} />
      </label>
      <label>
        复习要求
        <textarea
          rows={5}
          name="notes"
          maxLength={2000}
          placeholder="例如只考第 1–3 章，优先练计算题，每天可用两小时…"
          defaultValue={a.state.exam?.notes}
        />
      </label>
      <p>
        保存在当前工作区，提问时会一并参考。可在课程资料中调整每个文件的用途。
      </p>
      <button className="btn primary">保存要求</button>
    </form>
  );
}
export function Purpose({ d }: { d: Doc }) {
  const a = useStudy(),
    blank =
      d.ext === "pdf"
        ? d.pages.filter((p) => !p.ocrDone && !p.text.trim()).length
        : 0;
  return (
    <div className="row wrap purpose">
      <label className="purposeField">
        <span>用途</span>
        <select
          aria-label={d.name + " 资料用途"}
          value={role(d, a.state)}
          onChange={(e) => {
            const value = e.target.value as Role;
            a.update((s) => ({
              ...s,
              exam: { ...s.exam, roles: { ...s.exam?.roles, [d.id]: value } },
            }));
          }}
        >
          {roles.map((r) => (
            <option key={r} value={r}>
              {roleLabel(r)}
            </option>
          ))}
        </select>
      </label>
      {!!blank && a.config.book && (
        <button
          className="more"
          disabled={d.scanning}
          onClick={async () => {
            try {
              await api("recognize?space=" + a.id, { id: d.id });
              a.reload();
            } catch (e: any) {
              a.fail(e.message);
            }
          }}
        >
          {d.scanning ? "识别中 · 剩 " : "识别扫描页 · "}
          {blank} 页
        </button>
      )}
      {d.scanError && <small>{d.scanError}</small>}
    </div>
  );
}

export function GeneratePlan() {
  const a = useStudy(),
    [busy, wait] = useState(false),
    [error, report] = useState(""),
    [preview, set] = useState<Target[]>([]);
  const { refs, prompt } = outlinePrompt(a.all, a.state);
  const source = refs.find((x) => isScope(role(x.d, a.state)))?.d;
  async function run() {
    wait(true);
    report("");
    try {
      const data = await api("ask?space=" + a.id, { prompt, history: [] });
      set(readTargets(data.text, refs));
    } catch (e: any) {
      report(
        e instanceof SyntaxError ? "模型未返回有效清单，请重试。" : e.message,
      );
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <p>
        将考纲和往年题节选、复习要求、错题及目录发给 {a.config.model}
        。只分析所选片段，生成后请核对来源。
      </p>
      <details>
        <summary>查看即将使用的资料（{refs.length} 处）</summary>
        <div className="planPreview">{prompt}</div>
      </details>
      {preview.map((t, i) => {
        const x = a.all.find((x) => x.key === t.key);
        return (
          <div className="draftTask" key={i}>
            <b>{t.title}</b>
            <p>{t.detail}</p>
            <small>
              {x?.d.name} · 第 {(x?.i || 0) + 1} 页
            </small>
          </div>
        );
      })}
      {error && <p className="alert">{error}</p>}
      <div className="row wrap shortcuts">
        <button
          className="btn soft"
          onClick={run}
          disabled={busy || !refs.length}
        >
          {busy ? "正在整理…" : preview.length ? "重新生成" : "发送并生成预览"}
        </button>
        {preview.length > 0 && (
          <button
            disabled={busy}
            className="btn primary"
            onClick={() => {
              a.update((s) => ({
                ...s,
                exam: {
                  ...s.exam,
                  targets: [
                    ...(s.exam?.targets || []),
                    ...preview.filter(
                      (t) =>
                        !s.exam?.targets?.some(
                          (v) => v.key === t.key && v.title === t.title,
                        ),
                    ),
                  ],
                  source: s.exam?.source || source?.id,
                  sourceTime: s.exam?.sourceTime || source?.created,
                },
              }));
              a.setModal("");
              a.go(0);
            }}
          >
            添加到复习重点
          </button>
        )}
      </div>
    </>
  );
}
