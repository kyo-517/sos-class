import { studyDeck, cardQuiz, duplicate } from "./deck.ts";
import type { Item, State } from "../core.ts";
import { normalize } from "../retrieve.ts";
import { activeExamSignals } from "./exam-signals.ts";
import { canonical, genericQuestion } from "./facts.ts";
import { quizPages, scopeLabel } from "./quizScope.ts";
import type {
  ExamSignal,
  QuizOptions,
  QuizQuestion,
  QuizSession,
} from "./types.ts";

function hash(value: string) {
  let result = 2166136261;
  for (let i = 0; i < value.length; i++) {
    result ^= value.charCodeAt(i);
    result = Math.imul(result, 16777619);
  }
  return (result >>> 0).toString(36);
}

const typeLabel = {
  choice: "选择",
  true_false: "判断",
  short: "简答",
  calculation: "计算",
};

export function questionFromSignal(
  signal: ExamSignal,
  index: number,
): QuizQuestion | null {
  // Some older summaries labelled subject examples as question types.
  if (
    signal.kind === "review_basis" ||
    (signal.kind === "question_type" &&
      !/候选|示例|例题|举例/.test(signal.title))
  )
    return null;
  const base = {
    id: "q" + index + "_" + hash(signal.title),
    topic: signal.title,
    refs: [...new Set(signal.evidence.map((x) => x.key))],
    signalId: signal.id,
  };
  if (/随机森林/.test(signal.title) && /GBDT|梯度提升/i.test(signal.title)) {
    return {
      ...base,
      type: "short",
      question:
        "请比较随机森林与 GBDT 的训练方式。各棵树能否并行训练？每棵树拟合什么目标？最后怎样合并预测结果？",
      answer:
        "随机森林通常对训练集进行有放回采样，各树相对独立地拟合原始标签，可并行训练，最终投票或取平均。GBDT 逐轮串行训练，新树拟合当前损失对模型输出的负梯度，平方损失下对应残差。各树的输出按学习率缩放后逐轮累加。",
      keyPoints: [
        "并行|独立",
        "投票|平均",
        "串行|依赖|上一轮|上一棵",
        "累加|相加|累计|残差",
        "有放回|采样|抽样|原始标签",
        "负梯度|误差|残差",
      ],
      hint: "想一想，训练第 2 棵树之前，是否需要知道第 1 棵树的预测结果？",
    };
  }
  if (/\bROC\b/i.test(signal.title)) {
    return {
      ...base,
      type: "short",
      question:
        "给出若干样本的真实标签和预测概率，如何画 ROC 曲线？理想分类器的 ROC 点在哪里，AUC 表示什么？",
      answer:
        "按预测分数从高到低排序，依次改变分类阈值，计算每个阈值下的 TPR 和 FPR，以 FPR 为横轴、TPR 为纵轴描点连线；通常从 (0,0) 到 (1,1)。理想分类器位于左上角，即 FPR=0、TPR=1。AUC 是 ROC 曲线下面积，越大通常表示排序能力越好。",
      keyPoints: [
        "分数|概率|阈值",
        "TPR|真正例率|真阳率",
        "FPR|假正例率|假阳率",
        "横轴|纵轴|连线",
        "左上角|FPR.*0.*TPR.*1|0.*1",
        "AUC|曲线下面积",
      ],
      hint: "先排序，再逐个移动阈值；ROC 横轴是 FPR、纵轴是 TPR。",
    };
  }
  if (/生产者消费者/.test(signal.title)) {
    return {
      ...base,
      type: "short",
      question:
        "生产者—消费者共享一个容量为 N 的缓冲区。请说明 mutex、empty、full 三个信号量的作用与初值，并写出生产者、消费者的核心 PV 顺序。",
      answer:
        "mutex 保护对缓冲区的互斥访问，初值为 1；empty 表示空位数，初值为 N；full 表示已有产品数，初值为 0。生产者：P(empty) → P(mutex) → 放入产品 → V(mutex) → V(full)。消费者：P(full) → P(mutex) → 取出产品 → V(mutex) → V(empty)。必须先申请资源信号量，再申请互斥信号量，否则可能死锁。",
      keyPoints: [
        "mutex|互斥",
        "empty|空位",
        "full|满位|产品数",
        "pempty|p等待空|申请空",
        "pfull|p等待满|申请full",
        "vfull|vempty|释放.*full|释放.*empty",
      ],
      hint: "先确定三个信号量分别管什么、初值是多少，再分别写生产者和消费者的顺序。",
    };
  }
  if (/同步与互斥|PV\s*操作会考大题/.test(signal.title)) {
    return {
      ...base,
      type: "short",
      question:
        "请说明进程互斥关系与同步关系分别解决什么问题、对应信号量通常怎样设置初值，并各举一个例子。",
      answer:
        "互斥解决多个进程不能同时访问同一临界资源的问题，互斥信号量通常初值为 1，例如缓冲区同一时刻只允许一个进程读写。同步解决进程执行的先后次序或资源数量约束，同步信号量初值由初始可用资源数或等待关系决定，例如缓冲区为空时 empty=N、full=0；前驱未完成时后继先 P 等待，前驱完成后 V 通知。",
      keyPoints: [
        "互斥|临界资源|不能同时",
        "初值为1|初值1|等于1|初值为一",
        "同步|先后|前驱",
        "资源数量|空位|empty|full",
        "p等待|wait|v通知|v释放|signal",
      ],
      hint: "互斥看“谁能同时进入”，同步看“谁必须等谁或有多少资源”；再判断初值。",
    };
  }
  if (/文件读写|预读/.test(signal.title)) {
    return {
      ...base,
      type: "short",
      question:
        "分析文件读操作时，应依次核对哪些信息来判断是否发生预读、实际访问多少磁盘块以及最终读写位置？",
      answer:
        "先看当前文件读写位置和文件长度，确定请求字节范围；再结合缓冲区缓存及预读规则，判断本次请求能否命中缓存、是否触发额外预读；最后计算真正需要从磁盘读取的盘块数，并更新文件读写位置。不能只看请求长度。",
      keyPoints: [
        "读写位置|文件偏移",
        "文件长度",
        "请求长度|读取范围",
        "缓存|缓冲区",
        "预读",
        "盘块数|磁盘.*块|IO",
      ],
      hint: "从文件偏移、文件末尾、请求范围、缓存命中和预读策略五个方面检查。",
    };
  }
  if (/非线性|预处理/.test(signal.title)) {
    return {
      ...base,
      type: "short",
      question:
        "结合课堂举例说明：增加模型非线性的常见方法有哪些？数据预处理通常做哪些事，作用是什么？",
      answer:
        "增加非线性可使用非线性激活函数、增加隐藏层、特征交叉或非线性变换等。数据预处理常见有缺失值/异常值处理、标准化/归一化、编码和特征构造等；作用是提高数据质量、消除量纲影响，使模型训练更稳定。",
      keyPoints: [
        "激活函数",
        "隐藏层|深层|多层",
        "特征交叉|非线性变换|特征映射",
        "缺失值|异常值|标准化|归一化|编码",
        "量纲|稳定|收敛|数据质量",
      ],
      hint: "方法可从网络结构、激活函数、特征变换三方面想；预处理从缺失异常、缩放、编码想。",
    };
  }
  if (/回归.*分类|分类.*回归/.test(signal.title)) {
    return {
      ...base,
      type: "choice",
      question: "下列关于回归任务与分类任务的说法，哪一项正确？",
      options: [
        "A. 回归预测连续值，分类预测离散类别",
        "B. 回归只能用于无监督学习",
        "C. 分类的输出一定是连续实数",
        "D. 回归与分类不需要标签",
      ],
      answer: "A",
      keyPoints: ["回归连续", "分类离散"],
      hint: "看输出空间是连续数值还是类别标签。",
    };
  }
  return null;
}

