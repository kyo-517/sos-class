import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  ChevronDown,
  FileText,
  Minus,
  Plus,
  Search,
  X,
  Play,
} from "lucide-react";
import { useStudy } from "./main";
import {
  quizMaterial,
  wholeDoc,
  quizChapters,
  scopeLabel,
} from "./agent/quizScope";
import { buildQuiz, quizFingerprint } from "./agent/tutor";
import type { QuizOptions, QuizRange, QuizSession } from "./agent/types";
import { api, type Doc } from "./core";
import {
  quizExcerpts,
  newQuizPrompt,
  generatedQuiz,
} from "./agent/quizGenerator";

function RangeRow({
  doc,
  ranges,
  change,
}: {
  doc: Doc;
  ranges: QuizRange[];
  change: (rows: QuizRange[]) => void;
}) {
  const a = useStudy();
  const [open, expand] = useState(false);
  const [start, from] = useState("1"),
    [end, to] = useState(String(doc.pages.length));
  const chapters = useMemo(
    () => (open ? quizChapters(doc, a.state) : []),
    [open, doc, a.state],
  );
  const full = wholeDoc(doc);
  const same = (r: QuizRange, b: QuizRange) =>
    r.from === b.from && r.to === b.to;
  const whole = ranges.some((r) => same(r, full));
  const valid =
    Number.isInteger(+start) &&
    Number.isInteger(+end) &&
    +start >= 1 &&
    +start <= +end &&
    +end <= doc.pages.length;
  function toggle(r: QuizRange) {
    if (ranges.some((x) => same(x, r)))
      change(ranges.filter((x) => !same(x, r)));
    else change([...ranges.filter((x) => x.to < r.from || x.from > r.to), r]);
  }
  return (
    <div className={"scopeFile" + (ranges.length ? " chosen" : "")}>
      <div className="scopeFileHead">
        <label>
          <input
            type="checkbox"
            checked={whole}
            ref={(el) => {
              if (el) el.indeterminate = !!ranges.length && !whole;
            }}
            onChange={() => change(whole ? [] : [full])}
          />
          <span>
            <b>{doc.name}</b>
            <small>
              {doc.course} · {doc.pages.length} 页
              {ranges.length
                ? whole
                  ? " · 已选整份"
                  : ` · 已选 ${ranges.length} 个范围`
                : ""}
            </small>
          </span>
        </label>
        <button
          aria-expanded={open}
          aria-label={doc.name + " 选择章节或页码"}
          onClick={() => expand(!open)}
        >
          章节 / 页码 <ChevronDown size={15} />
        </button>
      </div>
      {open && (
        <div className="scopeDetail">
          {!!chapters.length && (
            <div className="scopeChapters">
              {chapters.map((r, i) => (
                <label key={i}>
                  <input
                    type="checkbox"
                    checked={ranges.some((x) => same(x, r))}
                    onChange={() => toggle(r)}
                  />
                  <span>{r.label}</span>
                  <small>
                    {r.from + 1}–{r.to + 1} 页
                  </small>
                </label>
              ))}
            </div>
          )}
          {!chapters.length && <small>未找到章节目录，可按页码选取。</small>}
          <div className="scopePages">
            第{" "}
            <input
              type="number"
              min={1}
              max={doc.pages.length}
              aria-label="起始页"
              value={start}
              onChange={(e) => from(e.target.value)}
            />{" "}
            至{" "}
            <input
              type="number"
              min={1}
              max={doc.pages.length}
              aria-label="结束页"
              value={end}
              onChange={(e) => to(e.target.value)}
            />{" "}
            页
            <button
              className="btn soft"
              disabled={
                !valid ||
                ranges.some((r) => r.from === +start - 1 && r.to === +end - 1)
              }
              onClick={() =>
                toggle({
                  ...full,
                  from: +start - 1,
                  to: +end - 1,
                  label: doc.name + " · " + start + "–" + end + " 页",
                })
              }
            >
              添加范围
            </button>
          </div>
          {!!ranges.length && <small>新选范围会替换与它重叠的范围。</small>}
        </div>
      )}
    </div>
  );
}

