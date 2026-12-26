import {
  commitNodeQuiz,
  mastery,
  nodeQuestions,
  nodeResources,
  startNodeQuiz,
} from "./nodeStudy";
import { PracticeLinks } from "./PracticeLinks";
import { MathText } from "./MathFormula";
import { useLayoutEffect, useState } from "react";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Lightbulb,
  RotateCcw,
  Send,
  SkipForward,
  SlidersHorizontal,
} from "lucide-react";
import { answerQuiz, buildQuiz } from "./agent/tutor";
import { scopeLabel } from "./agent/quizScope";
import {
  deferQuestion,
  nextPending,
  quizStatus,
  visitQuestion,
} from "./agent/quizNavigation";
import type { QuizSession } from "./agent/types";
import { useStudy } from "./main";
import { QuizSetup } from "./QuizSetup";
import "./quiz.css";

const typeLabel = {
  choice: "选择题",
  true_false: "判断题",
  short: "简答题",
  calculation: "计算题",
};

export function QuizView() {
  const a = useStudy(),
    saved = a.practiceStart;
  const nodeId = saved?.view === 9 ? saved.nodeId : undefined;
  const node = nodeId
    ? a.state.agent?.knowledge?.nodes.find((x) => x.id === nodeId)
    : undefined;
  const quiz = nodeId
    ? a.state.agent?.nodeQuizzes?.[nodeId]
    : a.state.agent?.quiz;
  const restored =
    saved?.view === 9 && saved.session === (quiz?.id || "") ? saved : undefined;
  const [setup, configure] = useState(!!restored?.setup);
  useLayoutEffect(() => {
    if (quiz && !setup && quiz.questions.length)
      a.practice.current = {
        view: 9,
        nodeId,
        session: quiz.id,
        index: quiz.index,
        setup,
      };
  });
  function save(next: QuizSession, graded = false) {
    a.update((s) => {
      const current = nodeId ? s.agent?.nodeQuizzes?.[nodeId] : s.agent?.quiz;
      if (current !== quiz) return s;
      if (nodeId) {
        if (graded) return commitNodeQuiz(s, nodeId, next);
        return {
          ...s,
          agent: {
            ...s.agent,
            nodeQuizzes: { ...s.agent?.nodeQuizzes, [nodeId]: next },
          },
        };
      }
      return { ...s, agent: { ...s.agent, quiz: next } };
    });
  }
  function start(next: QuizSession) {
    if (!next.questions.length) {
      configure(true);
      return;
    }
    save(next);
    configure(false);
    window.scrollTo(0, 0);
  }
  function restart() {
    if (node) {
      const questions = nodeQuestions(
        node,
        nodeResources(a.all, a.state, node),
      );
      if (!questions.length) {
        a.fail("当前知识点没有可用题目，请先补充复习卡片。");
        return;
      }
      a.update((s) => startNodeQuiz(s, node.id, questions));
    } else if (quiz?.questions.some((q) => q.quote)) {
      configure(true);
    } else
      start(
        buildQuiz(
          a.all,
          a.state,
          quiz?.options || { count: quiz?.questions.length },
        ),
      );
    window.scrollTo(0, 0);
  }
  if (nodeId && (!node || !quiz))
    return (
      <section className="panel">
        该知识点或练习已更新。
        <button className="btn soft" onClick={a.back}>
          返回知识图谱
        </button>
      </section>
    );
  if (!quiz || !quiz.questions.length || setup)
    return (
      <QuizSetup
        initial={restored?.selection || quiz?.options}
        onStart={start}
        onCancel={quiz?.questions.length ? () => configure(false) : undefined}
      />
    );
  const done = quiz.answers.filter((row) => !row.skipped).length,
    correct = quiz.answers.filter((row) => row.correct).length;
  const total = quiz.questions.length;
  const pending = nextPending(quiz);
  const change = !node && (
    <button
      className="btn soft"
      onClick={() => {
        configure(true);
        window.scrollTo(0, 0);
      }}
    >
      <SlidersHorizontal size={15} />
      选择范围与题量
    </button>
  );
  const title = node ? node.title : scopeLabel(quiz.options);
  const nodeHeader = node && (
    <div className="nodeSession">
      <div>
        <b>专项练习 · {node.title}</b>
        <strong>{mastery(a.state.agent?.knowledgeProgress?.[node.id])}</strong>
        <small>提交后更新掌握程度，暂时跳过不计分。</small>
      </div>
      <button className="btn soft" onClick={a.back}>
        返回知识图谱
      </button>
    </div>
  );
  function visit(i: number) {
    if (!quiz) return;
    save(visitQuestion(quiz, i));
    window.scrollTo(0, 0);
  }
  if (quiz.status === "finished")
    return (
      <>
        {nodeHeader}
        <section className="quizFinished">
          <div className="quizFinishedHead">
            <div>
              <span className="eyebrow">本轮报告 · {title}</span>
              <h2>
                答对 {correct} 题 · 待复习 {done - correct} 题 · 未答{" "}
                {total - done} 题
              </h2>
            </div>
            <div className="row wrap">
              {pending !== undefined && (
                <button className="btn soft" onClick={() => visit(pending)}>
                  继续补答
                </button>
              )}
              {change}
              <button className="btn primary" onClick={restart}>
                <RotateCcw size={15} />
                {node
                  ? "再练本知识点"
                  : quiz.questions.some((q) => q.quote)
                    ? "重新组题"
                    : "同范围换一组"}
              </button>
            </div>
          </div>
          <div className="quizResultList">
            {quiz.questions.map((item, i) => {
              const row = quiz.answers.find((x) => x.questionId === item.id);
              const answered = row && !row.skipped;
              return (
                <article
                  key={item.id}
                  className={
                    answered
                      ? row.correct
                        ? "correct"
                        : "wrong"
                      : "unanswered"
                  }
                >
                  <div className="row between">
                    <small>
                      第 {i + 1} 题 · {typeLabel[item.type]} ·{" "}
                      {quizStatus(quiz, i)}
                    </small>
                    <button className="btn soft" onClick={() => visit(i)}>
                      {answered ? "回看本题" : "去补答"}
                      <ChevronRight size={14} />
                    </button>
                  </div>
                  <h3>
                    <MathText text={item.question} />
                  </h3>
                  {answered && (
                    <>
                      <p>
                        <b>你的作答　</b>
                        <MathText text={row.text} />
                      </p>
                      <p>{row.feedback}</p>
                    </>
                  )}
                  <details
                    className="quizReferenceAnswer"
                    open={!!answered && !row.correct}
                  >
                    <summary>参考答案</summary>
                    <p>
                      <MathText text={item.answer} />
                    </p>
                  </details>
                  <PracticeLinks task={item} folded />
                </article>
              );
            })}
          </div>
        </section>
      </>
    );
  const index = quiz.index;
  return (
    <>
      {nodeHeader}
      <div className="quizFrame">
        <section className="quizWorkspace">
          <div className="quizToolbar">
            {quiz.options?.count && quiz.options.count > total && (
              <small>
                本轮请求 {quiz.options.count} 题，范围内核对去重后保留 {total}{" "}
                题。
              </small>
            )}
            <div className="quizTop">
              <div className="quizSummary">
                <b title={title}>{title}</b>
                <span>
                  已答 {done} / {total} 题
                </span>
                <progress value={done} max={total} />
              </div>
              <div className="row wrap">
                {change}
                <button
                  className="btn soft"
                  onClick={() =>
                    save({ ...quiz, status: "finished", updatedAt: Date.now() })
                  }
                >
                  {done === total ? "查看报告" : "结束本轮"}
                </button>
              </div>
            </div>
            <div
              role="navigation"
              className="quizNumbers"
              aria-label="题号导航"
            >
              {quiz.questions.map((q, i) => {
                const status = quizStatus(quiz, i);
                return (
                  <button
                    key={q.id}
                    data-status={status}
                    aria-current={i === index ? "step" : undefined}
                    title={status}
                    aria-label={`第 ${i + 1} 题，${status}`}
                    onClick={() => visit(i)}
                  >
                    {i + 1}
                  </button>
                );
              })}
              <span className="quizLegend">
                <i />
                正确
                <i />
                待复习
                <i />
                已跳过
              </span>
            </div>
          </div>
          <Question
            key={quiz.id + ":" + quiz.questions[index].id}
            quiz={quiz}
            save={save}
            visit={visit}
          />
          <div className="quizSide">
            <h3>第 {index + 1} 题 · 关联资料</h3>
            <PracticeLinks
              key={quiz.id + ":" + quiz.questions[index].id}
              folded={
                !quiz.answers.some(
                  (row) =>
                    row.questionId === quiz.questions[index].id && !row.skipped,
                ) &&
                (quiz.questions[index].angle === "概念辨认" ||
                  (quiz.questions[index].answer.length >= 2 &&
                    quiz.questions[index].topic.includes(
                      quiz.questions[index].answer,
                    )))
              }
              task={quiz.questions[index]}
            />
          </div>
        </section>
      </div>
    </>
  );
}