// Match what the question actually tests. A label like “简答题” or an
// academic example involving exam scores is not itself a reason to reject it.
export function examLogistics(task: Pick<QuizQuestion, "question" | "answer">) {
  const text = (task.question + "\n" + task.answer).replace(/[^\S\n]/g, "");
  return (
    /(?:考试|期末|期中|试卷|考核).{0,12}(?:题型|题量|开卷|闭卷|占比|占总评|分值|分数分配|时间安排|地点|范围|形式|方式|带电脑|现场编程)/.test(
      text,
    ) ||
    /(?:有哪些|包括哪些|哪几种|什么)题型|(?:单选|多选)题?[、，,和或及](?:单选|多选|判断|简答)题?/.test(
      text,
    ) ||
    /(?:指定教材|复习依据|复习范围|复习资料|考试安排|考核要求|考试要求)|复习.{0,15}(?:以.+为主|背诵|背公式|看课件)|(?:考试|期末|老师).{0,14}(?:要不要背|需要背|要求背|不用背|不考|考哪些|会考什么)/.test(
      text,
    )
  );
}

export const quizFingerprint = (q: QuizQuestion) => hash(canonical(q.question));

export function buildQuiz(
  all: Item[],
  state: State,
  options: QuizOptions = {},
): QuizSession {
  const count = Math.min(20, Math.max(1, Math.floor(options.count || 5)));
  const topic = normalize(options.topic?.trim() || "");
  const { ranges } = options;
  const mode = ranges ? "materials" : options.mode || "mixed";
  const previous = state.agent?.quiz;

  const recent = [
    ...new Set([
      ...(previous?.questions || []).map(quizFingerprint),
      ...(previous?.recent || []),
    ]),
  ].slice(0, 120);
  const pool: {
    task: QuizQuestion;
    group: string;
    priority: number;
    age: number;
    topicKey: string;
  }[] = [];
  function add(task: QuizQuestion, group: string, priority: number) {
    if (examLogistics(task)) return;
    const age = recent.indexOf(quizFingerprint(task));
    pool.push({
      task,
      group,
      priority,
      topicKey: canonical(task.topic),
      age: age < 0 ? Infinity : age,
    });
  }
  if (mode !== "materials") {
    activeExamSignals(state).forEach((signal, i) => {
      if (
        topic &&
        !normalize(
          [signal.title, signal.summary, ...signal.keywords].join(" "),
        ).includes(topic)
      )
        return;
      const task = questionFromSignal(signal, i);
      if (task)
        add(
          task,
          "signals",
          signal.kind === "candidate_question"
            ? 0
            : signal.kind === "candidate_topic"
              ? 1
              : 4,
        );
    });
  }
  if (mode !== "signals") {
    const pages = quizPages(all, state, ranges);
    for (const card of studyDeck(pages, state)) {
      const q = cardQuiz(card);
      if (
        !q.question.trim() ||
        !q.answer.trim() ||
        genericQuestion(q.question) ||
        (topic &&
          !normalize([q.topic, q.question, q.answer].join(" ")).includes(topic))
      )
        continue;
      // Fragments and broken OCR symbols are not usable reference answers.
      if (
        /[�\uE000-\uF8FF]/.test(q.question + q.answer) ||
        /\b(?:is|are|that|then|of|the|and|which|to|from|for|with|or|by|on)$/i.test(
          q.answer.trim(),
        ) ||
        (/^(?:课件中，哪一项对应|根据这段描述判断对应的概念|哪一个概念符合描述)/.test(
          q.question,
        ) &&
          canonical(q.question.split(/[“：]/)[1] || "").length < 18)
      )
        continue;
      const range = ranges?.find(
        (r) => r.docId === card.d.id && card.i >= r.from && card.i <= r.to,
      );
      const priority =
        card.m.question || card.card?.nodeId
          ? -6
          : /^(?:课件中，哪一项对应|根据这段描述判断对应的概念|哪一个概念符合描述)/.test(
                q.question,
              )
            ? 4
            : q.exactFormula
              ? 3
              : 1;
      add(q, range ? JSON.stringify(range) : card.d.id, priority);
    }
  }
  const questions: QuizQuestion[] = [];
  const groups = new Map<string, number>(),
    angles = new Map<string, number>(),
    topics = new Map<string, number>();
  const bump = (map: Map<string, number>, key: string) =>
    map.set(key, (map.get(key) || 0) + 1);
  // Round-robin across selected chapters. Within a chapter prefer new angles,
  // different topics and unseen questions, including previously skipped sets.
  const used = new Set<string>();
  while (questions.length < count && pool.length) {
    let best = -1,
      cost = Infinity;
    for (const [
      i,
      { task, group, priority, age, topicKey },
    ] of pool.entries()) {
      const score =
        (age === Infinity ? 0 : 10000 - age) +
        (groups.get(group) || 0) * 100 +
        (topics.get(topicKey) || 0) * 15 +
        (angles.get(task.angle || task.type) || 0) * 2 +
        priority;
      if (score < cost) {
        best = i;
        cost = score;
      }
    }
    const { task, group } = pool.splice(best, 1)[0];
    const key = quizFingerprint(task);
    if (used.has(key) || questions.some((x) => duplicate(x, task))) continue;
    used.add(key);
    questions.push(task);
    bump(groups, group);
    bump(topics, canonical(task.topic));
    bump(angles, task.angle || task.type);
  }
  return {
    ...quizSession(questions),
    options: { ...options, mode, count },
    recent,
  };
}

