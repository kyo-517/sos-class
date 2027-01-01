import { quizOptionsFromText, scopeLabel } from "./quizScope.ts";
import type { Item, State } from "../core.ts";
import { applyMemoryCommand, learningProfile } from "./memory.ts";
import { buildCourseFramework, frameworkRevision } from "./framework.ts";
import { applyWrongBookCommand, wrongBookItems } from "./wrongbook.ts";
import { buildQuiz } from "./tutor.ts";
import { buildKnowledgeGraph, knowledgeRevision } from "./knowledge.ts";
import type { AgentStep, CourseFramework } from "./types.ts";

export type ToolContext = {
  all: Item[];
  state: State;
  current?: Item;
  selection?: import("./types.ts").QuizOptions;
  input?: string;
  now?: number;
};

type ToolDefinition = {
  name: string;
  label: string;
  description: string;
  run(context: ToolContext): unknown;
};

// The in-app assistant, CLI wrappers and future model function calls share
// this small registry. A tool receives already-authorized local course data;
// state changes are returned explicitly and never inferred from tool output.
export const agentTools: Record<string, ToolDefinition> = {
  get_learning_profile: {
    name: "get_learning_profile",
    label: "读取学习档案",
    description: "汇总阅读进度、到期复习、当前错题和用户授权保存的学习记忆。",
    run: ({ all, state, now }) => {
      const profile = learningProfile(all, state, now);
      return {
        profile,
        detail: `已读 ${profile.progress.percent}% · 待复习 ${profile.dueReviews} · 错题 ${profile.activeWrong}`,
      };
    },
  },
  get_wrong_book: {
    name: "get_wrong_book",
    label: "读取错题本",
    description: "按错误次数和到期时间读取当前有效的错题。",
    run: ({ all, state }) => {
      const items = wrongBookItems(all, state);
      return { items, detail: `${items.length} 项当前错题` };
    },
  },
  update_wrong_book: {
    name: "update_wrong_book",
    label: "更新错题本",
    description: "根据用户明确的自然语言指令加入或移除错题。",
    run: ({ all, state, current, input, now }) => {
      const result = applyWrongBookCommand(
        all,
        state,
        input || "",
        current,
        now,
      );
      if (!result) throw Error("未识别错题本操作");
      return {
        ...result,
        detail: result.changed
          ? `已更新 · ${result.state === state ? "" : result.reply.split("：")[0]}`
          : "只读",
      };
    },
  },
  update_learning_memory: {
    name: "update_learning_memory",
    label: "更新学习记忆",
    description: "仅从用户本轮明确表达中保存偏好、目标或薄弱点。",
    run: ({ state, input, now }) => {
      const result = applyMemoryCommand(state, input || "", now);
      if (!result) throw Error("未识别学习记忆操作");
      return {
        ...result,
        detail: result.changed ? "已保存到本机" : "未修改",
      };
    },
  },
  build_learning_framework: {
    name: "build_learning_framework",
    label: "搭建学习框架",
    description: "从当前资料结构快速生成学习路径；资料未变化时复用已有框架。",
    run: ({ all, state, now }) => {
      const docs = [...new Set(all.map((x) => x.d))];
      const revision = frameworkRevision(docs, state);
      const existing = state.agent?.framework;
      const framework: CourseFramework =
        existing?.revision === revision
          ? existing
          : buildCourseFramework(all, state, now);
      const nextState =
        existing?.revision === revision
          ? state
          : { ...state, agent: { ...state.agent, framework } };
      return {
        framework,
        state: nextState,
        detail: `${framework.modules.length} 个学习单元${existing?.revision === revision ? " · 已复用" : " · 新生成"}`,
      };
    },
  },
  build_knowledge_graph: {
    name: "build_knowledge_graph",
    label: "搭建知识关系图",
    description:
      "优先按已校验的复习库重建知识点和双向联系。没有复习库时从课程资料提取概念、公式与明确的引用关系。",
    run: ({ all, state, now }) => {
      const revision = knowledgeRevision(all, state);
      const existing = state.agent?.knowledge;
      const graph =
        existing?.revision === revision
          ? existing
          : buildKnowledgeGraph(all, state, now);
      const nextState =
        existing?.revision === revision
          ? state
          : { ...state, agent: { ...state.agent, knowledge: graph } };
      const formulas = graph.nodes.filter((x) => x.kind === "formula").length;
      return {
        graph,
        state: nextState,
        detail:
          (graph.entry
            ? `${graph.nodes.length} 个知识点`
            : `${graph.nodes.length - formulas} 个知识点 · ${formulas} 个公式`) +
          ` · ${graph.edges.length} 条关系${existing?.revision === revision ? " · 已复用" : ""}`,
      };
    },
  },
  generate_quiz: {
    name: "generate_quiz",
    label: "生成针对性模拟题",
    description: "按课件章节、题量或课堂重点生成模拟题，进入逐题对答。",
    run: ({ all, state, input, current, selection }) => {
      const quiz = buildQuiz(
        all,
        state,
        quizOptionsFromText(all, state, input || "", current, selection),
      );
      return {
        quiz,
        state: quiz.questions.length
          ? { ...state, agent: { ...state.agent, quiz } }
          : state,
        detail: `${quiz.questions.length} 道题 · ${scopeLabel(quiz.options)}`,
      };
    },
  },
};

export async function callAgentTool(
  name: keyof typeof agentTools | string,
  context: ToolContext,
): Promise<{ value: Record<string, any>; step: AgentStep }> {
  const definition = agentTools[name];
  if (!definition) throw Error("未知工具：" + name);
  const started = performance.now();
  const value = definition.run(context) as Record<string, any>;
  return {
    value,
    step: {
      tool: definition.name,
      label: definition.label,
      detail: String(value.detail || ""),
      ms: Math.max(0, Math.round(performance.now() - started)),
    },
  };
}
