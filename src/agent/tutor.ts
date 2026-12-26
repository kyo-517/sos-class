import { studyDeck, cardQuiz, duplicate, diverse } from "./deck.ts";
import type { Item, State } from "../core.ts";
import { normalize } from "../retrieve.ts";
import { activeExamSignals } from "./exam-signals.ts";
import type { QuizQuestion, QuizSession } from "./types.ts";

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
  signal: {
    id: string;
    title: string;
    summary: string;
    keywords: string[];
    evidence: { key: string }[];
  },
  index: number,
): QuizQuestion | null {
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
        "老师把随机森林与 GBDT 的对比列为简答题候选。请至少从并行性、树之间的依赖关系、样本权重和最终输出四个方面说明区别。",
      answer:
        "随机森林可并行训练，各树相对独立，最终投票或取平均；GBDT 串行训练，后一棵树依赖前面模型的误差，最终累加各树结果。随机森林通过有放回采样，样本权重基本相同；GBDT 的样本权重由上一轮误差决定。",
      keyPoints: [
        "并行|独立",
        "投票|平均",
        "串行|依赖|上一轮|上一棵",
        "累加|相加|累计|残差",
        "样本权重|权重|权值",
        "误差|残差",
      ],
      hint: "按“怎么训练、树之间有没有关系、样本怎么加权、最后怎么合成”四个维度回答。",
    };
  }
  if (/ROC/i.test(signal.title)) {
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
        "操作系统期末把进程同步与互斥列为大题。请说明互斥关系与同步关系分别解决什么问题、对应信号量通常怎样设置初值，并各举一个例子。",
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
  if (/简单计算|复杂.*公式/.test(signal.title)) {
    return {
      ...base,
      type: "true_false",
      question:
        "判断：既然课程覆盖很多机器学习公式，考试复习时应优先逐字背诵所有复杂推导和复杂公式。",
      options: ["正确", "错误"],
      answer: "错误",
      keyPoints: ["错误", "简单计算", "理解", "适用条件"],
      hint: "回忆老师对简答题计算量和复杂公式的原话。",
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
  if (/题型/.test(signal.title)) {
    return {
      ...base,
      type: "choice",
      question: "老师明确提到的考试题型包括哪些？（多选）",
      options: [
        "A. 单选题",
        "B. 多选题",
        "C. 判断题",
        "D. 简答题",
        "E. 上机编程题",
      ],
      answer: "A、B、C、D",
      keyPoints: ["A", "B", "C", "D"],
      hint: "老师明确说不要求带电脑现场编程。",
    };
  }
  if (/课件.*复习依据/.test(signal.title)) {
    return {
      ...base,
      type: "true_false",
      question:
        "判断：这门课有指定教材，复习时应以推荐教材而不是课件为主要依据。",
      options: ["正确", "错误"],
      answer: "错误",
      keyPoints: ["课件为主", "没有指定教材"],
      hint: "回忆老师对教材和课件关系的说明。",
    };
  }
  return null;
}

function fallbackQuestions(
  all: Item[],
  state: State,
  topic: string,
): QuizQuestion[] {
  const cards = studyDeck(all, state)
    .filter(
      (x) =>
        x.question &&
        x.answer &&
        ["pdf", "pptx", "docx", "md"].includes(x.d.ext) &&
        x.title.length >= 3 &&
        x.title.length <= 42 &&
        !/[？?]$|^(?:为什么|如何|怎么|请大家|What\s)/i.test(x.title) &&
        !/^\d{4}-\d{4}|fang\s*yu|期中复习/i.test(x.title) &&
        !/^(?:主要内容|主要知识点|课程主要内容|本节小结|复习|随堂练习|基本原理部分|操作系统)$/.test(
          x.title.replace(/\s/g, ""),
        ) &&
        (!topic ||
          normalize([x.title, x.question, x.answer].join(" ")).includes(
            normalize(topic),
          )) &&
        x.d.course !== "实验" &&
        !/自动自测|精选自测|字幕|逐字稿|实验报告|实验[一二三四五六七八九十\d]|guidance/i.test(
          x.d.name + " " + x.d.course,
        ),
    )
    .sort(
      (a, b) =>
        Number(!!b.m.wrong) - Number(!!a.m.wrong) ||
        Number(b.seen) - Number(a.seen),
    );
  return diverse(cards.map(cardQuiz));
}

export function buildQuiz(
  all: Item[],
  state: State,
  options: { count?: number; topic?: string } = {},
): QuizSession {
  const count = Math.min(8, Math.max(1, options.count || 5));
  const topic = options.topic?.trim() || "";
  let signals = activeExamSignals(state);
  if (topic)
    signals = signals.filter((signal) =>
      normalize(
        signal.title + " " + signal.summary + " " + signal.keywords.join(" "),
      ).includes(normalize(topic)),
    );
  const priority = signals.slice().sort((a, b) => {
    const order = (title: string) =>
      /随机森林/.test(title)
        ? 0
        : /ROC/i.test(title)
          ? 1
          : /同步与互斥|PV\s*操作/.test(title)
            ? 2
            : /一定会考|最后几次课/.test(title)
              ? 3
              : /简单计算/.test(title)
                ? 4
                : /非线性/.test(title)
                  ? 5
                  : /近期作业/.test(title)
                    ? 6
                    : /进程管理.*文件管理|进程切换/.test(title)
                      ? 7
                      : /回归.*分类/.test(title)
                        ? 8
                        : /题型/.test(title)
                          ? 9
                          : 10;
    return order(a.title) - order(b.title);
  });
  const questions: QuizQuestion[] = [];
  const deferred: QuizQuestion[] = [];
  const previous = state.agent?.quiz;
  const solved = new Set(
    previous?.status === "finished"
      ? previous.answers
          .filter((a) => a.correct)
          .map(
            (a) =>
              previous.questions.find((q) => q.id === a.questionId)?.question,
          )
      : [],
  );
  const seen = new Set<string>();
  function add(question: QuizQuestion) {
    const key = normalize(question.question);
    if (
      !key ||
      seen.has(key) ||
      questions.some((x) => duplicate(x, question)) ||
      deferred.some((x) => duplicate(x, question))
    )
      return;
    seen.add(key);
    (solved.has(question.question) ? deferred : questions).push(question);
  }
  for (const [index, signal] of priority.entries()) {
    const question = questionFromSignal(signal, index);
    if (question) add(question);
    if (questions.length >= count) break;
  }
  if (questions.length < count)
    for (const question of fallbackQuestions(all, state, topic)) {
      add(question);
      if (questions.length >= count) break;
    }
  return quizSession([...questions, ...deferred].slice(0, count));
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
    return "当前没有可用于出题的重点。请先检索并保存一些课堂考情线索或复习卡片。";
  return (
    `已根据课堂考情线索和当前复习资料生成 ${session.questions.length} 道模拟题。建议点左侧“模拟作答”进入专用页面；也可以直接在这里回答。\n\n` +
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

export function isQuizResponse(session: QuizSession, input: string) {
  const command = input.trim().replace(/[。！!\s]/g, "");
  if (
    /^(?:提示|给点提示|不知道方向|跳过|不会|不知道|没思路|退出|结束|停止)(?:模拟|测验|练习)?$/.test(
      command,
    )
  )
    return true;
  // Questions and commands for other Agent tools must retain their normal
  // route even while a quiz is waiting for an answer.
  if (
    /哪些|什么|为什么|怎么|如何|哪一|帮我|给我|搭建|框架|知识图谱|考试重点|考情线索|回放里|老师.*(?:提过|说过)|生成.{0,6}(?:题|模拟)|重新开始|换一组|查看.*(?:本|错题|进度)|记住|忘记|错题本/.test(
      input,
    )
  )
    return false;
  const question = session.questions[session.index];
  if (!question) return false;
  const answer = clean(input);
  if (question.type === "choice")
    return (
      /^[a-h]+$/.test(answer) ||
      !!question.options?.some((option) => {
        const text = clean(option.replace(/^[A-H][.、．:]?\s*/, ""));
        return text.length >= 2 && (answer === text || answer.includes(text));
      })
    );
  if (question.type === "true_false")
    return /^(?:对|正确|是|错|错误|否|true|false|t|f)$/.test(answer);
  return answer.length >= 1;
}

export function answerQuiz(
  session: QuizSession,
  input: string,
  now = Date.now(),
  modelGrade?: { score: number; correct: boolean; feedback: string },
) {
  const command = input.trim();
  if (
    /^(?:退出|结束|停止)(?:模拟|测验|练习)$/.test(
      command.replace(/[。！!\s]/g, ""),
    )
  )
    return {
      session: { ...session, status: "finished" as const, updatedAt: now },
      reply: "模拟对答已结束。本次作答记录仍保存在当前工作区。",
      finished: true,
    };
  const question = session.questions[session.index];
  if (!question)
    return { session, reply: "当前没有待回答的题目。", finished: true };
  if (/^(?:提示|给点提示|不知道方向)$/.test(command.replace(/[。！!\s]/g, "")))
    return { session, reply: `提示：${question.hint}`, finished: false };
  const skipped = /^(?:跳过|不会|不知道|没思路)$/.test(
    command.replace(/[。！!\s]/g, ""),
  );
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
  const answers = [...session.answers, answer];
  const index = session.index + 1;
  const finished = index >= session.questions.length;
  const next: QuizSession = {
    ...session,
    status: finished ? "finished" : "answering",
    index,
    answers,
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
  } else {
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