// Old sessions store the full text of each question. Rebuild only ungraded
// logistics slots, without changing the IDs of the other cards or their drafts.
export function restoreQuiz(state: State, getItems: () => Item[]): State {
  const quiz = state.agent?.quiz;
  if (quiz?.status !== "answering") return state;
  const graded = new Set(
    quiz.answers.filter((a) => !a.skipped).map((a) => a.questionId),
  );
  const invalid = new Set(
    quiz.questions
      .filter((q) => !graded.has(q.id) && examLogistics(q))
      .map((q) => q.id),
  );
  if (!invalid.size) return state;
  const all = getItems();
  if (!all.length) return state;
  // Legacy sessions have no scope metadata. Replace teacher examples only
  // with examples from the saved classroom signals in that case.
  const options =
    quiz.options ??
    (quiz.questions.every((q) => !invalid.has(q.id) || q.signalId)
      ? { mode: "signals" as const }
      : {});
  const pool = buildQuiz(all, state, {
    ...options,
    count: 20,
  }).questions.filter(
    (q) =>
      !quiz.questions.some(
        (old) =>
          old.id === q.id ||
          (q.signalId && old.signalId === q.signalId) ||
          duplicate(old, q),
      ),
  );
  const questions: QuizQuestion[] = [];
  let index = 0;
  for (const [i, q] of quiz.questions.entries()) {
    if (i === quiz.index) index = questions.length;
    if (!invalid.has(q.id)) questions.push(q);
    else if (pool.length) {
      const match = pool.findIndex((item) => !!item.signalId === !!q.signalId);
      questions.push(pool.splice(Math.max(0, match), 1)[0]);
    }
  }
  const next: QuizSession = {
    ...quiz,
    questions,
    answers: quiz.answers.filter((a) => !invalid.has(a.questionId)),
    deferred: quiz.deferred?.filter((id) => !invalid.has(id)),
    index: Math.max(0, Math.min(index, questions.length - 1)),
    status: questions.length ? "answering" : "finished",
  };
  return { ...state, agent: { ...state.agent, quiz: next } };
}

