import {
  commitNodeQuiz,
  mastery,
  nodeQuestions,
  nodeResources,
  startNodeQuiz,
} from "./nodeStudy";
import { PracticeLinks } from "./PracticeLinks";
import { copyMathSelection, MathText } from "./MathFormula";
import { useLayoutEffect, useState, useMemo } from "react";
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
import { answerQuiz, buildQuiz, quizSession } from "./agent/tutor";
import { scopeLabel, availableQuizSource } from "./agent/quizScope";
import {
  deferQuestion,
  nextPending,
  quizStatus,
  visitQuestion,
} from "./agent/quizNavigation";
import type { QuizSession } from "./agent/types";
import { useStudy } from "./main";
import { QuizSetup } from "./QuizSetup";
import { quizSupport, quizFocus, savePaper } from "./quizStudy";
import { QuizCompanion } from "./QuizCompanion";
import { PaperContent, PaperSolution } from "./PaperContent";
import { solutionSteps } from "./paperFormat";
import { Worksheet } from "./Worksheet";
import { PaperImport } from "./PaperImport";
import "./quiz.css";

const typeLabel = {
  choice: "选择题",
  true_false: "判断题",
  short: "简答题",
  calculation: "计算题",
};

function label(quiz: QuizSession, index: number) {
  return quiz.questions[index]?.study?.label || String(index + 1);
}

export function QuizView() {
  const a = useStudy();
  const saved = a.practiceStart?.view === 9 ? a.practiceStart : undefined;
  const papers = a.state.agent?.papers || [];
  if (saved?.nodeId) return <Practice />;
  return (
    <PaperPicker
      key={saved?.paperId || (saved ? "general" : "home")}
      papers={papers}
    />
  );
}

