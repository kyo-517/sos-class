import { useState } from "react";
import {
  BookOpen,
  ChevronRight,
  Files,
  NotebookText,
  Sparkles,
} from "lucide-react";
import { useStudy } from "./main";
import { MathText } from "./MathFormula";
import { CardConcepts, PracticeLinks } from "./PracticeLinks";
import { findExamples, solveQuiz, type QuizSupport } from "./quizStudy";
import { noteTitle } from "./StudyNote";
import { Pdf } from "./PdfPage";
import type { QuizQuestion } from "./agent/types";

export function QuizCompanion({
  task,
  support,
  folded,
}: {
  task: QuizQuestion;
  support?: QuizSupport;
  folded: boolean;
}) {
  const a = useStudy();
  const [preview, show] = useState("");
  if (!support)
    return <div className="quizSide">本题来源不在当前可用范围内。</div>;
  const { examples, sources, notes, concepts } = support;
  const ask = (question: string) => {
    if (a.reviewFocus?.quiz?.task === task)
      a.ask(undefined, { id: a.reviewFocus.id, question });
  };
  return (
    <div
      className="quizSide companion"
      role="complementary"
      aria-label="本题学习资料"
    >
      <div className="companionAsk">
        <h3>
          <Sparkles size={16} />
          本题助手
        </h3>
        <button onClick={() => ask(findExamples)}>找教材例题</button>
        <button onClick={() => ask(solveQuiz)}>分步解答</button>
        <button onClick={() => a.ask()}>
          追问这一题
          <ChevronRight size={14} />
        </button>
      </div>
      {!!examples.length && (
        <section>
          <h3>
            <BookOpen size={16} />
            教材对照
          </h3>
          {examples.map(({ page, title, why }) => (
            <div className="quizExample" key={page.key}>
              <b>
                <MathText text={title} />
              </b>
              <p>
                <MathText text={why} />
              </p>
              <div className="row wrap">
                <button onClick={() => a.jump(page)} title={page.d.name}>
                  打开{page.d.ext === "pdf" ? " PDF " : " "}第 {page.i + 1} 页
                  <ChevronRight size={14} />
                </button>
                {page.d.ext === "pdf" && (
                  <button
                    aria-expanded={preview === page.key}
                    onClick={() => show(preview === page.key ? "" : page.key)}
                  >
                    {preview === page.key ? "收起" : "同屏对照"}
                  </button>
                )}
              </div>
              {preview === page.key && (
                <div className="examplePreview">
                  <Pdf x={page} key={page.key} />
                </div>
              )}
            </div>
          ))}
        </section>
      )}
      {task.study ? (
        <>
          <CardConcepts
            links={{
              sources,
              related: [],
              concepts: concepts.map((node) => ({ title: node.title, node })),
            }}
          />
          {!!notes.length && (
            <section>
              <h3>
                <NotebookText size={16} />
                配套笔记
              </h3>
              {notes.map((x) => (
                <button
                  className="companionNote"
                  key={x.key}
                  onClick={() => a.jump(x)}
                >
                  <span>
                    <MathText text={noteTitle(x.d, x.i, a.state)} />
                    <small>{x.d.name}</small>
                  </span>
                  <ChevronRight size={15} />
                </button>
              ))}
            </section>
          )}
          <section className="paperSources">
            <h3>
              <Files size={16} />
              本题出处
            </h3>
            {sources.map((x, i) => (
              <button key={i} title={x.d.name} onClick={() => a.jump(x)}>
                {i ? "解答" : "试题"} · 第 {x.i + 1}{" "}
                {x.d.ext === "md" ? "节" : "页"}
                <ChevronRight size={14} />
              </button>
            ))}
          </section>
        </>
      ) : (
        <PracticeLinks task={task} folded={folded} />
      )}
    </div>
  );
}
