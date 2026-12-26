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
  Lightbulb,
  Play,
  RotateCcw,
  Send,
  SkipForward,
  X,
} from "lucide-react";
import { answerQuiz, buildQuiz } from "./agent/tutor";
import { useStudy } from "./main";

const typeLabel = {
  choice: "选择题",
  true_false: "判断题",
  short: "简答题",
  calculation: "计算题",
};

function feedbackOnly(reply: string) {
  const cut = reply.indexOf("\n\n---\n\n");
  return cut >= 0 ? reply.slice(0, cut) : reply;
}

export function QuizView() {
  const a = useStudy(),
    saved = a.practiceStart,
    nodeId = saved?.view === 9 ? saved.nodeId : undefined,
    node = nodeId
      ? a.state.agent?.knowledge?.nodes.find((x) => x.id === nodeId)
      : undefined,
    quiz = nodeId ? a.state.agent?.nodeQuizzes?.[nodeId] : a.state.agent?.quiz,
    question =
      quiz?.status === "answering" ? quiz.questions[quiz.index] : undefined,
    initial =
      saved?.view === 9 &&
      saved.session === quiz?.id &&
      saved.index === quiz.index
        ? saved
        : undefined,
    [answer, setAnswer] = useState(initial?.answer ?? ""),
    [feedback, setFeedback] = useState(initial?.feedback ?? ""),
    [hint, setHint] = useState(initial?.hint ?? "");
  useLayoutEffect(() => {
    if (quiz)
      a.practice.current = {
        view: 9,
        nodeId,
        session: quiz.id,
        index: quiz.index,
        answer,
        feedback,
        hint,
      };
  });
  const multiple =
    question?.type === "choice" &&
    new Set(question.answer.match(/[A-H]/g) || []).size > 1;
  function start(count = 5) {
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
    } else {
      const next = buildQuiz(a.all, a.state, { count });
      a.update((state) => ({
        ...state,
        agent: { ...state.agent, quiz: next },
      }));
    }
    setAnswer("");
    setFeedback("");
    setHint("");
  }
  function apply(reply: string) {
    const result = answerQuiz(quiz!, reply);
    if (result.session === quiz) {
      setHint(result.reply);
      return;
    }
    a.update((state) =>
      nodeId
        ? commitNodeQuiz(state, nodeId, result.session)
        : {
            ...state,
            agent: { ...state.agent, quiz: result.session },
          },
    );
    setFeedback(result.finished ? result.reply : feedbackOnly(result.reply));
    setHint("");
    setAnswer("");
  }
  function submit() {
    if (!quiz || !answer.trim()) return;
    apply(answer);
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
  const mark = node && a.state.agent?.knowledgeProgress?.[node.id];
  const sessionHeader = node && quiz && (
    <div className="nodeSession" aria-live="polite">
      <div>
        <b>专项练习 · {node.title}</b>
        <strong>{mastery(mark)}</strong>
        <small>
          {quiz.answers.length > 0 && (
            <>
              本轮答对 {quiz.answers.filter((row) => row.correct).length}/
              {quiz.answers.length} 题 ·{" "}
            </>
          )}
          答对提升一级，达到两级即已掌握。答错或跳过后 10 分钟再练。
        </small>
      </div>
      <button className="btn soft" onClick={a.back}>
        返回知识图谱
      </button>
    </div>
  );
  if (!quiz)
    return (
      <section className="quizLanding">
        <div className="quizLandingIcon">
          <Play size={28} />
        </div>
        <span className="eyebrow">专用模拟作答</span>
        <h2>不看答案，先独立作答</h2>
        <p>
          优先使用你在“考试重点”中保存的课堂线索出题，再结合当前课件和错题。
          本页即时判分，不调用右侧助手。
        </p>
        <div className="row wrap quizStartButtons">
          <button className="btn primary" onClick={() => start(5)}>
            生成5道模拟题
          </button>
          <button className="btn soft" onClick={() => start(3)}>
            快速练3道
          </button>
          <button className="btn soft" onClick={() => start(8)}>
            强化练8道
          </button>
        </div>
      </section>
    );

  if (!quiz.questions.length)
    return (
      <section className="quizLanding">
        <h2>暂无可用的模拟题</h2>
        <p>
          没有找到足够可靠且互不重复的题目。可在课件中编辑自测题，或从知识图谱的闪卡页补充进阶题。
        </p>
        <div className="row wrap quizStartButtons">
          <button className="btn soft" onClick={() => a.go(3)}>
            查看知识图谱
          </button>
          <button className="btn primary" onClick={() => start()}>
            重新组题
          </button>
        </div>
      </section>
    );
  if (quiz.status === "finished" && !question)
    return (
      <>
        {sessionHeader}
        <section className="quizFinished">
          <div className="quizFinishedHead">
            <div>
              <span className="eyebrow">本轮报告</span>
              <h2>模拟作答完成</h2>
            </div>
            <button
              className="btn primary"
              onClick={() => start(quiz.questions.length)}
            >
              <RotateCcw size={15} /> {node ? "再练本知识点" : "再生成一组"}
            </button>
          </div>
          <div className="quizResultList">
            {quiz.questions.map((item, index) => {
              const row = quiz.answers.find((x) => x.questionId === item.id);
              const percent = Math.round((row?.score || 0) * 100);
              return (
                <article
                  key={item.id}
                  className={row?.correct ? "correct" : "wrong"}
                >
                  <div className="row between">
                    <small>
                      第 {index + 1} 题 · {typeLabel[item.type]}
                      {item.angle && " · " + item.angle}
                    </small>
                    <b>
                      {!row ? "未作答" : row.skipped ? "已跳过" : percent + "%"}
                    </b>
                  </div>
                  <h3>
                    <MathText text={item.question} />
                  </h3>
                  <p>
                    <b>你的作答：</b>
                    <MathText text={row?.text || "未作答"} />
                  </p>
                  {row && <p>{row.feedback}</p>}
                  {!row?.correct && (
                    <div className="quizReferenceAnswer">
                      <b>参考作答</b>
                      <p>
                        <MathText text={item.answer} />
                      </p>
                    </div>
                  )}
                  <PracticeLinks task={item} folded={!!row?.correct} />
                </article>
              );
            })}
          </div>
        </section>
      </>
    );

  if (!question) return null;
  const options =
    question.options ||
    (question.type === "true_false" ? ["正确", "错误"] : []);
  function choose(option: string) {
    const letter = option.match(/^[A-H]/)?.[0] || option;
    if (!multiple) {
      setAnswer(letter);
      return;
    }
    const chosen = new Set(answer.match(/[A-H]/g) || []);
    if (chosen.has(letter)) chosen.delete(letter);
    else chosen.add(letter);
    setAnswer([...chosen].sort().join(""));
  }
  return (
    <>
      {sessionHeader}
      <section className="quizWorkspace">
        <header className="quizProgressHead">
          <div>
            <span>
              第 {quiz.index + 1} / {quiz.questions.length} 题
            </span>
            <progress value={quiz.index} max={quiz.questions.length} />
          </div>
          <button className="quizExit" onClick={() => apply("退出模拟")}>
            <X size={14} /> 退出模拟
          </button>
        </header>

        {feedback && quiz.index > 0 && (
          <div className="quizFeedback">
            <b>
              第 {quiz.index} 题反馈 · {quiz.questions[quiz.index - 1].topic}
            </b>
            <p>
              <MathText text={feedback.replaceAll("**", "")} />
            </p>
            <PracticeLinks folded task={quiz.questions[quiz.index - 1]} />
          </div>
        )}
        <article className="quizQuestionCard">
          <div className="row between wrap">
            <span className="quizType">
              {typeLabel[question.type]}
              {question.angle && " · " + question.angle}
            </span>
          </div>
          <h2>
            <MathText text={question.question} />
          </h2>
          {!!options.length && (
            <div className="quizOptions">
              {options.map((option) => {
                const key = option.match(/^[A-H]/)?.[0] || option;
                const selected = answer.includes(key);
                return (
                  <button
                    key={option}
                    className={selected ? "selected" : ""}
                    onClick={() => choose(option)}
                  >
                    <i>{selected ? <Check size={14} /> : null}</i>
                    <span>{option}</span>
                  </button>
                );
              })}
            </div>
          )}
          {!options.length && (
            <textarea
              className="quizAnswerInput"
              value={answer}
              onChange={(event) => setAnswer(event.target.value)}
              onKeyDown={(event) => {
                if (
                  event.key === "Enter" &&
                  (event.metaKey || event.ctrlKey) &&
                  !event.nativeEvent.isComposing
                ) {
                  event.preventDefault();
                  submit();
                }
              }}
              placeholder="在这里直接输入你的回答…"
              rows={6}
            />
          )}
          {hint && (
            <div className="quizHint">
              <Lightbulb size={16} /> <span>{hint.replace(/^提示：/, "")}</span>
            </div>
          )}
          <div className="quizButtons">
            <button
              className="btn primary"
              disabled={!answer.trim()}
              onClick={submit}
            >
              <Send size={15} /> 提交回答
            </button>
            <button
              className="btn soft"
              onClick={() => {
                const result = answerQuiz(quiz, "提示");
                setHint(result.reply);
              }}
            >
              <Lightbulb size={15} /> 提示
            </button>
            <button className="btn soft" onClick={() => apply("跳过")}>
              <SkipForward size={15} /> 跳过并看答案
            </button>
          </div>
          <small className="quizShortcut">
            直接输入后点“提交回答”，或按 ⌘/Ctrl + Enter。判分只在本机完成。
          </small>
        </article>

        <div className="quizSide">
          <h3>本题回看</h3>
          <PracticeLinks folded key={question.id} task={question} />
          <div className="quizHowTo">
            <b>作答方式</b>
            <p>答案可直接写在左侧。</p>
            <p>“提示”只给方向，不进入下一题。</p>
            <p>“跳过”会显示参考作答并前进。</p>
            <p>“退出模拟”结束本轮并保留记录。</p>
          </div>
        </div>
      </section>
    </>
  );
}
