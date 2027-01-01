export type AgentIntent =
  | "answer"
  | "locate"
  | "framework"
  | "knowledge"
  | "quiz"
  | "review"
  | "memory"
  | "wrongbook"
  | "blocked";

export type AgentStep = {
  tool: string;
  label: string;
  detail: string;
  ms: number;
};

export type AgentRun = {
  intent: AgentIntent;
  label: string;
  steps: AgentStep[];
};

export type MemoryKind = "goal" | "preference" | "weakness" | "note";

export type MemoryEntry = {
  id: string;
  kind: MemoryKind;
  text: string;
  at: number;
  source: "user";
};

export type LearningMemory = {
  version: 1;
  entries: MemoryEntry[];
  updatedAt: number;
};

export type FrameworkModule = {
  id: string;
  title: string;
  summary: string;
  key?: string;
  refs: string[];
  role: string;
  order: number;
};

export type CourseFramework = {
  version: 1;
  title: string;
  revision: string;
  createdAt: number;
  modules: FrameworkModule[];
  uncovered: string[];
};

export type KnowledgeNodeKind = "concept" | "formula" | "method";
export type KnowledgeEdgeKind =
  "formula_of" | "prerequisite" | "related" | "confusable" | "application";

export type StudyGuide = {
  use: string;
  conditions: string;
  proof: string;
  proofTask: string;
  question: string;
  solution: string;
};

export type KnowledgeNode = {
  id: string;
  kind: KnowledgeNodeKind;
  title: string;
  summary: string;
  summaryOrigin?:
    | "source-definition"
    | "replay"
    | "local-extract"
    | "model-rag"
    | "web"
    | "study-guide";
  guide?: StudyGuide;
  section?: string;
  supplement?: boolean;
  summaryEvidence?: string[];
  formula?: string;
  symbols?: string[];
  cue?: string;
  refs: string[];
  keywords: string[];
  external?: {
    formula: string;
    explanation: string;
    url: string;
    provider: string;
    confirmedAt: number;
  };
  externalSource?: {
    url: string;
    provider: string;
    confirmedAt: number;
    relation: string;
  };
};

export type KnowledgeEdge = {
  from: string;
  to: string;
  type: KnowledgeEdgeKind;
  label: string;
  reverseLabel?: string;
  refs: string[];
  source: "local" | "agent";
};

export type KnowledgeGraph = {
  version: 1;
  revision: string;
  createdAt: number;
  nodes: KnowledgeNode[];
  edges: KnowledgeEdge[];
  enhanced?: boolean;
  entry?: string;
};

// Reviewed material is independent of the derived graph and quiz schedules.
export type StudyLibrary = {
  version: 1;
  entry: string;
  nodes: (Pick<
    KnowledgeNode,
    "id" | "title" | "kind" | "refs" | "keywords" | "supplement"
  > & {
    section: string;
    formula?: string;
    guide: StudyGuide;
  })[];
  edges: Omit<KnowledgeEdge, "refs" | "source">[];
  evidence: Record<string, string>;
};

export type KnowledgeProgress = Record<
  string,
  {
    level: number;
    wrong: number;
    due: number;
    quizWrong?: number;
    quizStats?: { attempts: number; correct: number; skipped: number };
  }
>;

export type ExamSignalStrength = "explicit" | "likely" | "emphasis";
export type ExamSignalKind =
  "question_type" | "candidate_question" | "candidate_topic" | "review_basis";

export type ExamSignalEvidence = {
  key: string;
  time?: string;
  quote: string;
  paraphrase?: boolean;
};

export type ExamSignal = {
  id: string;
  kind: ExamSignalKind;
  strength: ExamSignalStrength;
  status: "active" | "confirmed" | "dismissed";
  title: string;
  summary: string;
  keywords: string[];
  evidence: ExamSignalEvidence[];
  createdAt: number;
  updatedAt: number;
};

export type ExamSignalStore = {
  version: 1;
  signals: ExamSignal[];
  updatedAt: number;
};

export type PaperStudy = {
  label: string;
  points: number;
  origin: string;
  rubric: string;
  concepts: string[];
  notes: string[];
  examples: { key: string; title: string; why: string }[];
};

export type QuizQuestion = {
  study?: PaperStudy;
  selfAssess?: boolean;
  quote?: string;
  angle?: string;
  ordered?: boolean;
  nodeId?: string;
  exactFormula?: boolean;
  id: string;
  type: "choice" | "true_false" | "short" | "calculation";
  topic: string;
  question: string;
  options?: string[];
  answer: string;
  keyPoints: string[];
  hint: string;
  refs: string[];
  signalId?: string;
};

export type QuizAnswer = {
  skipped?: boolean;
  questionId: string;
  text: string;
  score: number;
  correct: boolean;
  feedback: string;
  at: number;
};

export type QuizRange = {
  docId: string;
  from: number;
  to: number;
  label: string;
};
export type QuizOptions = {
  mode?: "materials" | "mixed" | "signals";
  count?: number;
  topic?: string;
  ranges?: QuizRange[];
};
export type QuizSession = {
  paper?: { id: string; title: string };
  options?: QuizOptions;
  recent?: string[];
  deferred?: string[];
  version: 1;
  id: string;
  status: "answering" | "finished";
  questions: QuizQuestion[];
  index: number;
  answers: QuizAnswer[];
  createdAt: number;
  updatedAt: number;
};

export type AgentState = {
  studyLibrary?: StudyLibrary;
  memory?: LearningMemory;
  framework?: CourseFramework;
  knowledge?: KnowledgeGraph;
  knowledgeProgress?: KnowledgeProgress;
  examSignals?: ExamSignalStore;
  quiz?: QuizSession;
  papers?: QuizSession[];
  practiceSets?: Record<string, import("./questionSet.ts").Supplement[]>;
  flashSets?: import("./flashGenerator.ts").FlashSet[];
  nodeQuizzes?: Record<string, QuizSession>;
  quizMistakes?: import("../notebook.ts").QuizMistake[];
  formulaRepairs?: {
    version: 1;
    entries: {
      conceptId: string;
      nodeId: string;
      formula: string;
      explanation: string;
      url: string;
      provider: string;
      confirmedAt: number;
    }[];
  };
  conceptRepairs?: {
    version: 1;
    entries: {
      id: string;
      parentId: string;
      title: string;
      explanation: string;
      url: string;
      provider: string;
      relation: string;
      confirmedAt: number;
    }[];
  };
  knowledgeNameRepairs?: Record<string, string>;
  explanationRepairs?: {
    version: 1;
    entries: {
      nodeId: string;
      summary: string;
      evidence: string[];
      generatedAt: number;
    }[];
  };
  webResearchCache?: Record<
    string,
    {
      candidates: any[];
      concepts: any[];
      searchedAt: number;
    }
  >;
};

export type LearningProfile = {
  progress: {
    read: number;
    total: number;
    percent: number;
  };
  activeWrong: number;
  dueReviews: number;
  weak: { key: string; title: string; wrong: number; due: boolean }[];
  recent: { key: string; title: string }[];
  memories: MemoryEntry[];
};
