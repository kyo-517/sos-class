import { backfill, sourceChecks, priorMessages, type Branch } from "./context";
import { frameworkRevision } from "./agent/framework";
import {
  buildKnowledgeGraph,
  enhanceKnowledgeGraph,
  knowledgeRevision,
} from "./agent/knowledge";
import {
  classifyIntent,
  ensureFramework,
  personalPrompt,
  runDirectAgent,
} from "./agent/run";
import {
  activeExamSignals,
  examSignalPrompt,
  examSignalProbes,
  examSignalReply,
  extractExamSignalsWithModel,
  extractExamSignals,
  extractSignalsFromAnswer,
  isExamSignalQuery,
  mergeExamSignals,
} from "./agent/exam-signals";
import { answerQuiz, gradeQuizWithModel, isQuizResponse } from "./agent/tutor";
import type { AgentIntent, AgentRun, AgentStep } from "./agent/types";
import { semesterAction, summary, supportedCourse } from "./Semester";
import { semantic, type Match } from "./hybrid";
import { getLearningMemory } from "./agent/memory";
import { prepareTurn, thread } from "./conversation";
import { stamp, readTime, replayLink } from "./replay";
import { STUDIO } from "./Studio";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUp,
  Copy,
  Settings,
  Sparkles,
  X,
  Plus,
  PanelRightClose,
} from "lucide-react";
import { useStudy } from "./main";
import { api, type Item, type Message } from "./core";
import {
  addContextBlocks,
  refineContext,
  goalItems,
  localResult,
  role,
  isScope,
} from "./exam";
import katex from "katex";
import "katex/dist/katex.min.css";

function Answer({
  text,
  refs,
  open,
}: {
  text: string;
  refs: (Item | undefined)[];
  open: (x: Item) => void;
}) {
  return (
    <>
      {text
        .split(
          /(\$\$[\s\S]+?\$\$|\$[^$\n]+\$|\\\[[\s\S]*?\\\]|\\\(.+?\\\)|\*\*[^*]+\*\*)/g,
        )
        .map((v, i) => {
          if (!(i % 2))
            return (
              <span key={i}>
                {v.split(/(\[\d{1,2}\])/g).map((part, j) => {
                  const r = j % 2 ? refs[Number(part.slice(1, -1)) - 1] : null;
                  return r ? (
                    <button
                      className="inlineRef"
                      key={j}
                      title={
                        r.d.name +
                        " · " +
                        (r.stamp || "第 " + (r.i + 1) + " 页")
                      }
                      onClick={() => open(r)}
                    >
                      {part}
                    </button>
                  ) : (
                    part
                  );
                })}
              </span>
            );
          if (v.startsWith("**"))
            return <strong key={i}>{v.slice(2, -2)}</strong>;
          const block = v.startsWith("$$") || v.startsWith("\\[");
          const n = block || v.startsWith("\\") ? 2 : 1;
          try {
            return (
              <span
                key={i}
                dangerouslySetInnerHTML={{
                  __html: katex.renderToString(v.slice(n, -n), {
                    displayMode: block,
                    trust: false,
                    maxSize: 10,
                    maxExpand: 500,
                    throwOnError: true,
                  }),
                }}
              />
            );
          } catch {
            return v;
          }
        })}
    </>
  );
}