export function quizSession(
  questions: QuizQuestion[],
  now = Date.now(),
): QuizSession {
  return {
    version: 1,
    id: now.toString(36),
    status: questions.length ? "answering" : "finished",
    questions,
    index: 0,
    answers: [],
    createdAt: now,
    updatedAt: now,
  };
}

export function questionText(
  question: QuizQuestion,
  index: number,
  total: number,
) {
  return `**第 ${index + 1}/${total} 题 · ${typeLabel[question.type]}题**\n\n${question.question}${
    question.options?.length ? "\n\n" + question.options.join("\n") : ""
  }`;
}

export function startQuizText(session: QuizSession) {
  if (!session.questions.length)
    return session.options?.ranges?.length === 0
      ? "没有唯一匹配到指定章节。请在“模拟作答”里选择课件和页码，原练习已保留。"
      : "这个范围还没有可用题目。可以扩大范围或给课件补充自测题。";
  return (
    `已按「${scopeLabel(session.options)}」生成 ${session.questions.length} 道模拟题。${session.questions.length < (session.options?.count || 0) ? "范围内可用的不同题目不足，已按实际数量出题。" : ""}可以在这里提问，回车不会判分。答题请点输入框上方的提交按钮，也可以到“模拟作答”继续。\n\n` +
    questionText(session.questions[0], 0, session.questions.length)
  );
}

const clean = (value: string) =>
  value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s，。；、,.!?！？:：]/g, "");