function PaperPicker({ papers }: { papers: QuizSession[] }) {
  const a = useStudy();
  const saved = a.practiceStart?.view === 9 ? a.practiceStart : undefined;
  const key = "quiz-paper:" + a.id;
  const first = papers[0]?.paper?.id || "";
  const [picked, select] = useState(() => {
    const id = saved
      ? saved.paperId || ""
      : (location.hash.match(/^#quiz\/([\w-]+)$/)?.[1] ??
        localStorage.getItem(key) ??
        first);
    return id && !papers.some((p) => p.paper?.id === id) ? first : id;
  });
  const [lastPaper, remember] = useState(picked || first);
  const paper = papers.find((p) => p.paper?.id === picked);
  useLayoutEffect(() => {
    const url = new URL(location.href);
    url.hash = paper ? "quiz/" + paper.paper!.id : "quiz";
    window.history.replaceState(null, "", url);
  }, [paper?.paper?.id]);
  function choose(id: string) {
    if (id) remember(id);
    localStorage.setItem(key, id);
    select(id);
    window.scrollTo(0, 0);
  }
  return (
    <>
      <div className="paperPicker">
        {!!papers.length && (
          <div className="scopeTabs">
            <button aria-pressed={!!paper} onClick={() => choose(lastPaper)}>
              试卷对照
            </button>
            <button aria-pressed={!paper} onClick={() => choose("")}>
              自由组题
            </button>
          </div>
        )}
        {paper && (
          <select
            aria-label="选择试卷"
            value={picked}
            onChange={(e) => choose(e.target.value)}
          >
            {papers.map((p) => (
              <option key={p.id} value={p.paper!.id}>
                {p.paper!.title}　{p.answers.filter((a) => !a.skipped).length}/
                {p.questions.length}
              </option>
            ))}
          </select>
        )}
        <PaperImport onLoad={choose} />
      </div>
      <Practice key={paper?.id || "ordinary"} paper={paper} />
    </>
  );
}

function Practice({ paper }: { paper?: QuizSession }) {
  const a = useStudy(),
    saved = a.practiceStart;
  const nodeId = saved?.view === 9 ? saved.nodeId : undefined;
  const node = nodeId
    ? a.state.agent?.knowledge?.nodes.find((x) => x.id === nodeId)
    : undefined;
  const quiz = nodeId
    ? a.state.agent?.nodeQuizzes?.[nodeId]
    : paper || a.state.agent?.quiz;
  const restored =
    saved?.view === 9 && saved.session === (quiz?.id || "") ? saved : undefined;
  const [setup, configure] = useState(!!restored?.setup);
  useLayoutEffect(() => {
    if (quiz && !setup && quiz.questions.length)
      a.practice.current = {
        view: 9,
        paperId: paper?.paper?.id,
        nodeId,
        session: quiz.id,
        index: quiz.index,
        setup,
      };
  });
  function save(next: QuizSession, graded = false) {
    a.update((s) => {
      if (paper) return savePaper(s, paper, next);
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
    if (paper?.paper) {
      if (!confirm("重新作答将清空本卷的本轮作答，保留错题历史。继续吗？"))
        return;
      const fresh = quizSession(paper.questions);
      save({
        ...fresh,
        id: "paper-" + paper.paper.id + "-" + fresh.id,
        paper: paper.paper,
      });
    } else if (node) {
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
  const change = !paper && !node && (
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
  const title =
    paper?.paper?.title || (node ? node.title : scopeLabel(quiz.options));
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
  if (quiz.status === "finished") {
    const allowed = new Set(
      a.all.filter((x) => availableQuizSource(x, a.state)).map((x) => x.key),
    );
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
                {paper
                  ? "重做本卷"
                  : node
                    ? "再练本知识点"
                    : quiz.questions.some((q) => q.quote)
                      ? "重新组题"
                      : "同范围换一组"}
              </button>
            </div>
          </div>
          <div className="quizResultList">
            {quiz.questions.map((item, i) => {
              if (item.study && item.refs.some((k) => !allowed.has(k)))
                return (
                  <article key={item.id}>
                    第 {item.study.label} 题 · 来源不可用
                  </article>
                );
              const row = quiz.answers.find((x) => x.questionId === item.id);
              const answered = row && !row.skipped;
              const guided =
                item.study && solutionSteps(item.answer).length > 0;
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
                      第 {label(quiz, i)} 题 ·{" "}
                      {item.study
                        ? item.study.points + " 分"
                        : typeLabel[item.type]}{" "}
                      · {quizStatus(quiz, i)}
                    </small>
                    <button className="btn soft" onClick={() => visit(i)}>
                      {answered ? "回看本题" : "去补答"}
                      <ChevronRight size={14} />
                    </button>
                  </div>
                  {guided ? (
                    <>
                      <h3>{item.topic}</h3>
                      <PaperContent text={item.question} />
                    </>
                  ) : (
                    <h3>
                      <MathText text={item.question} />
                    </h3>
                  )}
                  {answered && (
                    <>
                      <b>你的作答　</b>
                      {guided ? (
                        <PaperContent text={row.text} />
                      ) : (
                        <MathText text={row.text} />
                      )}
                      <p>{row.feedback}</p>
                    </>
                  )}
                  <details
                    className="quizReferenceAnswer"
                    open={!!answered && !row.correct}
                  >
                    <summary>参考答案</summary>
                    {guided ? (
                      <PaperSolution text={item.answer} />
                    ) : (
                      <p>
                        <MathText text={item.answer} />
                      </p>
                    )}
                    {item.study && (
                      <small className="paperRubric">{item.study.rubric}</small>
                    )}
                  </details>
                  {item.study ? (
                    <small>
                      {item.topic} · 点击上方题目按钮查看教材与知识点
                    </small>
                  ) : (
                    <PracticeLinks task={item} folded />
                  )}
                </article>
              );
            })}
          </div>
        </section>
      </>
    );
  }
  const index = quiz.index;
  return (
    <>
      {nodeHeader}
      <div className="quizFrame" onCopy={copyMathSelection}>
        <section className={"quizWorkspace" + (paper ? " paperWorkspace" : "")}>
          <div className="quizToolbar">
            {quiz.options?.count && quiz.options.count > total && (
              <small>
                本轮请求 {quiz.options.count} 题，范围内核对去重后保留 {total}{" "}
                题。
              </small>
            )}
            <div className="quizTop">
              <div className="quizSummary">
                <b title={title}>
                  {paper
                    ? paper.questions.reduce(
                        (n, x) => n + (x.study?.points || 0),
                        0,
                      ) + " 分"
                    : title}
                </b>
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
                    title={q.study ? q.topic + " · " + status : status}
                    aria-label={`第 ${label(quiz, i)} 题，${status}`}
                    onClick={() => visit(i)}
                  >
                    {label(quiz, i)}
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
  const [comparing, compare] = useState(
    () => !!sessionStorage.getItem(draftKey + ":compare"),
  );
  const support = useMemo(
    () => quizSupport(a.all, a.state, question),
    [
      a.all,
      a.state.exam,
      a.state.agent?.knowledge,
      a.state.agent?.papers,
      question,
    ],
  );
  useLayoutEffect(() => {
    a.setReviewFocus(support ? quizFocus(quiz, support) : undefined);
    return () => a.setReviewFocus(undefined);
  }, [quiz, support]);
  if (question.study && !support)
    return (
      <article className="quizQuestionCard">
        题面或解答来源不可用，请检查本卷资料与复习范围。
      </article>
    );
  function toggleAnswer() {
    sessionStorage.setItem(draftKey + ":compare", comparing ? "" : "1");
    compare(!comparing);
  }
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
  function submit(assessment?: boolean, response = answer) {
    if (submitted || (!answer.trim() && !question.selfAssess)) return;
    if (question.selfAssess && assessment === undefined) {
      if (!comparing) toggleAnswer();
      return;
    }
    const grade =
      assessment === undefined
        ? undefined
        : {
            score: Number(assessment),
            correct: assessment,
            feedback: assessment
              ? "自评答对了。"
              : "自评还需复习，已记入错题。",
          };
    const result = answerQuiz(
      quiz,
      response.trim() || "已在纸上或口头作答",
      Date.now(),
      grade,
      true,
    );
    if (result.session === quiz) {
      setHint(true);
      return;
    }
    save(result.session, true);
    sessionStorage.removeItem(draftKey);
    sessionStorage.removeItem(draftKey + ":hint");
    sessionStorage.removeItem(draftKey + ":compare");
  }
  return (
    <>
      <article className="quizQuestionCard">
        <div className="row between wrap">
          <span className="quizType">
            {question.study
              ? question.study.origin + " · " + question.study.points + " 分"
              : multiple
                ? "多选题"
                : typeLabel[question.type]}
            {question.angle && " · " + question.angle}
          </span>
          <small>
            {question.study
              ? "第 " + question.study.label + " 题"
              : "第 " +
                (index + 1) +
                " / " +
                quiz.questions.length +
                " 题"}{" "}
            · {quizStatus(quiz, index)}
          </small>
        </div>
        {question.study &&
        question.selfAssess &&
        solutionSteps(question.answer).length > 0 ? (
          <Worksheet
            question={question}
            draftKey={draftKey}
            submitted={submitted}
            onGrade={submit}
            onSkip={skipped ? undefined : () => save(deferQuestion(quiz))}
          />
        ) : (
          <>
            <h2 className={question.study ? "paperPrompt" : undefined}>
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
                {question.study && (
                  <small className="paperRubric">
                    评分建议　{question.study.rubric}
                  </small>
                )}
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
                    placeholder={
                      question.selfAssess
                        ? "可在纸上推导或在这里作答，然后对照参考答案自评。"
                        : "在这里输入你的回答，切题时会保留草稿…"
                    }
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
                    disabled={!question.selfAssess && !answer.trim()}
                    onClick={() =>
                      question.selfAssess ? toggleAnswer() : submit()
                    }
                  >
                    <Send size={15} />
                    {question.selfAssess
                      ? comparing
                        ? "收起参考答案"
                        : "对照答案自评"
                      : skipped
                        ? "提交补答"
                        : "提交回答"}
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
                {question.selfAssess ? (
                  comparing && (
                    <div className="quizFeedback">
                      <strong>参考答案</strong>
                      <p>
                        <MathText text={question.answer} />
                      </p>
                      {question.study && (
                        <small className="paperRubric">
                          评分建议　{question.study.rubric}
                        </small>
                      )}
                      <small>
                        检查适用条件、关键步骤与结论。使用其他正确解法也可以判对。
                      </small>
                      <div className="quizButtons">
                        <button
                          className="btn primary"
                          onClick={() => submit(true)}
                        >
                          答对了
                        </button>
                        <button
                          className="btn soft"
                          onClick={() => submit(false)}
                        >
                          还需复习
                        </button>
                      </div>
                    </div>
                  )
                ) : (
                  <details className="quizReferenceAnswer">
                    <summary>查看参考答案</summary>
                    <p>
                      <MathText text={question.answer} />
                    </p>
                  </details>
                )}
              </>
            )}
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
                去第 {label(quiz, pending)} 题补答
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
      <QuizCompanion
        task={question}
        support={support}
        folded={
          !submitted &&
          (question.angle === "概念辨认" ||
            (question.answer.length >= 2 &&
              question.topic.includes(question.answer)))
        }
      />
    </>
  );
}