function SourceTree({
  rows,
  refs,
  open,
}: {
  rows: Branch[];
  refs: (Item | undefined)[];
  open: (x: Item) => void;
}) {
  const groups: { root: Branch; children: Branch[] }[] = [];
  for (const row of rows) {
    if (!row.depth || !groups.length) groups.push({ root: row, children: [] });
    else groups.at(-1)!.children.push(row);
  }
  function link(r: Branch) {
    const dest = refs.find((x) => x?.key === r.key);
    return (
      <button
        className={r.excluded ? "outside" : ""}
        disabled={!dest}
        onClick={() => dest && open(dest)}
      >
        <span>
          {r.title}
          {r.excluded && <small> · 正考范围外</small>}
        </span>
        <small>{dest ? "p. " + (dest.i + 1) : "已移除"}</small>
      </button>
    );
  }
  return (
    <section className="sourceTree" aria-label="可跳转的章节导图">
      <b>章节导图</b>
      {groups.map(({ root, children }, i) => (
        <details key={i} open={groups.length <= 2 || i === 0}>
          <summary>
            {root.title}
            {root.excluded ? " · 正考范围外" : ""}
          </summary>
          <div>
            {root.detail && <small>{root.detail}</small>}
            {link({ ...root, title: "打开本章" })}
            {children.map((r, j) => (
              <div key={j}>{link(r)}</div>
            ))}
          </div>
        </details>
      ))}
    </section>
  );
}
function AgentTrace({ run }: { run: AgentRun }) {
  const total = run.steps.reduce((n, step) => n + step.ms, 0);
  return (
    <details className="agentTrace">
      <summary>
        <span>Agent · {run.label}</span>
        <small>
          {run.steps.length} 步 · {total} ms
        </small>
      </summary>
      <ol>
        {run.steps.map((step, i) => (
          <li key={step.tool + i}>
            <span>{step.label}</span>
            <small>
              {step.detail}
              {step.detail ? " · " : ""}
              {step.ms} ms
            </small>
          </li>
        ))}
      </ol>
    </details>
  );
}
function Response({ m }: { m: Message }) {
  const a = useStudy();
  const refs = (m.refs || []).map((k) => a.all.find((x) => x.key === k));
  const home = refs.find((r) => r && !isScope(role(r.d, a.state))) || refs[0];
  const recording =
    refs.find(
      (r) =>
        r &&
        (r.d.track || r.d.recording || r.d.room) &&
        m.times?.[r.key] != null,
    ) ||
    refs.find(
      (r) =>
        r?.track ||
        r?.d.recording ||
        r?.d.room ||
        r?.d.track ||
        r?.moments?.length,
    );
  const full =
    m.fullReplay && home && replayLink(home.d.room, m.times?.[home.key] ?? 0);
  const saved = home?.m.note?.includes(m.text);
  function closeMobile() {
    if (matchMedia("(max-width: 999px)").matches) a.closeAssistant();
  }
  function open(r: Item) {
    a.jump(r, m.times?.[r.key]);
    closeMobile();
  }
  function listen(r: Item) {
    if (r.d.recording || r.d.room) return open(r);
    const cue = r.moments?.[0];
    const track = cue?.track || r.track || r.d.track;
    const time =
      m.times?.[r.key] ?? cue?.time ?? r.atMs ?? readTime(r.stamp || "0");
    if (track) {
      a.studio({
        tab: "原声",
        track,
        time,
        back: a.view === 6 ? a.active.key : undefined,
      });
      closeMobile();
    }
  }
  return (
    <>
      {m.agent && <AgentTrace run={m.agent} />}
      {m.retrieval ? (
        <small className="retrieved">
          {m.local ? "本机 · " : ""}
          {m.retrieval}
        </small>
      ) : (
        m.local && <small>本地检索 · 资料摘录</small>
      )}
      <Answer text={m.text} refs={refs} open={open} />
      {m.fullReplay && (
        <a
          className="btn soft"
          target="_blank"
          rel="noreferrer"
          href={full || "https://look.tongji.edu.cn/"}
        >
          {full ? "打开完整回放" : "打开同济回放平台"}
        </a>
      )}
      {!!m.outline?.length && (
        <SourceTree rows={m.outline} refs={refs} open={open} />
      )}
      {!!refs.length && (
        <>
          <div className="replyActions">
            {recording &&
              (a.space?.studio ||
                recording.d.recording ||
                recording.d.room) && (
                <button onClick={() => listen(recording)}>
                  {recording.d.room ? "查看讲解" : "回听原声"}
                  {m.times?.[recording.key] != null
                    ? " " + stamp(m.times[recording.key]).slice(0, 8)
                    : ""}
                </button>
              )}
            {home && (
              <button
                disabled={saved}
                title={
                  home.d.name +
                  " · " +
                  (home.stamp || "第 " + (home.i + 1) + " 页")
                }
                onClick={() =>
                  a.mark(home.key, {
                    note: [home.m.note, m.text].filter(Boolean).join("\n\n"),
                  })
                }
              >
                {saved ? "已存入笔记" : "存入笔记"}
              </button>
            )}
            {home && (
              <button onClick={() => open(home)}>
                {home.d.ext === "quiz" ? "去自测" : "查看出处"}
              </button>
            )}
          </div>
          <details className="sources">
            <summary>参考资料 · {refs.length} 处</summary>
            {refs.map((r, j) =>
              r ? (
                <button key={j} onClick={() => open(r)}>
                  [{j + 1}] {r.d.name} ·{" "}
                  {m.times?.[r.key] != null
                    ? stamp(m.times[r.key]).slice(0, 8)
                    : r.stamp || "第 " + (r.i + 1) + " 页"}
                </button>
              ) : (
                <small key={j}>[{j + 1}] 原资料已移除</small>
              ),
            )}
          </details>
        </>
      )}
    </>
  );
}
export function Assistant() {
  const a = useStudy(),
    [q, set] = useState(""),
    [busy, wait] = useState(""),
    [note, tell] = useState(""),
    [rewrite, expand] = useState(false),
    [remember, rememberChange] = useState(
      () => localStorage.getItem("context-" + a.id) !== "off",
    ),
    [offline, local] = useState(
      () => localStorage.getItem("sos-assistant-mode") !== "cloud",
    );
  const [resetAt, setResetAt] = useState<Message>();
  const cueCache = useRef<{ answer: Message; hits: Match[] } | undefined>(
    undefined,
  );
  const history = a.state.chat,
    x = a.view === 6 || a.view === STUDIO ? a.active : undefined,
    cloud = a.config.model && !offline;
  const last = history.at(-1);
  const useHistory = remember && !!last && resetAt !== last;
  const topic = useMemo(
    () => (useHistory && cloud ? thread(a.all, a.state) : undefined),
    [useHistory, cloud, a.all, a.state],
  );
  const scroll = useRef<HTMLDivElement>(null),
    input = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (a.drawer) {
      input.current?.focus({ preventScroll: true });
      if (a.drawer.q) set(a.drawer.q);
    }
  }, [a.drawer]);
  useEffect(() => {
    if (scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight;
  }, [history.length, busy, !!a.drawer]);
  const docsRevision = useMemo(
    () => (a.docs.length ? frameworkRevision(a.docs, a.state) : "empty"),
    [a.docs, a.state.exam],
  );
  const prepared = useRef("");
  useEffect(() => {
    if (a.loading || docsRevision === "empty") return;
    if (a.state.agent?.framework?.revision === docsRevision) return;
    const key = a.id + ":" + docsRevision;
    if (prepared.current === key) return;
    prepared.current = key;
    const ready = ensureFramework(a.all, a.state);
    if (ready.state !== a.state)
      a.update((state) => ({
        ...state,
        agent: { ...state.agent, framework: ready.framework },
      }));
  }, [a.id, a.loading, docsRevision]);
  const knowledgeRev = useMemo(
    () => (a.all.length ? knowledgeRevision(a.all) : "empty"),
    [a.all],
  );
  const preparedKnowledge = useRef("");
  useEffect(() => {
    if (a.loading || knowledgeRev === "empty") return;
    const mode =
      localStorage.getItem("agent-build-" + a.id) ??
      (a.docs.some((d) => d.compact && d.subtitled && !d.preview)
        ? "local"
        : null);
    if (!["local", "ai"].includes(mode || "")) return;
    if (a.state.agent?.knowledge?.revision === knowledgeRev) return;
    const key = [a.id, knowledgeRev, mode].join(":");
    if (preparedKnowledge.current === key) return;
    preparedKnowledge.current = key;
    const local = buildKnowledgeGraph(a.all, a.state);
    a.update((state) => ({
      ...state,
      agent: { ...state.agent, knowledge: local },
    }));
    if (mode === "ai" && a.config.model)
      void enhanceKnowledgeGraph(
        local,
        a.all,
        async (prompt) =>
          (
            await api("ask?space=" + a.id, {
              prompt,
              history: [],
              brief: false,
              maxTokens: 8000,
            })
          ).text,
      )
        .then((enhanced) => {
          if (!enhanced.enhanced) return;
          a.update((state) =>
            state.agent?.knowledge?.revision === local.revision
              ? { ...state, agent: { ...state.agent, knowledge: enhanced } }
              : state,
          );
        })
        .catch((e) => console.warn("Agent 知识图谱增强未完成", e.message));
  }, [a.id, a.loading, knowledgeRev]);
  async function send(copy = false) {
    const question = q.trim();
    if (!question || busy) return;
    wait(question);
    tell("");
    const command = question.replace(/[。？！?!\s]/g, "");
    if (
      !copy &&
      /(?:找|打开|看|补|下|取|回到).{0,16}(?:完整(?:的)?(?:课堂)?(?:回放|视频)|原始视频|回放原片)|(?:这节|这个|本节|当前)(?:课的?)?回放找(?:过来|回来)/.test(
        command,
      )
    ) {
      const lesson =
        x?.d.ext === "lesson"
          ? x
          : x &&
            a.all.find((t) => t.d.ext === "lesson" && t.sourceKey === x.key);
      const ms =
        lesson &&
        (a.playhead.current?.id === lesson.d.id
          ? a.playhead.current.ms
          : x === lesson && a.cueTime != null
            ? a.cueTime
            : readTime(lesson.stamp || "0"));
      const link = lesson && replayLink(lesson.d.room, ms ?? 0);
      const text = link
        ? "已找到《" +
          lesson!.d.name +
          "》的原回放入口，可从 " +
          stamp(ms!).slice(0, 8) +
          " 附近继续。下载取决于平台权限。"
        : lesson
          ? "《" +
            lesson.d.name +
            "》没有保存原回放链接。请在课程平台按课次查找，下载后可在本节的“找回完整视频”里选择文件。"
          : "先打开要看的回放片段，再让我找这节课的完整视频。";
      a.update((s) => ({
        ...s,
        chat: [
          ...s.chat,
          { user: true, text: question, local: true },
          {
            text,
            local: true,
            fullReplay: true,
            refs: lesson ? [lesson.key] : [],
            times: lesson ? { [lesson.key]: ms! } : undefined,
          },
        ],
      }));
      set("");
      wait("");
      return;
    }
    if (
      !copy &&
      a.state.agent?.quiz?.status === "answering" &&
      isQuizResponse(a.state.agent.quiz, question)
    ) {
      let modelGrade:
        { score: number; correct: boolean; feedback: string } | undefined;
      const quizCommand = question.trim().replace(/[。！!\s]/g, "");
      if (
        cloud &&
        !/^(?:提示|给点提示|跳过|不会|不知道|没思路|退出|结束|停止)/.test(
          quizCommand,
        )
      )
        try {
          modelGrade = await gradeQuizWithModel(
            a.state.agent.quiz.questions[a.state.agent.quiz.index],
            question,
            async (gradePrompt) =>
              (
                await api("ask?space=" + a.id, {
                  prompt: gradePrompt,
                  history: [],
                  brief: true,
                  maxTokens: 1800,
                })
              ).text,
          );
        } catch {
          // Fall back to local key-point matching when the model endpoint is
          // unavailable.
        }
      const result = answerQuiz(
        a.state.agent.quiz,
        question,
        Date.now(),
        modelGrade,
      );
      a.update((s) => ({
        ...s,
        agent:
          s.agent?.quiz === a.state.agent?.quiz
            ? { ...s.agent, quiz: result.session }
            : s.agent,
        chat: [
          ...s.chat,
          { user: true, text: question },
          {
            text: result.reply,
            local: true,
            refs: result.finished
              ? undefined
              : [
                  ...new Set(
                    result.session.questions
                      .slice(result.session.index, result.session.index + 1)
                      .flatMap((item) => item.refs),
                  ),
                ],
            agent: {
              intent: "quiz",
              label: result.finished ? "模拟对答总结" : "判分与追问",
              steps: [
                {
                  tool: "grade_and_tutor",
                  label: "判分并生成反馈",
                  detail: result.finished ? "本轮完成" : "继续下一题",
                  ms: 0,
                },
              ],
            },
          },
        ],
      }));
      set("");
      wait("");
      return;
    }
    if (!copy) {
      const direct = await runDirectAgent({
        all: a.all,
        state: a.state,
        question,
        current: x,
        selection:
          a.view === 9 && a.practice.current?.view === 9
            ? a.practice.current.selection
            : undefined,
      });
      if (direct) {
        if (
          direct.agent.intent === "knowledge" &&
          !localStorage.getItem("agent-build-" + a.id)
        )
          localStorage.setItem("agent-build-" + a.id, "local");
        a.update((s) => ({
          ...s,
          ...(direct.state
            ? { marks: direct.state.marks, agent: direct.state.agent }
            : {}),
          chat: [
            ...s.chat,
            { user: true, text: question, local: true },
            {
              text: direct.text,
              refs: direct.refs,
              times: direct.times,
              outline: direct.outline,
              local: true,
              agent: direct.agent,
            },
          ],
        }));
        set("");
        wait("");
        return;
      }
    }
    if (
      !copy &&
      supportedCourse(a.id) &&
      /^(同步本学期回放|同步本学期字幕(?:和课件)?|暂停回放同步|查看回放进度|查看字幕进度)$/.test(
        command,
      )
    ) {
      const action = command.startsWith("同步")
        ? "sync"
        : command.startsWith("暂停")
          ? "pause"
          : "status";
      try {
        const value = await semesterAction(a.id, action);
        const text =
          summary(value) +
          (value.enabled && !value.online
            ? "\n在 Chrome 中打开这门课的回放，点 SOS Class 扩展的「连接本课程」。"
            : "") +
          "\n在「回放与录制」查看每一节。";
        a.update((s) => ({
          ...s,
          chat: [
            ...s.chat,
            { user: true, text: question, local: true },
            { text, local: true },
          ],
        }));
        set("");
      } catch (e: any) {
        tell(e.message);
      } finally {
        wait("");
      }
      return;
    }
    const contextState = useHistory ? a.state : { ...a.state, chat: [] };
    const steps: AgentStep[] = [];
    const recallAt = performance.now();
    const {
      query,
      hits,
      result: reused,
      attempted,
    } = await prepareTurn(a.all, contextState, question, x, {
      allowReuse: !!cloud && !copy,
      recall: async (words) => (await semantic(a.id, words)).hits,
      cues:
        cueCache.current && cueCache.current.answer === last
          ? cueCache.current.hits
          : [],
      decide:
        cloud && !copy
          ? async (prompt, signal) =>
              (
                await api(
                  "ask?space=" + a.id,
                  { prompt, history: [], brief: true },
                  signal,
                )
              ).text
          : undefined,
    });
    steps.push({
      tool: reused ? "reuse_evidence" : "dual_recall",
      label: reused ? "沿用上轮资料" : "双路召回与重排",
      detail:
        (attempted ? "尝试消解指代 · " : "") +
        (reused
          ? "跳过检索和补查"
          : "关键词与关联扩展" +
            (hits.length
              ? ` + 向量 ${hits.length} 个候选`
              : " · 向量索引未命中")),
      ms: Math.max(0, Math.round(performance.now() - recallAt)),
    });
    let blocked = false;
    let result = reused;
    if (!result) {
      const plan =
        !copy && cloud && rewrite && !attempted
          ? async (prompt: string) =>
              (
                await api("ask?space=" + a.id, {
                  brief: false,
                  history: [],
                  prompt,
                })
              ).text
          : undefined;
      const refineAt = performance.now();
      try {
        result = await refineContext(
          a.all,
          contextState,
          question,
          x,
          hits,
          plan,
          query,
        );
      } catch (e: any) {
        tell(e.message + " 已保留首次检索结果。");
        result = goalItems(a.all, contextState, question, x, hits, [], query);
        if (/额度|403/.test(e.message)) {
          local(true);
          blocked = true;
        }
      }
      steps.push({
        tool: "curate_evidence",
        label: "补查并整理证据",
        detail: `${result.refs.length} 处可追溯资料`,
        ms: Math.max(0, Math.round(performance.now() - refineAt)),
      });
    }
    const {
      refs,
      prompt,
      outline,
      summary: retrieval,
      answer: report,
      follow,
      contextOffset,
    } = result;
    const signalAt = performance.now();
    let discoveredSignals: ReturnType<typeof extractExamSignals> = [];
    let signalMode = "local";
    if (isExamSignalQuery(question)) {
      const signalRefs = [...refs];
      for (const probe of examSignalProbes(question).slice(1)) {
        const extra = await semantic(a.id, probe);
        for (const hit of extra.hits.slice(0, 10)) {
          const item = a.all.find((x) => x.key === hit.key);
          if (item && !signalRefs.includes(item)) signalRefs.push(item);
        }
      }
      discoveredSignals = extractExamSignals(signalRefs, question);
      if (cloud && activeExamSignals(contextState).length === 0) {
        try {
          const organized = await extractExamSignalsWithModel(
            signalRefs,
            async (extractionPrompt) =>
              (
                await api("ask?space=" + a.id, {
                  prompt: extractionPrompt,
                  history: [],
                  brief: false,
                  maxTokens: 6500,
                })
              ).text,
          );
          if (organized.length) {
            discoveredSignals = organized;
            signalMode = "model";
          }
        } catch {
          // Keep the grounded local extraction when the configured endpoint is
          // unavailable or does not return valid structured evidence.
        }
      }
    }
    const mergedSignals = mergeExamSignals(contextState, discoveredSignals);
    let signalState = mergedSignals.state;
    if (isExamSignalQuery(question))
      steps.push({
        tool: "extract_exam_signals",
        label: "整理课堂考情线索",
        detail: discoveredSignals.length
          ? `${signalMode === "model" ? "模型概括并校验原话" : "本地规则整理"} · ${mergedSignals.added} 条新增 · ${mergedSignals.updated} 条补充`
          : "未发现新的明确考试表述",
        ms: Math.max(0, Math.round(performance.now() - signalAt)),
      });
    const contextBlocks: string[] = [];
    if (reused) {
      const preferences = getLearningMemory(signalState).entries.slice(-8);
      if (preferences.length)
        contextBlocks.push(
          "学习偏好（仅用于调整讲法）\n" +
            preferences.map((p) => p.text).join("\n"),
        );
    } else {
      const personal = await personalPrompt(a.all, signalState);
      steps.push(personal.step);
      contextBlocks.push(
        personal.text,
        examSignalPrompt(activeExamSignals(signalState)),
      );
    }
    const modelPrompt = addContextBlocks(
      prompt,
      contextOffset,
      contextBlocks.filter(Boolean),
    );
    const times: Record<string, number> = {};
    for (const h of hits)
      if (
        h.time != null &&
        times[h.key] == null &&
        refs.some((r) => r.key === h.key)
      )
        times[h.key] = h.time;
    const refKeys = new Set(refs.map((r) => r.key));
    const messages = priorMessages(
      contextState,
      a.all,
      refs,
      follow,
      query.prior,
    );
    if (follow)
      for (const [key, t] of Object.entries(last?.times || {}))
        if (refKeys.has(key) && times[key] == null) times[key] = t;
    if (copy) {
      try {
        await navigator.clipboard.writeText(modelPrompt);
        tell("问题和资料已复制");
      } catch {
        tell("无法访问剪贴板");
      }
      wait("");
      return;
    }
    set("");
    const answerAt = performance.now();
    let answer = "";
    try {
      if (cloud && !blocked)
        answer = (
          await api("ask?space=" + a.id, {
            prompt: modelPrompt,
            history: messages,
          })
        ).text;
    } catch (e: any) {
      tell(e.message + " 已改用本地检索。");
      local(true);
    }
    const fallback = !answer;
    if (fallback)
      answer = report || localResult(refs, question, contextState, hits);
    if (fallback && discoveredSignals.length)
      answer =
        examSignalReply(discoveredSignals) +
        "\n\n---\n\n原始检索结果：\n" +
        answer;
    if (!fallback && refs.length) {
      let cited = false;
      answer = answer.replace(/\[(\d{1,3})\]/g, (str, n) => {
        if (!refs[+n - 1]) return "（出处待核对）";
        cited = true;
        return str;
      });
      if (!cited)
        answer +=
          "\n\n可核对的资料 " +
          refs
            .slice(0, 3)
            .map((_, i) => "[" + (i + 1) + "]")
            .join(" ");
    }
    if (
      !fallback &&
      /没有|未给|未提|未提供|找不到|看不到|缺少|没有给|没给|无该页|请上传|请提供|重传/.test(
        answer,
      )
    ) {
      const found = backfill(a.all, contextState, answer, refs);
      if (found.length) {
        const extra = found.map(({ x, title }) => {
          if (!refs.includes(x)) refs.push(x);
          return (
            "[" +
            (refs.indexOf(x) + 1) +
            "] " +
            title +
            " · 第 " +
            (x.i + 1) +
            " 页"
          );
        });
        answer += "\n\n本机补查到以下原页，请对照核实\n" + extra.join("\n");
      }
    }
    if (!fallback) answer = sourceChecks(answer, refs, times);
    if (
      !fallback &&
      isExamSignalQuery(question) &&
      discoveredSignals.length === 0
    ) {
      const answerSignals = extractSignalsFromAnswer(answer, refs);
      if (answerSignals.length) {
        const fromAnswer = mergeExamSignals(signalState, answerSignals);
        if (fromAnswer.added || fromAnswer.updated) {
          signalState = fromAnswer.state;
          discoveredSignals = answerSignals;
          const step = steps.find((row) => row.tool === "extract_exam_signals");
          if (step)
            step.detail = `从带引用回答整理并保存 · ${answerSignals.length} 条线索`;
        }
      }
    }
    const intent: AgentIntent = classifyIntent(question);
    const labels: Record<AgentIntent, string> = {
      answer: "资料问答",
      locate: "知识定位",
      framework: "搭建学习框架",
      knowledge: "整理知识图谱",
      quiz: "针对性模拟对答",
      review: "个性化复习",
      memory: "学习记忆",
      wrongbook: "错题本",
      blocked: "输入保护",
    };
    steps.push({
      tool: fallback ? "compose_local_answer" : "generate_grounded_answer",
      label: fallback ? "整理本地摘录" : "生成带出处回答",
      detail: fallback ? "未调用模型" : `核对 ${refs.length} 处引用`,
      ms: Math.max(0, Math.round(performance.now() - answerAt)),
    });
    const agent: AgentRun = { intent, label: labels[intent], steps };
    const response: Message = {
      text: answer,
      follow,
      times,
      refs: refs.map((r) => r.key),
      local: fallback,
      retrieval: retrieval.replace(/\d+ 处来源$/, refs.length + " 处来源"),
      outline,
      agent,
    };
    cueCache.current = {
      answer: response,
      hits: hits.filter((h) => h.time != null && refKeys.has(h.key)),
    };
    a.update((s) => ({
      ...s,
      ...(signalState !== contextState
        ? {
            agent: {
              ...s.agent,
              examSignals: signalState.agent?.examSignals,
            },
          }
        : {}),
      chat: [
        ...s.chat,
        { user: true, text: question, local: fallback },
        response,
      ],
    }));
    wait("");
  }
  const prompts = x
    ? [
        "讲解本页，先说考试怎么用。",
        ...(x.d.ext === "lesson" ? ["找回这节课的完整回放"] : []),
        ...(a.space?.studio || a.docs.some((d) => d.recording || d.room)
          ? ["找出老师讲这部分的原声和例子。"]
          : []),
        "用本页出一道题，先不给答案。",
      ]
    : [
        "搭建这门课的学习框架。",
        "回放里老师提过哪些考试重点？",
        "根据考情线索生成5道模拟题。",
        "根据我的错题安排今天的复习。",
        "分析往年题，找出反复出现的题型。",
      ];
  const settings = () => {
    a.closeAssistant();
    a.go(7);
  };
  return (
    <section
      id="assistant"
      className={"assistant " + (a.drawer ? "opened" : "")}
      inert={!a.drawer}
      aria-label="复习助手"
    >
      <div className="row between drawerHead">
        <h2 className="row">
          <Sparkles size={19} />
          复习助手
        </h2>
        <div className="row">
          <button title="模型设置" onClick={settings}>
            <Settings size={18} />
          </button>
          <button title="收起助手" onClick={a.closeAssistant}>
            <PanelRightClose size={20} />
          </button>
        </div>
      </div>
      <div className="row between drawerContext">
        <small>
          {a.space?.name}{" "}
          {x?.stamp
            ? "· " + x.d.name + " " + x.stamp.slice(0, 8)
            : x
              ? "· 第 " + (x.i + 1) + " 页"
              : "· 全部资料"}
        </small>
        {a.config.model ? (
          <select
            aria-label="回答方式"
            value={offline ? "local" : "model"}
            onChange={(e) => {
              local(e.target.value === "local");
              localStorage.setItem(
                "sos-assistant-mode",
                e.target.value === "local" ? "local" : "cloud",
              );
              tell("");
            }}
          >
            <option value="model">{a.config.model}</option>
            <option value="local">本地检索</option>
          </select>
        ) : (
          <button className="more" onClick={settings}>
            接入模型
          </button>
        )}
      </div>
      <div className="messages" ref={scroll} role="log" aria-live="polite">
        {!history.length && !busy && (
          <div className="welcome">
            <h2>{x ? "这一页，哪里卡住了？" : "今天想先复习什么？"}</h2>
            <p>点回答中的编号，回到资料原页。</p>
            {[
              ...prompts,
              ...(supportedCourse(a.id)
                ? ["同步本学期字幕", "查看回放进度"]
                : []),
            ].map((t) => (
              <button
                key={t}
                onClick={() => {
                  set(t);
                  input.current?.focus();
                }}
              >
                {t}
                <ArrowUp size={15} />
              </button>
            ))}
          </div>
        )}
        {history.map((m, i) => (
          <div className={m.user ? "bubble user" : "bubble"} key={i}>
            {m.user ? m.text : <Response m={m} />}
          </div>
        ))}
        {busy && (
          <>
            <div className="bubble user">{busy}</div>
            <p>正在结合资料回答…</p>
          </>
        )}
      </div>
      <div className="composer">
        {cloud && (
          <label className="searchHint">
            <input
              type="checkbox"
              style={{ width: "auto" }}
              checked={rewrite}
              onChange={(e) => expand(e.target.checked)}
            />{" "}
            按需补查资料 · 最多额外调用 1 次
          </label>
        )}
        {a.docs.length > 0 && cloud && (
          <button
            className="more planLink"
            onClick={() => a.setModal("generate")}
          >
            生成复习清单
          </button>
        )}
        {note && (
          <div className="alert row between">
            {note}
            <button aria-label="关闭提示" onClick={() => tell("")}>
              <X size={15} />
            </button>
          </div>
        )}
        {!a.docs.length && (
          <button className="tag" onClick={() => a.setModal("upload")}>
            <Plus size={14} />
            添加课程资料
          </button>
        )}
        {!!history.length && (
          <div className="row between">
            <label
              className="memoryToggle"
              title="追问时最多参考本课程最近三轮连续对话和出处"
            >
              <input
                type="checkbox"
                checked={remember}
                onChange={(e) => {
                  rememberChange(e.target.checked);
                  localStorage.setItem(
                    "context-" + a.id,
                    e.target.checked ? "on" : "off",
                  );
                }}
              />
              记住上文
            </label>
            <button
              className="more"
              onClick={() => {
                set(prompts[0]);
                input.current?.focus();
              }}
            >
              {x ? "讲解本页" : "梳理重点"}
            </button>
            <button
              disabled={!!busy}
              className="more"
              onClick={() => {
                if (confirm("清空当前工作区的对话？"))
                  a.update((s) => ({ ...s, chat: [] }));
              }}
            >
              清空对话
            </button>
          </div>
        )}
        {topic && (
          <div className="row between threadHint">
            <span title={topic.root}>
              上文 ·{" "}
              {topic.anchor.stamp || "第 " + (topic.anchor.i + 1) + " 页"} ·{" "}
              {topic.anchor.title}
            </span>
            <button
              className="more"
              disabled={!!busy}
              onClick={() => {
                setResetAt(last);
                input.current?.focus();
              }}
            >
              新话题
            </button>
          </div>
        )}
        {remember && last && resetAt === last && (
          <div className="row between threadHint">
            下条消息将开启新话题
            <button
              className="more"
              disabled={!!busy}
              onClick={() => setResetAt(undefined)}
            >
              撤销
            </button>
          </div>
        )}
        <textarea
          ref={input}
          value={q}
          maxLength={4000}
          onChange={(e) => set(e.target.value)}
          placeholder={
            x ? "结合本页和考纲提问…" : "输入问题，Shift + Enter 换行"
          }
          onKeyDown={(e) => {
            if (
              e.key === "Enter" &&
              !e.shiftKey &&
              !e.nativeEvent.isComposing
            ) {
              e.preventDefault();
              send();
            }
          }}
        />
        <div className="row between">
          <button
            className="more"
            disabled={!q.trim() || !!busy}
            onClick={() => send(true)}
          >
            <Copy size={15} />
            复制给 ChatGPT
          </button>
          <button
            className="btn primary"
            disabled={!q.trim() || !!busy}
            onClick={() => send()}
          >
            <ArrowUp size={16} />
            {cloud ? "发送" : "检索"}
          </button>
        </div>
        <small>
          {cloud
            ? "云端回答会发送相关摘录、笔记、学习进度与已保存偏好；不发送密钥。记住上文时会带上主题与最近三轮对话，模糊追问可能多调用一次模型。"
            : "仅在本机匹配资料，不调用模型。"}
        </small>
      </div>
    </section>
  );
}