function choiceLetters(value: string) {
  return [...new Set(value.toUpperCase().match(/[A-H]/g) || [])]
    .sort()
    .join("");
}

export function gradeQuizAnswer(question: QuizQuestion, input: string) {
  if (question.exactFormula) {
    const compact = (value: string) =>
      value
        .trim()
        .replace(/^\$+|\$+$/g, "")
        .replace(/\s+/g, "");
    const correct = compact(input) === compact(question.answer);
    return { correct, score: Number(correct) };
  }
  const answer = clean(input);
  if (!answer) return { score: 0, correct: false };
  if (question.type === "choice") {
    const expected = choiceLetters(question.answer);
    const actual = choiceLetters(input);
    const correct = actual === expected;
    return { score: correct ? 1 : 0, correct };
  }
  if (question.type === "true_false") {
    const expected = /正确/.test(question.answer) ? "true" : "false";
    const actual = /^(?:对|正确|是|true|t)$/.test(answer)
      ? "true"
      : /^(?:错|错误|否|false|f)$/.test(answer)
        ? "false"
        : "";
    return { score: actual === expected ? 1 : 0, correct: actual === expected };
  }
  if (question.ordered) {
    const parts = input
      .trim()
      .split(/[、，,；;\n]|\s+(?:and|then)\s+|和|与|以及|分别是/i)
      .map(clean)
      .filter(Boolean);
    const hits = question.keyPoints.filter((point, i) =>
      point.split("|").some((x) => clean(x) === parts[i]),
    ).length;
    const correct =
      parts.length === question.keyPoints.length && hits === parts.length;
    return {
      correct,
      score: correct ? 1 : Math.min(0.5, hits / question.keyPoints.length),
    };
  }
  const hits = question.keyPoints.filter((point) =>
    point
      .split("|")
      .map(clean)
      .some((alternative) => {
        if (alternative === "监督学习" || alternative === "supervisedlearning")
          return answer
            .replace(/无监督学习|unsupervisedlearning/g, "")
            .includes(alternative);
        return alternative && answer.includes(alternative);
      }),
  );
  const score = question.keyPoints.length
    ? hits.length / question.keyPoints.length
    : answer.length >= 8
      ? 0.7
      : 0;
  return { score, correct: score >= 0.55 };
}

// Only a question actually presented in this chat owns a submit action.
// An unfinished session on the practice page is not a chat mode.
export function chatQuiz(state: State) {
  const quiz = state.agent?.quiz;
  if (quiz?.status !== "answering") return;
  const task = quiz.questions[quiz.index];
  if (!task || quiz.answers.some((a) => a.questionId === task.id && !a.skipped))
    return;
  const shown = [...state.chat]
    .reverse()
    .find((m) => m.agent?.intent === "quiz")?.quizTurn;
  if (shown?.sessionId === quiz.id && shown.questionId === task.id) return quiz;
}

export function quizCommand(input: string) {
  const command = input.trim().replace(/[。！!\s]/g, "");
  if (/^(?:退出|结束|停止)(?:模拟|测验|练习)$/.test(command)) return "end";
  if (/^(?:提示|给点提示|不知道方向)$/.test(command)) return "hint";
  if (/^(?:跳过|不会|不知道|没思路)$/.test(command)) return "skip";
}

// Grade on an explicit submit action only. Free text can be a request for
// help even when it contains every key point or has no question mark.
export function isQuizResponse(
  session: QuizSession,
  input: string,
  action: "ask" | "submit" = "ask",
) {
  const task = session.questions[session.index];
  if (!task || session.status !== "answering" || !input.trim()) return false;
  if (session.answers.some((a) => a.questionId === task.id && !a.skipped))
    return false;
  if (action === "submit") return true;
  const command = quizCommand(input);
  return (
    command === "end" ||
    command === "hint" ||
    (command === "skip" && /^跳过[。！!\s]*$/.test(input.trim()))
  );
}

