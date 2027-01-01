import { quizRequest } from "./quizScope.ts";
import type { Branch } from "../context.ts";
import type { Item, State } from "../core.ts";
import {
  buildCourseFramework,
  describeFramework,
  frameworkOutline,
} from "./framework.ts";
import { guardInput } from "./guard.ts";
import {
  getLearningMemory,
  parseMemoryCommand,
  profileText,
} from "./memory.ts";
import { callAgentTool } from "./tools.ts";
import type { AgentRun, AgentStep } from "./types.ts";
import { parseWrongBookCommand } from "./wrongbook.ts";
import { activeExamSignals, examSignalReply } from "./exam-signals.ts";
import { startQuizText } from "./tutor.ts";

const frameworkQuestion =
  /(?:搭建|生成|更新|重建|梳理|查看|打开|看看).{0,10}(?:学习框架|课程框架|知识框架|学习路径|课程路线)|(?:学习框架|课程框架|学习路径)(?:在哪|怎么看|查看)?[？?。]?$|这门课(?:应该)?怎么学|从哪(?:里|儿)?开始学/;
const knowledgeQuestion =
  /(?:搭建|生成|整理|重建|更新|查看).{0,10}(?:知识图谱|知识关系图|知识网络|公式图谱)|(?:知识点|公式).{0,8}(?:关系图|思维导图|怎么关联)/;

export type DirectAgentResult = {
  kind: "handled" | "blocked";
  text: string;
  refs?: string[];
  times?: Record<string, number>;
  outline?: Branch[];
  state?: State;
  agent: AgentRun;
};

export function isFrameworkQuestion(question: string) {
  return frameworkQuestion.test(question.trim());
}

export function ensureFramework(
  all: Item[],
  state: State,
  now = Date.now(),
): { state: State; framework: NonNullable<State["agent"]>["framework"] } {
  const framework = buildCourseFramework(all, state, now);
  return {
    framework,
    state: { ...state, agent: { ...state.agent, framework } },
  };
}

export function personalPrompt(all: Item[], state: State, now = Date.now()) {
  // Tools are synchronous at this point, but going through the registry keeps
  // the prompt's personal snapshot identical to the direct tool view.
  const profile = callAgentTool("get_learning_profile", { all, state, now });
  return profile.then(({ value, step }) => {
    const text = profileText(value.profile);
    return {
      text:
        getLearningMemory(state).entries.length || value.profile.progress.total
          ? "个人学习状态（仅用于调整讲法与优先级，不是课程证据，不能为结论提供引用）：\n" +
            text
          : "",
      step,
    };
  });
}

export function classifyIntent(
  question: string,
): "locate" | "review" | "answer" {
  if (/计划|安排|先学|优先级|薄弱|错题|复习节奏|多久复习/.test(question))
    return "review";
  if (
    /在哪|哪一(?:页|章|讲|节)|第\s*\d+\s*页|出处|定位|目录|思维导图|回放|老师.*讲/.test(
      question,
    )
  )
    return "locate";
  return "answer";
}