export function ModelForm() {
  const a = useStudy(),
    cfg = a.config;
  const [msg, tell] = useState(""),
    [busy, wait] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  async function save(action: string) {
    const data = Object.fromEntries(new FormData(form.current!));
    wait(true);
    tell("");
    try {
      const result = await api("model", {
        ...data,
        test: action === "test",
        off: action === "off",
      });
      if (action !== "test") {
        (form.current!.elements.namedItem("key") as HTMLInputElement).value =
          "";
        a.reload();
      }
      tell(
        result.message ||
          (action === "off" ? "已切换到本地检索" : "已保存，所有工作区生效"),
      );
    } catch (e: any) {
      tell(e.message);
    } finally {
      wait(false);
    }
  }
  return (
    <form
      className="modelForm"
      key={cfg.modelBase + ":" + cfg.model}
      ref={form}
      onSubmit={(e) => {
        e.preventDefault();
        save("save");
      }}
    >
      <h3>复习助手 · {cfg.model || "本地检索"}</h3>
      <p>
        支持 OpenAI Chat Completions
        兼容接口，可以接不同服务商或本机模型。密钥保存在本机服务端，所有工作区共用；仅在主动发送问题、生成卡片或总结时调用，额度和计费由服务商控制。
      </p>
      <label>
        接口地址
        <input
          required
          type="url"
          name="base"
          defaultValue={cfg.modelBase}
          placeholder="https://…/v1"
          autoComplete="off"
        />
      </label>
      <label>
        模型名称
        <input
          required
          name="name"
          defaultValue={cfg.model}
          placeholder="模型 Code"
        />
        <small>
          填写服务商文档中的模型
          Code。生成学习卡时会优先记录服务实际返回的模型名；未返回时显示这里填写的名称。
        </small>
      </label>
      <label>
        API Key
        <input
          name="key"
          type="password"
          autoComplete="new-password"
          placeholder={
            cfg.hasKey ? "已保存 · 地址不变时留空沿用" : "本机模型可留空"
          }
        />
      </label>
      <div className="row wrap">
        <button disabled={busy} className="btn primary">
          保存设置
        </button>
        <button
          disabled={busy}
          type="button"
          className="btn"
          onClick={() => save("test")}
        >
          测试连接
        </button>
        {cfg.model && (
          <button
            type="button"
            className="more"
            disabled={busy}
            onClick={() => {
              if (confirm("移除本机模型配置并切回本地检索？")) save("off");
            }}
          >
            移除配置
          </button>
        )}
      </div>
      <p role="status">{busy ? "处理中…" : msg}</p>
    </form>
  );
}
