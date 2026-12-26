import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  RotateCcw,
  SkipForward,
  Undo2,
} from "lucide-react";
import { review, reviewCard, wrong, type Item } from "./core";
import {
  advanceCard,
  applyRating,
  canUndo,
  intervalText,
  newRound,
  rateCard,
  undoRating,
  visitCard,
  type Rating,
} from "./flashcards";
import { MathText } from "./MathFormula";
import { PracticeLinks } from "./PracticeLinks";
import { ListenHere } from "./Studio";
import { useStudy } from "./main";
import "./review.css";

const modes = ["到期复习", "全部卡片", "错题"];
function belongs(x: Item, doc: string) {
  return (
    !doc || x.d.id === doc || x.card?.refs.some((k) => k.startsWith(doc + ":"))
  );
}

export function Review() {
  const a = useStudy();
  const initial = a.practiceStart?.view === 2 ? a.practiceStart : undefined;
  const scope = initial?.scope,
    nodeId = initial?.nodeId;
  const node = a.state.agent?.knowledge?.nodes.find((n) => n.id === nodeId);
  const [doc, filter] = useState(initial?.doc || "");
  const mode = a.reviewMode;
  const cards = useMemo(
    () =>
      new Map(
        a.deck.filter((x) => x.answer && reviewCard(x)).map((x) => [x.key, x]),
      ),
    [a.deck],
  );
  const docs = useMemo(() => {
    const available = new Set<string>();
    for (const x of cards.values()) {
      available.add(x.d.id);
      for (const ref of x.card?.refs || [])
        available.add(ref.slice(0, ref.lastIndexOf(":")));
    }
    return a.docs.filter((d) => available.has(d.id));
  }, [a.docs, cards]);
  function keysFor(tab: string, source: string) {
    if (scope) return scope.filter((k) => cards.has(k));
    return (tab === "到期复习" ? a.today : a.deck)
      .filter(
        (x) =>
          cards.has(x.key) &&
          belongs(x, source) &&
          (tab !== "错题" || wrong(x)),
      )
      .map((x) => x.key);
  }
  const [round, setRound] = useState(
    () => initial?.round || newRound(keysFor(mode, doc), initial?.key),
  );
  const { keys, index, revealed, ratings } = round;
  const x = cards.get(keys[index]);
  const rated = ratings.find((r) => r.key === x?.key);
  const last = ratings.at(-1);
  const missed = ratings.filter((r) => !r.good);
  const remaining = keys.length - ratings.length;
  const top = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    a.practice.current = { view: 2, round, doc, scope, nodeId, key: x?.key };
  });
  // An import or a page edit may remove a card during a trip to the reader.
  useEffect(() => {
    if (keys.every((k) => cards.has(k))) return;
    const kept = keys.filter((k) => cards.has(k));
    const position = keys.slice(0, index).filter((k) => cards.has(k)).length;
    setRound({
      ...round,
      keys: kept,
      ratings: ratings.filter((r) => cards.has(r.key)),
      index: index < keys.length && position === kept.length ? 0 : position,
      revealed: !!x && revealed,
    });
  }, [cards, round]);

  function move(next: typeof round) {
    setRound(next);
    if (top.current && top.current.getBoundingClientRect().top < 70)
      top.current.scrollIntoView({ block: "start" });
  }
  function start(tab = mode, source = doc, keys = keysFor(tab, source)) {
    filter(source);
    a.setReviewMode(tab);
    move(newRound(keys));
  }
  function flip() {
    setRound({ ...round, revealed: !revealed });
  }
  function grade(good: boolean) {
    if (!x || !revealed || rated) return;
    const rating = rateCard(x, good);
    a.update((s) => applyRating(s, rating));
    move(advanceCard(round, rating));
  }
  function undo(r: Rating) {
    if (!canUndo(a.state, r)) return;
    a.update((s) => undoRating(s, r));
    move({
      ...round,
      index: keys.indexOf(r.key),
      revealed: true,
      ratings: ratings.filter((row) => row !== r),
    });
  }
  function undoButton(r: Rating) {
    return (
      canUndo(a.state, r) && (
        <button onClick={() => undo(r)}>
          <Undo2 size={15} />
          撤销评价
        </button>
      )
    );
  }
  useEffect(() => {
    function keydown(e: KeyboardEvent) {
      const el = e.target as HTMLElement;
      if (
        !x ||
        a.modal ||
        e.defaultPrevented ||
        e.repeat ||
        e.isComposing ||
        e.ctrlKey ||
        e.altKey ||
        e.metaKey ||
        el.closest(
          "input,textarea,select,[contenteditable],dialog,aside,summary",
        ) ||
        (el.closest("button,a") && e.key === " ")
      )
        return;
      if (e.key === " ") flip();
      else if (e.key === "ArrowLeft" || e.key === "ArrowRight")
        move(visitCard(round, index + (e.key === "ArrowLeft" ? -1 : 1)));
      else if (revealed && !rated && (e.key === "1" || e.key === "2"))
        grade(e.key === "2");
      else return;
      e.preventDefault();
    }
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  });
  const dueNow = !x && !scope ? keysFor("到期复习", doc).length : 0;
  return (
    <div className="reviewSpace">
      {scope ? (
        <div className="row wrap between">
          <b>{node?.title} · 专项闪卡</b>
          <button className="btn soft" onClick={a.back}>
            返回知识图谱
          </button>
        </div>
      ) : (
        <>
          <div className="reviewFilters">
            <div className="row tabs">
              {modes.map((tab) => (
                <button
                  key={tab}
                  className={mode === tab ? "active" : ""}
                  aria-pressed={mode === tab}
                  onClick={() => {
                    if (tab !== mode) start(tab);
                  }}
                >
                  {tab}
                </button>
              ))}
            </div>
            <select
              value={doc}
              aria-label="筛选闪卡课件"
              onChange={(e) => start(mode, e.target.value)}
            >
              <option value="">所有课件</option>
              {docs.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>
          <p className="reviewIntro">
            {mode === "到期复习"
              ? "先复习到期卡，再学新卡。每天最多安排 " +
                (a.state.studio?.goal ?? 12) +
                " 张新卡。"
              : mode === "错题"
                ? "集中练习还没记住的卡片。选“记住了”后，这张卡会移出待复习错题。"
                : "可提前练习未到期的卡片。只有评价后才会重新安排复习时间。"}
          </p>
        </>
      )}
      <section ref={top} className="panel flash">
        {keys.length > 0 && (
          <div className="reviewProgress">
            <span>
              已评{" "}
              <b>
                {ratings.length} / {keys.length}
              </b>{" "}
              张
            </span>
            <progress
              aria-label="本轮进度"
              value={ratings.length}
              max={keys.length}
            />
            <span>
              记住 {ratings.length - missed.length} · 没记住 {missed.length}
            </span>
          </div>
        )}
        {last && !rated && (
          <div role="status" className="reviewReceipt">
            <span>
              第 {keys.indexOf(last.key) + 1} 张 ·{" "}
              {last.good ? "记住了" : "没记住"} ·{" "}
              {intervalText(last.after.due! - last.event.at)}后复习
            </span>
            {undoButton(last)}
          </div>
        )}
        {!x ? (
          <div className="reviewEnd">
            <h2>
              {keys.length
                ? "本轮复习完成"
                : mode === "错题"
                  ? "当前范围没有待复习的错题"
                  : mode === "到期复习"
                    ? "当前范围暂无到期卡或新卡"
                    : "当前范围暂无闪卡"}
            </h2>
            {missed.length > 0 && (
              <p>
                没记住的 {missed.length}{" "}
                张已加入错题，到期后会出现在「到期复习」。也可以现在再练一次。
              </p>
            )}
            <div className="row wrap center">
              {missed.length > 0 && (
                <button
                  className="btn primary"
                  onClick={() =>
                    start(
                      mode,
                      doc,
                      missed.map((r) => r.key),
                    )
                  }
                >
                  <RotateCcw size={15} />
                  再练没记住的 {missed.length} 张
                </button>
              )}
              {!!dueNow && (
                <button className="btn soft" onClick={() => start("到期复习")}>
                  继续到期复习 · {dueNow} 张
                </button>
              )}
              {!!keys.length && (
                <button
                  className="btn"
                  onClick={() => move(visitCard(round, 0))}
                >
                  回看本轮
                </button>
              )}
              {!scope && mode !== "全部卡片" && (
                <button className="btn" onClick={() => start("全部卡片")}>
                  复习全部卡片
                </button>
              )}
              {(scope || mode === "全部卡片") && !!keys.length && (
                <button className="btn" onClick={() => start()}>
                  再练一轮
                </button>
              )}
            </div>
          </div>
        ) : (
          <>
            <div className="reviewNav">
              <button
                disabled={!index}
                onClick={() => move(visitCard(round, index - 1))}
              >
                <ChevronLeft size={16} />
                上一张
              </button>
              <span>
                第 {index + 1} 张 · {x.card?.angle || x.d.course || "自测"}
              </span>
              <button
                disabled={index === keys.length - 1}
                onClick={() => move(visitCard(round, index + 1))}
              >
                下一张
                <ChevronRight size={16} />
              </button>
            </div>
            <div
              className={"reviewQuestion" + (revealed ? " isOpen" : "")}
              aria-live="polite"
            >
              <h2>
                <button
                  onClick={flip}
                  aria-expanded={revealed}
                  title={revealed ? "收起答案" : "查看答案"}
                >
                  <MathText text={x.question} />
                </button>
              </h2>
              {revealed && (
                <div className="reviewAnswer">
                  <b>参考答案</b>
                  <div className={x.answer.length > 60 ? "long" : ""}>
                    <MathText text={x.answer} />
                  </div>
                </div>
              )}
            </div>
            {rated ? (
              <div className="reviewGraded">
                <div>
                  本张已评为「{rated.good ? "记住了" : "没记住"}」
                  {undoButton(rated)}
                </div>
                <button
                  className="btn primary"
                  onClick={() => move(advanceCard(round))}
                >
                  {remaining
                    ? "继续未评的 " + remaining + " 张"
                    : "查看本轮结果"}
                </button>
              </div>
            ) : revealed ? (
              <>
                <p className="reviewPrompt">
                  回忆得怎么样？选完会安排下次复习，并
                  {remaining === 1 ? "结束本轮" : "自动切到下一张"}。
                </p>
                <div className="reviewGrades">
                  {[false, true].map((good) => (
                    <button key={String(good)} onClick={() => grade(good)}>
                      <strong>
                        {good ? <Check size={18} /> : <RotateCcw size={16} />}
                        {good ? "记住了" : "没记住"}
                      </strong>
                      <span>
                        {intervalText(review(x.m, good, 0).due)}后复习
                        {!good ? " · 加入错题" : ""}
                      </span>
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <button className="btn primary reviewReveal" onClick={flip}>
                <Eye size={17} />
                查看答案
              </button>
            )}
            <div className="reviewActions">
              {revealed && (
                <button onClick={flip}>
                  <EyeOff size={15} />
                  收起答案
                </button>
              )}
              {!revealed && rated && (
                <button onClick={flip}>
                  <Eye size={15} />
                  查看答案
                </button>
              )}
              {!rated && remaining > 1 && (
                <button
                  title="稍后回到这张卡，不改变复习时间"
                  onClick={() => move(advanceCard(round))}
                >
                  <SkipForward size={15} />
                  暂时跳过
                </button>
              )}
            </div>
            <small className="reviewKeys">
              空格 显示或收起答案　← → 切换卡片
              {revealed && !rated && "　1 没记住　2 记住了"}
            </small>
            {revealed && x.card?.quote && (
              <blockquote className="cardEvidence">
                课件原文 · <MathText text={x.card.quote} />
              </blockquote>
            )}
            <ListenHere x={a.all.find((y) => y.key === x.card?.refs[0]) || x} />
            <PracticeLinks
              key={x.key}
              folded={!revealed}
              task={{
                nodeId: nodeId || x.card?.nodeId,
                topic: x.title,
                question: x.question,
                refs: x.card?.refs || [x.key],
              }}
            />
          </>
        )}
      </section>
    </div>
  );
}