export function answerQuiz(
  session: QuizSession,
  input: string,
  now = Date.now(),
  modelGrade?: { score: number; correct: boolean; feedback: string },
  stay = false,
) {
  const command = input.trim();
  const control = stay ? undefined : quizCommand(command);
  if (control === "end")
    return {
      session: { ...session, status: "finished" as const, updatedAt: now },
      reply: "模拟对答已结束。本次作答记录仍保存在当前工作区。",
      finished: true,
    };
  const question = session.questions[session.index];
  if (!question)
    return { session, reply: "当前没有待回答的题目。", finished: true };
  if (control === "hint")
    return { session, reply: `提示：${question.hint}`, finished: false };
  const skipped = control === "skip";
  if (
    session.status === "finished" ||
    session.answers.some((a) => a.questionId === question.id && !a.skipped)
  )
    return {
      session,
      reply: "这道题已提交，请选择其他未答题。",
      finished: session.status === "finished",
    };
  const result = skipped
    ? { score: 0, correct: false }
    : modelGrade || gradeQuizAnswer(question, command);
  const percent = Math.round(result.score * 100);
  const feedback = modelGrade?.feedback
    ? modelGrade.feedback
    : result.correct
      ? `答对了，匹配度 ${percent}%。`
      : result.score >= 0.3
        ? `还差一点，匹配度 ${percent}%。建议补充遗漏的关键点。`
        : skipped
          ? "这题先跳过，下面给出参考作答。"
          : `这题没有答到主要关键点，匹配度 ${percent}%。`;
  const answer = {
    ...(skipped ? { skipped: true } : {}),
    questionId: question.id,
    text: command,
    score: result.score,
    correct: result.correct,
    feedback,
    at: now,
  };
  const answers = [
    ...session.answers.filter((a) => a.questionId !== question.id),
    answer,
  ];
  const pending = session.questions
    .map((q, i) => ({ q, i }))
    .filter(({ q }) => !answers.some((a) => a.questionId === q.id));
  const finished = !stay && !pending.length;
  const index = stay
    ? session.index
    : ((pending.find((x) => x.i > session.index) || pending[0])?.i ??
      session.questions.length);
  const next: QuizSession = {
    ...session,
    status: finished ? "finished" : "answering",
    index,
    answers,
    deferred: session.deferred?.filter((id) => id !== question.id),
    updatedAt: now,
  };
  let reply = `${feedback}\n\n**参考作答：** ${question.answer}`;
  if (finished) {
    const score = Math.round(
      (answers.reduce((sum, row) => sum + row.score, 0) / answers.length) * 100,
    );
    const weak = answers
      .filter((row) => !row.correct)
      .map(
        (row) => session.questions.find((q) => q.id === row.questionId)?.topic,
      )
      .filter(Boolean);
    reply +=
      `\n\n本轮完成：综合匹配度 **${score}%**，答对 ${answers.filter((x) => x.correct).length}/${answers.length} 题。` +
      (weak.length
        ? `\n建议回看：${weak.join("、")}。`
        : "\n重点掌握得不错，可以换一组题继续。");
  } else if (!stay) {
    reply += `\n\n---\n\n${questionText(next.questions[index], index, next.questions.length)}`;
  }
  return { session: next, reply, finished };
}

export async function gradeQuizWithModel(
  question: QuizQuestion,
  input: string,
  ask: (prompt: string) => Promise<string>,
) {
  const response = await ask(
    [
      "你是严格但友好的课程阅卷助手。根据参考要点评价学生作答，允许同义表达，不要求逐字一致；如果学生答对了核心含义就给分。",
      '只返回 JSON：{"score":0到1的小数,"correct":true或false,"feedback":"不超过90字，说明答对了什么和还缺什么"}。',
      `题目：${question.question}`,
      `应覆盖的要点：${question.keyPoints.join("；")}`,
      `参考作答：${question.answer}`,
      `学生作答：${input}`,
    ].join("\n"),
  );
  const start = response.indexOf("{"),
    end = response.lastIndexOf("}");
  if (start < 0 || end <= start) return undefined;
  const data = JSON.parse(response.slice(start, end + 1));
  if (
    typeof data.score !== "number" ||
    typeof data.correct !== "boolean" ||
    typeof data.feedback !== "string" ||
    !data.feedback.trim()
  )
    return undefined;
  const score = Math.max(0, Math.min(1, data.score));
  return {
    score,
    correct: data.correct,
    feedback: data.feedback.replace(/\s+/g, " ").trim().slice(0, 120),
  };
}