function Question({
  quiz,
  save,
  visit,
}: {
  quiz: QuizSession;
  save: (s: QuizSession, graded?: boolean) => void;
  visit: (i: number) => void;
}) {
  const a = useStudy(),
    index = quiz.index,
    question = quiz.questions[index];
  const row = quiz.answers.find((x) => x.questionId === question.id);
  const submitted = row && !row.skipped ? row : undefined;
  const draftKey = `quiz:${a.id}:${quiz.id}:${question.id}`;
  const [answer, setAnswer] = useState(
    () => sessionStorage.getItem(draftKey) || "",
  );
  const [hint, setHint] = useState(
    () => !!sessionStorage.getItem(draftKey + ":hint"),
  );
  function edit(value: string) {
    setAnswer(value);
    sessionStorage.setItem(draftKey, value);
  }
  const multiple =
    question.type === "choice" &&
    new Set(question.answer.match(/[A-H]/g) || []).size > 1;
  const options =
    question.options ||
    (question.type === "true_false" ? ["正确", "错误"] : []);
  const pending = nextPending(quiz);
  const skipped = quizStatus(quiz, index) === "已跳过";
  function choose(option: string) {
    const key = option.match(/^[A-H]/)?.[0] || option;
    if (!multiple) {
      edit(key);
      return;
    }
    const chosen = new Set(answer.match(/[A-H]/g) || []);
    if (chosen.has(key)) chosen.delete(key);
    else chosen.add(key);
    edit([...chosen].sort().join(""));
  }
  function submit() {
    if (submitted || !answer.trim()) return;
    const result = answerQuiz(quiz, answer, Date.now(), undefined, true);
    if (result.session === quiz) {
      setHint(true);
      return;
    }
    save(result.session, true);
    sessionStorage.removeItem(draftKey);
    sessionStorage.removeItem(draftKey + ":hint");
  }
  return (
    <article className="quizQuestionCard">
      <div className="row between wrap">
        <span className="quizType">
          {multiple ? "多选题" : typeLabel[question.type]}
          {question.angle && " · " + question.angle}
        </span>
        <small>
          第 {index + 1} / {quiz.questions.length} 题 ·{" "}
          {quizStatus(quiz, index)}
        </small>
      </div>
      <h2>
        <MathText text={question.question} />
      </h2>
      {!!options.length && (
        <div className="quizOptions">
          {options.map((option) => {
            const key = option.match(/^[A-H]/)?.[0] || option;
            const selected = (submitted?.text || answer).includes(key);
            return (
              <button
                key={option}
                aria-pressed={selected}
                disabled={!!submitted}
                className={selected ? "selected" : ""}
                onClick={() => choose(option)}
              >
                <i>{selected && <Check size={14} />}</i>
                <MathText text={option} />
              </button>
            );
          })}
        </div>
      )}
      {submitted ? (
        <div className="quizFeedback" role="status">
          <b>{submitted.feedback}</b>
          <strong>你的作答</strong>
          <p>
            <MathText text={submitted.text} />
          </p>
          <strong>参考答案</strong>
          <p>
            <MathText text={question.answer} />
          </p>
          {question.quote && (
            <>
              <strong>课件原文</strong>
              <p>{question.quote}</p>
            </>
          )}
        </div>
      ) : (
        <>
          {!options.length && (
            <textarea
              className="quizAnswerInput"
              value={answer}
              onChange={(e) => edit(e.target.value)}
              onKeyDown={(e) => {
                if (
                  e.key === "Enter" &&
                  (e.ctrlKey || e.metaKey) &&
                  !e.nativeEvent.isComposing
                ) {
                  e.preventDefault();
                  submit();
                }
              }}
              placeholder="在这里输入你的回答，切题时会保留草稿…"
              rows={5}
            />
          )}
          {hint && (
            <div className="quizHint">
              <Lightbulb size={16} />
              <MathText text={question.hint} />
            </div>
          )}
          <div className="quizButtons">
            <button
              className="btn primary"
              disabled={!answer.trim()}
              onClick={submit}
            >
              <Send size={15} />
              {skipped ? "提交补答" : "提交回答"}
            </button>
            <button
              className="btn soft"
              onClick={() => {
                setHint(!hint);
                if (hint) sessionStorage.removeItem(draftKey + ":hint");
                else sessionStorage.setItem(draftKey + ":hint", "1");
              }}
            >
              <Lightbulb size={15} />
              {hint ? "收起提示" : "提示"}
            </button>
            {!skipped && (
              <button
                className="btn soft"
                onClick={() => save(deferQuestion(quiz))}
              >
                <SkipForward size={15} />
                暂时跳过
              </button>
            )}
          </div>
          <details className="quizReferenceAnswer">
            <summary>查看参考答案</summary>
            <p>
              <MathText text={question.answer} />
            </p>
          </details>
        </>
      )}
      <div className="quizStep">
        <button
          className="btn soft"
          disabled={!index}
          onClick={() => visit(index - 1)}
        >
          <ChevronLeft size={15} />
          上一题
        </button>
        {pending !== undefined &&
          pending !== index &&
          pending !== index + 1 && (
            <button onClick={() => visit(pending)}>
              去第 {pending + 1} 题补答
            </button>
          )}
        {pending === undefined && (
          <button
            className="btn primary"
            onClick={() =>
              save({ ...quiz, status: "finished", updatedAt: Date.now() })
            }
          >
            查看报告
          </button>
        )}
        <button
          className={
            "btn " + (submitted && pending !== undefined ? "primary" : "soft")
          }
          disabled={index === quiz.questions.length - 1}
          onClick={() => visit(index + 1)}
        >
          下一题
          <ChevronRight size={15} />
        </button>
      </div>
    </article>
  );
}