export function QuizSetup({
  initial,
  onStart,
  onCancel,
}: {
  initial?: QuizOptions;
  onStart: (session: QuizSession) => void;
  onCancel?: () => void;
}) {
  const a = useStudy();
  const docs = useMemo(
    () =>
      a.docs
        .filter((d) => quizMaterial(d, a.state))
        .sort((a, b) => a.name.localeCompare(b.name, "zh", { numeric: true })),
    [a.docs, a.state.exam],
  );
  const [mode, choose] = useState<NonNullable<QuizOptions["mode"]>>(
    initial?.mode || (docs.length ? "materials" : "mixed"),
  );
  const [ranges, setRanges] = useState<QuizRange[]>(
    () =>
      initial?.ranges?.filter((r) =>
        docs.some((d) => d.id === r.docId && d.pages[r.to]),
      ) || (initial?.mode === "materials" ? docs.map(wholeDoc) : []),
  );
  const [count, setCount] = useState(String(initial?.count || 5));
  const [query, setQuery] = useState("");
  const filtered = docs.filter((d) =>
    (d.course + " " + d.name)
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  const scoped = mode === "materials";
  const valid = Number.isInteger(+count) && +count > 0 && +count <= 20;
  const preview = useMemo(
    () =>
      buildQuiz(a.all, a.state, {
        count: valid ? +count : 5,
        mode,
        ranges: scoped ? ranges : undefined,
      }),
    [a.all, a.state, mode, count, ranges],
  );
  useLayoutEffect(() => {
    const current = a.state.agent?.quiz;
    a.practice.current = {
      view: 9,
      setup: true,
      session: current?.id || "",
      index: current?.index || 0,
      selection: preview.options,
    };
  });
  const total = preview.questions.length;
  const repeats = preview.questions.filter((q) =>
    preview.recent?.includes(quizFingerprint(q)),
  ).length;
  const [useModel, setUseModel] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const generate = useModel && scoped && !!a.config.model;
  async function begin() {
    if (busy) return;
    if (!generate) {
      const now = Date.now();
      onStart({
        ...preview,
        id: now.toString(36),
        createdAt: now,
        updatedAt: now,
      });
      return;
    }
    const sources = quizExcerpts(a.all, a.state, ranges);
    if (!sources.length) {
      setError("选中范围缺少可用文字，请先识别图片或扩大范围。");
      return;
    }
    const ctl = new AbortController();
    request.current = ctl;
    setError("");
    setBusy(true);
    try {
      const previous = a.state.agent?.quiz;
      const { text } = await api(
        "ask?space=" + a.id,
        {
          prompt: newQuizPrompt(sources, +count, [
            ...(previous?.questions || []),
            ...preview.questions,
          ]),
          history: [],
          brief: false,
          maxTokens: Math.min(8000, 1000 + 450 * +count),
        },
        ctl.signal,
      );
      if (!ctl.signal.aborted)
        onStart(generatedQuiz(text, sources, preview, previous));
    } catch (e) {
      if (!ctl.signal.aborted)
        setError(
          e instanceof SyntaxError
            ? "模型返回内容不完整，请减少题量后重试。"
            : e instanceof Error
              ? e.message
              : "出题失败，请重试。",
        );
    } finally {
      setBusy(false);
    }
  }
  const labels: { [key: string]: string } = {
    materials: "课件与章节",
    mixed: "综合练习",
    signals: "课堂重点",
  };
  return (
    <section className="quizSetup">
      <div className="scopeHeading">
        <div>
          <h2>选择出题范围</h2>
        </div>
        {onCancel && (
          <button className="btn soft" onClick={onCancel}>
            <X size={15} />
            返回本轮
          </button>
        )}
      </div>
      {busy && (
        <div className="quizGenerating" role="status">
          正在根据选中课件出题并核对引文…
          <button className="btn soft" onClick={() => request.current?.abort()}>
            取消生成
          </button>
        </div>
      )}
      <div className="quizSetupGrid">
        <section className="scopePanel" inert={busy}>
          <div className="scopeTabs">
            {(["materials", "mixed", "signals"] as const).map((key) => (
              <button
                key={key}
                aria-pressed={mode === key}
                onClick={() => choose(key)}
              >
                {labels[key]}
              </button>
            ))}
          </div>
          {scoped ? (
            <>
              <div className="scopeSearch">
                <Search size={16} />
                <input
                  type="search"
                  placeholder="搜索课件或教材"
                  aria-label="搜索课件或教材"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
                <button
                  disabled={!filtered.length}
                  onClick={() =>
                    setRanges([
                      ...ranges.filter(
                        (r) => !filtered.some((d) => d.id === r.docId),
                      ),
                      ...filtered.map(wholeDoc),
                    ])
                  }
                >
                  全选{query ? "结果" : ""}
                </button>
              </div>
              <div className="scopeFiles">
                {filtered.map((d) => (
                  <RangeRow
                    key={d.id}
                    doc={d}
                    ranges={ranges.filter((r) => r.docId === d.id)}
                    change={(rows) =>
                      setRanges([
                        ...ranges.filter((r) => r.docId !== d.id),
                        ...rows,
                      ])
                    }
                  />
                ))}
                {!filtered.length && (
                  <p>
                    {docs.length
                      ? "没有找到匹配的课件。"
                      : "暂无可选课件或教材，请先导入资料。"}
                  </p>
                )}
              </div>
            </>
          ) : (
            <div className="scopeIntro">
              <FileText size={32} />
              <h3>{scopeLabel({ mode })}</h3>
              <p>
                {mode === "mixed"
                  ? "结合课件、教材、自测题和已保存的课堂重点，优先抽取近期没练过的题。"
                  : "只练课堂重点里的知识点和例题。题型、分值、复习要求等信息仅供复习参考。"}
              </p>
              <button className="btn soft" onClick={() => choose("materials")}>
                指定课件与章节
              </button>
            </div>
          )}
        </section>
        <div className="scopePanel scopeSettings" inert={busy}>
          <div className="row between">
            <h3>{scoped ? `已选范围 · ${ranges.length}` : labels[mode]}</h3>
            {scoped && !!ranges.length && (
              <button onClick={() => setRanges([])}>清空</button>
            )}
          </div>
          {scoped && (
            <div className="scopeSummary">
              {ranges.map((r, i) => (
                <button
                  key={i}
                  onClick={() => setRanges(ranges.filter((x) => x !== r))}
                  aria-label={"移除 " + r.label}
                >
                  <span>
                    {r.label}
                    {r.from !== 0 ||
                    r.to !==
                      (docs.find((d) => d.id === r.docId)?.pages.length || 0) -
                        1 ? (
                      <small>
                        {docs.find((d) => d.id === r.docId)?.name} · 第{" "}
                        {r.from + 1}–{r.to + 1} 页
                      </small>
                    ) : null}
                  </span>
                  <X size={14} />
                </button>
              ))}
              {!ranges.length && (
                <p>可多选整份课件，也可展开后选择章节或页码。</p>
              )}
            </div>
          )}
          <div className="scopeCount">
            <h3>题目数量</h3>
            <div>
              <button
                aria-label="减少题量"
                disabled={+count <= 1}
                onClick={() => setCount(String(+count - 1))}
              >
                <Minus size={16} />
              </button>
              <input
                type="number"
                aria-label="题目数量"
                value={count}
                min={1}
                max={20}
                onChange={(e) => setCount(e.target.value)}
              />
              <button
                aria-label="增加题量"
                disabled={+count >= 20}
                onClick={() => setCount(String(+count + 1))}
              >
                <Plus size={16} />
              </button>
            </div>
          </div>
          <div className="scopePreset">
            {[3, 5, 10, 15].map((n) => (
              <button
                key={n}
                aria-pressed={+count === n}
                onClick={() => setCount(String(n))}
              >
                {n} 题
              </button>
            ))}
          </div>
          {scoped && a.config.model && (
            <div className="quizGenerate">
              <label>
                <input
                  type="checkbox"
                  checked={useModel}
                  onChange={(e) => {
                    setUseModel(e.target.checked);
                    setError("");
                  }}
                />
                用模型出新题
              </label>
              {generate && (
                <small>
                  将选中范围内的课件摘录和相关旧题题干发送给 {a.config.model}
                  ，可能产生费用。仅保留引文可核对的新题。
                </small>
              )}
            </div>
          )}
          <p role="status">
            {!valid
              ? "请输入 1 到 20 之间的整数。"
              : scoped && !ranges.length
                ? "只从选中范围出题，不会用其他章节补足。"
                : generate
                  ? "出题后会核对原文并去重，实际题数可能较少。"
                  : !total
                    ? "范围内暂无可用题目，请扩大范围或补充自测题。"
                    : total < +count
                      ? `筛选去重后只有 ${total} 道题，本轮按实际数量出题。`
                      : "优先覆盖不同知识点，减少近期重复题。"}
          </p>
          {!generate && valid && repeats > 0 && (
            <small>
              本轮有 {repeats} 道近期练过的题。可减少题量或扩大范围。
            </small>
          )}
          <button
            className="btn primary scopeStart"
            disabled={!valid || (generate ? !ranges.length : !total)}
            onClick={begin}
          >
            <Play size={15} />
            {generate && valid
              ? `生成新题 · ${count} 题`
              : total && valid
                ? `开始练习 · ${total} 题`
                : "开始练习"}
          </button>
          {error && generate && <small role="alert">{error}</small>}
          {a.state.agent?.quiz?.status === "answering" && (
            <small>开始新一轮会替换当前练习，已记入错题本的记录会保留。</small>
          )}
        </div>
      </div>
    </section>
  );
}
