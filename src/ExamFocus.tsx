import { Check, Pencil, Play, Sparkles, Target, X } from "lucide-react";
import { useState } from "react";
import {
  activeExamSignals,
  examSignalStrengthLabel,
} from "./agent/exam-signals";
import { useStudy } from "./main";

const kindLabel = {
  question_type: "题型",
  candidate_question: "模拟题候选",
  candidate_topic: "重点候选",
  review_basis: "复习依据",
};

export function ExamFocus() {
  const a = useStudy();
  const [editing, setEditing] = useState("");
  const [draft, setDraft] = useState({ title: "", summary: "" });
  const [examDate, setExamDate] = useState(a.state.exam?.date || "");
  const [examNotes, setExamNotes] = useState(a.state.exam?.notes || "");
  const [savedOfficial, setSavedOfficial] = useState(false);
  const signals = activeExamSignals(a.state);
  const quiz = a.state.agent?.quiz;
  const setStatus = (id: string, status: "confirmed" | "dismissed") =>
    a.update((state) => ({
      ...state,
      agent: {
        ...state.agent,
        examSignals: state.agent?.examSignals && {
          ...state.agent.examSignals,
          signals: state.agent.examSignals.signals.map((signal) =>
            signal.id === id
              ? { ...signal, status, updatedAt: Date.now() }
              : signal,
          ),
          updatedAt: Date.now(),
        },
      },
    }));
  const editSignal = (id: string, title: string, summary: string) => {
    a.update((state) => ({
      ...state,
      agent: {
        ...state.agent,
        examSignals: state.agent?.examSignals && {
          ...state.agent.examSignals,
          signals: state.agent.examSignals.signals.map((signal) =>
            signal.id === id
              ? {
                  ...signal,
                  title: title.trim().slice(0, 48),
                  summary: summary.trim().slice(0, 260),
                  updatedAt: Date.now(),
                }
              : signal,
          ),
          updatedAt: Date.now(),
        },
      },
    }));
    setEditing("");
  };
  const startQuiz = () =>
    a.openPractice({
      view: 9,
      session: quiz?.id || "",
      index: quiz?.index || 0,
      setup: true,
    });
  return (
    <section className="examFocusPage">
      <section className="officialExamCard">
        <div className="officialExamHead">
          <div>
            <span className="eyebrow">官方输入 · 最高优先级</span>
            <h2>考试日期、范围与要求</h2>
            <p>
              这里由你填写；上传的考纲和复习要求也归入这一层。回答与复习计划优先遵循这里，再考虑往年题和课堂线索。
            </p>
          </div>
          <span className="officialBadge">官方范围</span>
        </div>
        <div className="officialExamFields">
          <label>
            考试日期
            <input
              type="date"
              value={examDate}
              onChange={(event) => {
                setExamDate(event.target.value);
                setSavedOfficial(false);
              }}
            />
          </label>
          <label>
            范围与复习要求
            <textarea
              rows={4}
              maxLength={2000}
              value={examNotes}
              placeholder="例如：第五章 §5–6 不考；正考不涉及第八章；优先练计算题……"
              onChange={(event) => {
                setExamNotes(event.target.value);
                setSavedOfficial(false);
              }}
            />
          </label>
          <div>
            <button
              className="btn primary"
              onClick={() => {
                a.update((state) => ({
                  ...state,
                  exam: {
                    ...state.exam,
                    date: examDate,
                    notes: examNotes.trim(),
                  },
                }));
                setSavedOfficial(true);
              }}
            >
              保存官方要求
            </button>
            {savedOfficial && (
              <small>已保存，会立即用于后续问答和复习计划。</small>
            )}
          </div>
        </div>
      </section>

      <div className="examFocusHero">
        <div>
          <span className="eyebrow">课堂考情线索 · 自动整理</span>
          <h2>老师提过的考试重点，会一直留在后续复习里</h2>
          <p>
            从带时间字幕中提取老师原话并保存。它们会参与复习排序和模拟出题，但优先级低于正式考纲、复习要求与往年真题。
          </p>
        </div>
        <Target size={34} />
      </div>

      <div className="examFocusStats">
        <div>
          <b>{signals.length}</b>
          <span>条有效线索</span>
        </div>
        <div>
          <b>{signals.filter((x) => x.strength === "explicit").length}</b>
          <span>老师明确提及</span>
        </div>
        <div>
          <b>{signals.filter((x) => x.strength === "likely").length}</b>
          <span>可能考查</span>
        </div>
        <div>
          <b>{signals.filter((x) => x.status === "confirmed").length}</b>
          <span>已确认保留</span>
        </div>
      </div>

      <div className="examFocusActions">
        <button
          className="btn primary"
          onClick={() => a.ask("回放里老师提过哪些考试重点？")}
        >
          <Sparkles size={16} />
          检索并整理考试重点
        </button>
        <button className="btn soft" onClick={startQuiz}>
          <Play size={16} />
          选择范围与题量
        </button>
        {quiz?.status === "answering" && (
          <button
            className="btn soft"
            onClick={() =>
              a.openPractice({ view: 9, session: quiz.id, index: quiz.index })
            }
          >
            进入模拟作答 · 第 {quiz.index + 1}/{quiz.questions.length} 题
          </button>
        )}
      </div>

      <div className="examFocusGuide">
        <b>怎么用</b>
        <span>
          <i>1</i> 点“检索并整理考试重点”，助手会补全输入，按 Enter 发送。
        </span>
        <span>
          <i>2</i> 点原回放核对上下文；确定有用就确认，误识别就忽略。
        </span>
        <span>
          <i>3</i> 按课件、章节或课堂重点组题，可随时切题、回看和补答。
        </span>
      </div>

      {quiz?.status === "answering" && quiz.questions[quiz.index] && (
        <section className="activeQuizCard">
          <div>
            <span className="eyebrow">模拟对答进行中</span>
            <small>
              第 {quiz.index + 1} / {quiz.questions.length} 题
            </small>
          </div>
          <h3>{quiz.questions[quiz.index].question}</h3>
          {!!quiz.questions[quiz.index].options?.length && (
            <ul>
              {quiz.questions[quiz.index].options!.map((option) => (
                <li key={option}>{option}</li>
              ))}
            </ul>
          )}
          <button
            className="btn primary"
            onClick={() =>
              a.openPractice({ view: 9, session: quiz.id, index: quiz.index })
            }
          >
            <Play size={15} />
            进入专用模拟作答
          </button>
          <small>提交回答、提示、跳过和退出都在专用页面完成</small>
        </section>
      )}

      <div className="examSignalList">
        {signals.map((signal) => (
          <article className="examFocusCard" key={signal.id}>
            <div className="examFocusCardHead">
              <div>
                <span className="signalKind">{kindLabel[signal.kind]}</span>
                <span className={"signalStrength " + signal.strength}>
                  {examSignalStrengthLabel(signal.strength)}
                </span>
                {signal.status === "confirmed" && (
                  <span className="signalConfirmed">
                    <Check size={12} /> 已确认
                  </span>
                )}
              </div>
              <div className="signalCardActions">
                <button
                  onClick={() => {
                    if (editing === signal.id) {
                      setEditing("");
                      return;
                    }
                    setEditing(signal.id);
                    setDraft({
                      title: signal.title,
                      summary: signal.summary,
                    });
                  }}
                >
                  <Pencil size={14} />
                  {editing === signal.id ? "取消编辑" : "编辑整理"}
                </button>
                <button onClick={() => setStatus(signal.id, "confirmed")}>
                  <Check size={14} /> 确认保留
                </button>
                <button onClick={() => setStatus(signal.id, "dismissed")}>
                  <X size={14} /> 忽略
                </button>
              </div>
            </div>
            {editing === signal.id ? (
              <div className="signalEditor">
                <label>
                  标题
                  <input
                    value={draft.title}
                    maxLength={48}
                    onChange={(event) =>
                      setDraft({ ...draft, title: event.target.value })
                    }
                  />
                </label>
                <label>
                  整理后的复习提示
                  <textarea
                    value={draft.summary}
                    maxLength={260}
                    rows={3}
                    onChange={(event) =>
                      setDraft({ ...draft, summary: event.target.value })
                    }
                  />
                </label>
                <button
                  className="btn primary"
                  disabled={!draft.title.trim() || !draft.summary.trim()}
                  onClick={() =>
                    editSignal(signal.id, draft.title, draft.summary)
                  }
                >
                  保存整理
                </button>
              </div>
            ) : (
              <>
                <h3>{signal.title}</h3>
                <p>{signal.summary}</p>
              </>
            )}
            {signal.evidence.map((evidence) => {
              const item = a.all.find((x) => x.key === evidence.key);
              return (
                <div
                  className="signalEvidence"
                  key={evidence.key + evidence.quote}
                >
                  <div className="evidenceSource">
                    <span>
                      {item ? item.d.name : "来源已移除"}
                      {evidence.time ? ` · ${evidence.time.slice(0, 8)}` : ""}
                    </span>
                    <button
                      disabled={!item}
                      onClick={() => item && a.open(item.d, item.i)}
                    >
                      打开回放原位置
                    </button>
                  </div>
                  <details>
                    <summary>
                      {evidence.paraphrase
                        ? "查看助手根据字幕整理的依据（非逐字）"
                        : "查看自动转写字幕原话"}
                    </summary>
                    <blockquote>
                      {evidence.paraphrase
                        ? evidence.quote
                        : "“" + evidence.quote + "”"}
                    </blockquote>
                  </details>
                </div>
              );
            })}
          </article>
        ))}
      </div>

      {!signals.length && (
        <div className="examFocusEmpty">
          <Target size={28} />
          <h3>还没有保存的考试重点</h3>
          <p>
            点击上方“检索并整理考试重点”。Agent
            会同时做关键词和向量检索，只保存字幕里明确的考试、题型或“说不定要考”等表述。
          </p>
        </div>
      )}
    </section>
  );
}
