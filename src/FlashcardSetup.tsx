import { useEffect, useMemo, useRef, useState } from "react";
import { Sparkles, X } from "lucide-react";
import { useStudy } from "./main";
import { api } from "./core";
import { RangePicker, RangeSummary, CountPicker } from "./QuizSetup";
import { quizMaterial, quizPages, wholeDoc } from "./agent/quizScope";
import {
  flashBatchSize,
  flashSources,
  generateFlashCards,
  type FlashSet,
} from "./agent/flashGenerator";

export function FlashcardSetup({
  doc,
  previous,
  start,
  cancel,
}: {
  doc: string;
  previous?: FlashSet;
  start: (set: FlashSet) => void;
  cancel: () => void;
}) {
  const a = useStudy();
  const docs = useMemo(
    () =>
      a.docs
        .filter((d) => quizMaterial(d, a.state))
        .sort((a, b) => a.name.localeCompare(b.name, "zh", { numeric: true })),
    [a.docs, a.state.exam],
  );
  const [ranges, setRanges] = useState(
    () =>
      previous?.ranges.filter((r) =>
        docs.some((d) => d.id === r.docId && d.pages[r.to]),
      ) || docs.filter((d) => d.id === doc).map(wholeDoc),
  );
  const [count, setCount] = useState(String(previous?.requested || 5));
  const [error, fail] = useState("");
  const [review, setReview] = useState(false);
  const [progress, report] = useState("");
  const [busy, wait] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const valid = Number.isInteger(+count) && +count > 0 && +count <= 20;
  async function generate() {
    if (!valid || !ranges.length || busy || !a.config.model) return;
    const controller = new AbortController();
    request.current = controller;
    fail("");
    wait(true);
    try {
      const sources = flashSources(a.all, a.state, ranges);
      const set = await generateFlashCards(
        sources,
        ranges,
        +count,
        quizPages(a.deck, a.state, ranges),
        async (payload) => {
          controller.signal.throwIfAborted();
          const { text } = await api(
            "ask?space=" + a.id,
            payload,
            controller.signal,
          );
          controller.signal.throwIfAborted();
          return text;
        },
        report,
        review,
      );
      if (!controller.signal.aborted) start(set);
    } catch (e) {
      if (!controller.signal.aborted)
        fail(
          e instanceof SyntaxError
            ? "返回内容不完整，请减少张数后重试。"
            : e instanceof Error
              ? e.message
              : "生成失败，请重试。",
        );
    } finally {
      wait(false);
    }
  }
  return (
    <section className="quizSetup flashSetup">
      <div className="scopeHeading">
        <h2>选择闪卡复习范围</h2>
        <button className="btn soft" onClick={cancel}>
          <X size={15} />
          返回复习
        </button>
      </div>
      <div className="quizSetupGrid">
        <section className="scopePanel" inert={busy}>
          <h3>课件与章节</h3>
          <RangePicker docs={docs} ranges={ranges} setRanges={setRanges} />
        </section>
        <div className="scopePanel scopeSettings">
          <div className="row between">
            <h3>已选范围 · {ranges.length}</h3>
            {!!ranges.length && (
              <button disabled={busy} onClick={() => setRanges([])}>
                清空
              </button>
            )}
          </div>
          <div inert={busy}>
            <RangeSummary docs={docs} ranges={ranges} setRanges={setRanges} />
          </div>
          <div className="flashCount" inert={busy}>
            <CountPicker
              count={count}
              setCount={setCount}
              label="闪卡数量"
              unit="张"
            />
          </div>
          <p>
            优先练错题和复习重点。本地核对引文、过滤残题和重复题，合格题不足时会少出。
          </p>
          {a.config.model && (
            <label className="row">
              <input
                type="checkbox"
                checked={review}
                disabled={busy}
                onChange={(e) => setReview(e.target.checked)}
              />
              模型复核答案和提示（每批多一次）
            </label>
          )}
          {!valid && <small role="alert">请输入 1 到 20 之间的整数。</small>}
          {error && <small role="alert">{error}</small>}
          {busy ? (
            <>
              <small role="status">{progress}</small>
              <button
                className="btn soft"
                onClick={() => request.current?.abort()}
              >
                取消生成
              </button>
            </>
          ) : a.config.model ? (
            <>
              <button
                className="btn primary scopeStart"
                disabled={!valid || !ranges.length}
                onClick={generate}
              >
                <Sparkles size={16} />
                生成闪卡并开始复习
              </button>
              <small>
                {valid &&
                  `最多调用 ${Math.ceil(+count / flashBatchSize) * (review ? 2 : 1)} 次，可能产生费用。`}
                仅向 {a.config.model} 发送所选范围内最多 20
                页的摘录和相关旧题题干{review ? "，复核时会发送候选题" : ""}。
              </small>
            </>
          ) : (
            <>
              <small>生成新闪卡需要接入模型。已有闪卡仍可在本机复习。</small>
              <button className="btn soft" onClick={() => a.go(7)}>
                接入模型
              </button>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