export async function runDirectAgent(input: {
  all: Item[];
  state: State;
  question: string;
  current?: Item;
  selection?: import("./types.ts").QuizOptions;
  now?: number;
}): Promise<DirectAgentResult | null> {
  const { all, state, question, current, now = Date.now() } = input;
  const started = performance.now();
  const guard = guardInput(question);
  const guardStep: AgentStep = {
    tool: "input_guard",
    label: "输入检查",
    detail: guard.ok ? "通过" : "已拦截",
    ms: Math.max(0, Math.round(performance.now() - started)),
  };
  if (!guard.ok)
    return {
      kind: "blocked",
      text: guard.reason,
      agent: { intent: "blocked", label: "输入保护", steps: [guardStep] },
    };

  const wrong = parseWrongBookCommand(question);
  if (wrong) {
    const { value, step } = await callAgentTool("update_wrong_book", {
      all,
      state,
      current,
      input: question,
      now,
    });
    return {
      kind: "handled",
      text: value.reply,
      refs: value.refs,
      state: value.changed ? value.state : undefined,
      agent: {
        intent: "wrongbook",
        label: wrong.action === "list" ? "查看错题本" : "更新错题本",
        steps: [guardStep, step],
      },
    };
  }

  const memory = parseMemoryCommand(question);
  if (memory) {
    const { value, step } = await callAgentTool("update_learning_memory", {
      all,
      state,
      input: question,
      now,
    });
    return {
      kind: "handled",
      text: value.reply,
      state: value.changed ? value.state : undefined,
      agent: {
        intent: "memory",
        label: memory.action === "list" ? "查看学习记忆" : "更新学习记忆",
        steps: [guardStep, step],
      },
    };
  }

  if (
    /^(?:查看|看看|显示)?(?:已保存的)?(?:课堂)?考情线索[？?。]?$/.test(
      question.trim(),
    )
  ) {
    const signals = activeExamSignals(state);
    return {
      kind: "handled",
      text: examSignalReply(signals),
      refs: [
        ...new Set(signals.flatMap((x) => x.evidence.map((e) => e.key))),
      ].slice(0, 12),
      agent: {
        intent: "review",
        label: "查看课堂考情线索",
        steps: [guardStep],
      },
    };
  }

  if (quizRequest.test(question.trim())) {
    const { value, step } = await callAgentTool("generate_quiz", {
      all,
      state,
      current,
      selection: input.selection,
      input: question,
      now,
    });
    return {
      kind: "handled",
      text: startQuizText(value.quiz),
      refs: value.quiz.questions.flatMap((x: any) => x.refs).slice(0, 8),
      state: value.state,
      agent: {
        intent: "quiz",
        label: "针对性模拟对答",
        steps: [guardStep, step],
      },
    };
  }

  if (knowledgeQuestion.test(question.trim())) {
    const { value, step } = await callAgentTool("build_knowledge_graph", {
      all,
      state,
      now,
    });
    const graph = value.graph;
    const formulas = graph.nodes.filter((x: any) => x.kind === "formula");
    const refs: string[] = [
      ...new Set<string>(graph.nodes.flatMap((x: any) => x.refs)),
    ].slice(0, 8);
    return {
      kind: "handled",
      text: graph.entry
        ? `复习库有 **${graph.nodes.length} 个知识点**和 **${graph.edges.length} 条关系**。打开知识图谱，从「${graph.nodes.find((n: any) => n.id === graph.entry)?.title}」开始，先看适用条件，再做例题、推导证明。点击相邻知识点可以追溯推导步骤。`
        : graph.nodes.length
          ? `已在知识图谱中整理 **${graph.nodes.length - formulas.length} 个知识点**、**${formulas.length} 个公式**和 **${graph.edges.length} 条关系**。\n\n` +
            `公式：${formulas
              .slice(0, 5)
              .map((x: any) => x.title)
              .join("、")}${formulas.length > 5 ? " 等" : ""}。\n\n` +
            "到左侧“知识图谱”可以沿关系展开、遮住公式自测，并用“记住了 / 忘了”更新掌握度。配置模型后，也可以在图谱页让 Agent 补充助记线索与前置、应用、易混关系。"
          : "当前资料中还没有识别出可组织的概念或公式。请先导入可检索的课件、教材或字幕。",
      refs,
      state: value.state === state ? undefined : value.state,
      agent: {
        intent: "knowledge",
        label: "整理知识关系图",
        steps: [guardStep, step],
      },
    };
  }

  if (isFrameworkQuestion(question)) {
    const profileCall = await callAgentTool("get_learning_profile", {
      all,
      state,
      now,
    });
    const frameworkCall = await callAgentTool("build_learning_framework", {
      all,
      state,
      now,
    });
    const nextState: State = frameworkCall.value.state;
    const framework = frameworkCall.value.framework;
    const described = describeFramework(
      framework,
      all,
      nextState,
      profileCall.value.profile,
    );
    return {
      kind: "handled",
      text: described.refs.length
        ? described.text
        : "当前还没有可用资料。先上传考纲、教材或课件，我会据此生成学习路径。",
      refs: described.refs,
      outline: framework.modules.length
        ? frameworkOutline(framework, all, nextState)
        : undefined,
      state: nextState === state ? undefined : nextState,
      agent: {
        intent: "framework",
        label: "搭建学习框架",
        steps: [guardStep, profileCall.step, frameworkCall.step],
      },
    };
  }
  return null;
}
