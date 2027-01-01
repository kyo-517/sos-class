import { useRef, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Lightbulb,
  SkipForward,
  ListOrdered,
  BookOpen,
} from "lucide-react";
import { PaperContent, PaperSolution } from "./PaperContent";
import { parsePaper, solutionSteps, worksheetAnswer } from "./paperFormat";
import type { QuizQuestion, QuizAnswer } from "./agent/types";
import { MathText } from "./MathFormula";

type Draft = { cells: string[]; notes: string; step: number; hint: boolean };

function readDraft(key: string): Draft {
  const saved = sessionStorage.getItem(key);
  if (saved)
    try {
      const d = JSON.parse(saved);
      if (
        Array.isArray(d.cells) &&
        typeof d.notes === "string" &&
        Number.isInteger(d.step)
      )
        return d;
    } catch {
      /* Fall back to an empty draft. */
    }
  return { cells: [], notes: "", step: 0, hint: false };
}

export function Worksheet({
  question,
  draftKey,
  submitted,
  onGrade,
  onSkip,
}: {
  question: QuizQuestion;
  draftKey: string;
  submitted?: QuizAnswer;
  onGrade: (correct: boolean, text: string) => void;
  onSkip?: () => void;
}) {
  const key = draftKey + ":sheet";
  const [draft, setDraft] = useState(() => readDraft(key));
  const steps = solutionSteps(question.answer).length;
  const visible = submitted ? steps : Math.min(steps, Math.max(0, draft.step));
  const solution = useRef<HTMLDivElement>(null);
  const buttons = useRef<HTMLDivElement>(null);
  function patch(change: Partial<Draft>) {
    const d = { ...draft, ...change };
    setDraft(d);
    sessionStorage.setItem(key, JSON.stringify(d));
  }
  function show(step: number, backToQuestion = false) {
    patch({ step });
    requestAnimationFrame(() => {
      if (backToQuestion)
        buttons.current
          ?.closest(".worksheet")
          ?.scrollIntoView({ block: "start" });
      else if (!step) buttons.current?.scrollIntoView({ block: "nearest" });
      else
        solution.current
          ?.querySelectorAll(".paperStep")
          [step > visible ? visible : 0]?.scrollIntoView({ block: "start" });
    });
  }
  function grade(correct: boolean) {
    onGrade(
      correct,
      worksheetAnswer(question.question, draft.cells, draft.notes),
    );
    sessionStorage.removeItem(key);
  }
  return (
    <div className="worksheet">
      <h2>{question.topic}</h2>
      <PaperContent
        text={question.question}
        draft={
          submitted
            ? undefined
            : {
                cells: draft.cells,
                edit: (index, value) => {
                  const cells = [...draft.cells];
                  cells[index] = value;
                  patch({ cells });
                },
              }
        }
      />
      {submitted ? (
        <div className="sheetRecorded" role="status">
          <h3>你的作答 · {submitted.feedback}</h3>
          <PaperContent text={submitted.text} />
        </div>
      ) : (
        <>
          <details className="sheetNotes" open={!!draft.notes || undefined}>
            <summary>
              <ChevronRight size={15} />
              补充作答或记录推导
            </summary>
            <textarea
              rows={3}
              className="quizAnswerInput"
              aria-label="补充作答或记录推导"
              value={draft.notes}
              onChange={(e) => patch({ notes: e.target.value })}
              placeholder="图可以画在纸上。这里可以写计算过程、代码或自己的思路。"
            />
          </details>
          {draft.hint && (
            <div className="quizHint">
              <Lightbulb size={16} />
              <MathText text={question.hint} />
            </div>
          )}
          <div className="quizButtons sheetControls" ref={buttons}>
            {!visible && (
              <button className="btn primary" onClick={() => show(1)}>
                <ListOrdered size={16} />
                分步看解法
              </button>
            )}
            {visible < steps && (
              <button className="btn soft" onClick={() => show(steps)}>
                <BookOpen size={15} />
                完整解析
              </button>
            )}
            {!!visible && (
              <button className="btn soft" onClick={() => show(0)}>
                收起解析
              </button>
            )}
            <button
              className="btn soft"
              aria-pressed={draft.hint}
              onClick={() => patch({ hint: !draft.hint })}
            >
              <Lightbulb size={15} />
              {draft.hint ? "收起提示" : "提示"}
            </button>
            {onSkip && (
              <button className="btn soft" onClick={onSkip}>
                <SkipForward size={15} />
                暂时跳过
              </button>
            )}
          </div>
        </>
      )}
      {!!visible && (
        <div className="sheetSolution" ref={solution}>
          <PaperSolution
            text={question.answer}
            limit={visible}
            compare={
              submitted
                ? undefined
                : {
                    cells: draft.cells,
                    sheets: parsePaper(question.question).filter(
                      (b) => b.kind === "table",
                    ),
                  }
            }
          />
          {visible < steps ? (
            <div className="quizButtons">
              <button className="btn primary" onClick={() => show(visible + 1)}>
                看下一步 · {visible + 1}/{steps}
                <ChevronDown size={15} />
              </button>
              <button className="btn soft" onClick={() => show(steps)}>
                展开剩余步骤
              </button>
            </div>
          ) : (
            <>
              <div className="sheetCheck">
                <h4>自己检查</h4>
                <MathText text={question.study?.rubric} />
              </div>
              {!submitted && (
                <div className="quizButtons">
                  <button className="btn primary" onClick={() => grade(true)}>
                    答对了
                  </button>
                  <button className="btn soft" onClick={() => grade(false)}>
                    还需复习
                  </button>
                  <button className="btn soft" onClick={() => show(0, true)}>
                    收起再练
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
