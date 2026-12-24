import type { Item, State } from "../core.ts";
import { normalize } from "../retrieve.ts";
import type {
  ExamSignal,
  ExamSignalKind,
  ExamSignalStrength,
} from "./types.ts";

const strengthRank = { emphasis: 0, likely: 1, explicit: 2 };
const strengthLabel = {
  explicit: "老师明确提及",
  likely: "可能考查",
  emphasis: "课堂强调",
};

function hash(value: string) {
  let result = 2166136261;
  for (let i = 0; i < value.length; i++) {
    result ^= value.charCodeAt(i);
    result = Math.imul(result, 16777619);
  }
  return (result >>> 0).toString(36);
}

export const isExamSignalQuery = (query: string) =>
  /考试|会考|要考|必考|考什么|怎么考|题型|押题|考情|送分题|重点.*(?:内容|复习)|复习重点|老师.*(?:提过|强调|说).*(?:考|重点)/.test(
    query,
  );

export function examSignalProbes(query: string) {
  if (!isExamSignalQuery(query)) return [];
  return [
    query,
    "说不定考试要考 送分题 ROC 画图",
    "考试简答题 简单计算 复杂公式 题型",
    "选择题 判断题 举例 增加非线性 数据预处理",
  ];
}

export const examSignalStrengthLabel = (value: ExamSignalStrength) =>
  strengthLabel[value];

function quoteAround(raw: string, index: number, size = 210) {
  const start = Math.max(0, index - Math.floor(size * 0.38));
  return raw
    .slice(start, start + size)
    .replace(/\s+/g, " ")
    .trim();
}

type SignalRule = {
  id: string;
  kind: ExamSignalKind;
  strength: ExamSignalStrength;
  title: string;
  summary: string;
  keywords: string[];
  match: (text: string) => RegExpMatchArray | null;
};

const rules: SignalRule[] = [
  {
    id: "question-format",
    kind: "question_type",
    strength: "explicit",
    title: "考试题型：单选、多选、判断、简答",
    summary:
      "老师直接说明课程考试包含四类题型，复习时要覆盖概念辨析和书面表达。",
    keywords: ["单选题", "多选题", "判断题", "简答题", "题型"],
    match: (text) =>
      text.match(
        /四大类[^。]{0,80}单选题[^。]{0,50}多选题[^。]{0,50}判断题[^。]{0,50}简答题/,
      ),
  },
  {
    id: "short-answer-calculation",
    kind: "question_type",
    strength: "explicit",
    title: "简答题可能有简单计算，不要求背特别复杂的公式",
    summary:
      "老师说明会有少量简单计算，但不需要死记特别复杂的公式；优先理解公式用途和适用条件。",
    keywords: ["简答题", "简单计算", "复杂公式", "公式"],
    match: (text) =>
      text.match(
        /简答题[^。]{0,100}计算|简单的计算[^。]{0,120}复杂的公式|不需要[^。]{0,30}背[^。]{0,30}复杂的公式/,
      ),
  },
  {
    id: "no-live-coding",
    kind: "question_type",
    strength: "explicit",
    title: "不要求现场写代码，可能判断大致输入输出",
    summary:
      "老师说明不会带电脑现场编程，伪代码或具体代码不是主要作答要求；选择题可能判断算法的大致输入输出。",
    keywords: ["代码", "伪代码", "选择题", "输入输出"],
    match: (text) =>
      text.match(
        /不会让你们[^。]{0,20}带电脑|伪代码[^。]{0,30}(?:不太会|不会)|有可能会有选择题[^。]{0,100}输入什么样子/,
      ),
  },
  {
    id: "rf-gbdt-short-answer",
    kind: "candidate_question",
    strength: "likely",
    title: "简答题候选：随机森林与 GBDT 的区别",
    summary:
      "老师提到后续简答题可能类似此题；重点比较并行/串行、基学习器之间的关系、样本权重和最终聚合方式。",
    keywords: [
      "随机森林",
      "GBDT",
      "梯度提升决策树",
      "并行",
      "串行",
      "样本权重",
      "集成学习",
    ],
    match: (text) =>
      /简答题/.test(text) &&
      /随机森林/.test(text) &&
      /梯度提升|GBDT|叉几bo/i.test(text)
        ? text.match(/简答题/)
        : null,
  },
  {
    id: "roc-drawing",
    kind: "candidate_question",
    strength: "likely",
    title: "可能要求画 ROC 曲线并判断理想模型位置",
    summary:
      "老师明确说“说不定考试要考”，要求根据样本标签与预测值画 ROC；还需掌握理想模型位于左上角。",
    keywords: ["ROC", "AUC", "TPR", "FPR", "分类性能评价", "曲线"],
    match: (text) =>
      /说不定考试要考/.test(text) && /ROC|IOC曲线/i.test(text)
        ? text.match(/说不定考试要考[\s\S]{0,180}/) || [text]
        : null,
  },
  {
    id: "regression-classification",
    kind: "candidate_question",
    strength: "likely",
    title: "简答题示例：回归与分类任务的区别",
    summary:
      "老师用回归输出是离散还是连续、回归和分类的主要区别举例，说明简答题可能从基本概念和任务差异出题。",
    keywords: ["回归", "分类", "离散", "连续", "监督学习"],
    match: (text) =>
      /简答题/.test(text) && /回归和分类|回归任务[^。]{0,40}离散/.test(text)
        ? text.match(/简答题[\s\S]{0,220}/) || [text]
        : null,
  },
  {
    id: "nonlinear-preprocessing-examples",
    kind: "candidate_topic",
    strength: "likely",
    title: "选择/判断示例：增加非线性的方法与数据预处理",
    summary:
      "老师举例可能以选择题或判断题出现：增加非线性的方法、数据预处理的方式及作用。题目不会与举例完全一样。",
    keywords: [
      "非线性",
      "激活函数",
      "数据预处理",
      "预处理",
      "选择题",
      "判断题",
    ],
    match: (text) =>
      /选择题|判断题/.test(text) && /增加.{0,3}线性|预处理/.test(text)
        ? text.match(/增加[\s\S]{0,190}/) || [text]
        : null,
  },
  {
    id: "final-class-examples",
    kind: "candidate_question",
    strength: "explicit",
    title: "最后几次课反复讲的例子直接对应考试题",
    summary:
      "老师明确说后几次课几乎每节都在讲考试题，例子体现考试使用的分析方式；应遮住答案独立重做，不要只浏览步骤。",
    keywords: ["最后几次课", "例子", "例题", "考试题", "分析方式"],
    match: (text) =>
      /(?:最后这几次课|后面几次课每一节课都会讲例子|这些例子[^。]{0,40}讲考试题|每节课都在讲考试题)/.test(
        text,
      )
        ? text.match(/最后这几次课|后面几次课每一节课都会讲例子|这些例子/) || [
            text,
          ]
        : null,
  },
  {
    id: "named-final-must-exam",
    kind: "candidate_question",
    strength: "explicit",
    title: "老师点名：临下课前最后一道例题一定会考",
    summary:
      "收尾时老师直接说“今天最后这个题目一定会考”，要求把例题每一步都看懂并知道为什么。须回到该课回放和末尾例题逐步核对。",
    keywords: ["最后一道例题", "一定会考", "每一步", "综合例题"],
    match: (text) =>
      /今天最后这个题目[^。]{0,20}一定会考|一定会考[^。]{0,30}(?:看懂|每一步)/.test(
        text,
      )
        ? text.match(/今天最后这个题目|一定会考/) || [text]
        : null,
  },
  {
    id: "recent-homework-review",
    kind: "candidate_topic",
    strength: "explicit",
    title: "近期作业要逐题回看，会滚动复习前面章节",
    summary:
      "老师要求近期作业认真完成并回看，作业会穿插进程管理、设备管理、文件管理等前面章节；作业内容本身就是后续复习材料。",
    keywords: ["近期作业", "作业", "进程管理", "设备管理", "文件管理"],
    match: (text) =>
      /这几次下发的作业好好去做|最近我留的作业[^。]{0,80}前面|每一次作业都会有前面|作业里面凡有所有出现的题目/.test(
        text,
      )
        ? text.match(/最近我留的作业|这几次下发的作业|作业里面凡有/) || [text]
        : null,
  },
  {
    id: "final-process-file-split",
    kind: "candidate_topic",
    strength: "explicit",
    title: "期末重头戏：进程管理与文件管理约各占一半",
    summary:
      "老师在进程管理复习课明确说期末内容大致一半是进程管理、一半是文件管理，应先保证这两部分的主干复习。",
    keywords: ["进程管理", "文件管理", "期末", "复习"],
    match: (text) =>
      /期末的内容其实就是一半[^。]{0,20}进程[^。]{0,30}一半[^。]{0,20}文件/.test(
        text,
      )
        ? text.match(/期末的内容其实就是一半/) || [text]
        : null,
  },
  {
    id: "process-priority-calculation",
    kind: "candidate_topic",
    strength: "explicit",
    title: "期末还会涉及进程切换、调度状态与进程优先数计算",
    summary:
      "老师在最后几次课提到期末前面章节仍会考进程切换、调度状态和进程优先值计算，不能只复习最后文件系统部分。",
    keywords: ["进程切换", "调度状态", "进程优先数", "优先值计算", "调度"],
    match: (text) =>
      /期末考试还有前面[^。]{0,120}(?:进程|晋程)切换[^。]{0,120}(?:优先值|晋升优先值)的计算/.test(
        text,
      )
        ? text.match(/期末考试还有前面/) || [text]
        : null,
  },
  {
    id: "pv-partial-credit",
    kind: "candidate_topic",
    strength: "explicit",
    title: "PV 操作大题按关键步骤给分，不要空题",
    summary:
      "老师明确说 PV 操作大题的过程有分；即使写不出完整代码，也应先指出互斥、同步关系并尽量写出关键步骤。",
    keywords: ["PV操作", "大题", "互斥", "同步", "步骤分"],
    match: (text) =>
      /PV操作[^。]{0,40}(?:过程都是有分|大题)|互斥的关系[^。]{0,30}有一份|完整.{0,8}代码[^。]{0,30}放弃/.test(
        text,
      )
        ? text.match(/PV操作|互斥的关系/) || [text]
        : null,
  },
  {
    id: "sync-mutex-final-big-question",
    kind: "candidate_question",
    strength: "explicit",
    title: "进程同步与互斥是期末必考大题",
    summary:
      "老师花两次课讲进程同步与互斥，并明确说这部分很重要、期末考试一定会考且是大题；应系统练习互斥与同步关系分析。",
    keywords: ["进程同步", "互斥", "同步", "大题", "PV操作"],
    match: (text) =>
      /同步.{0,12}互斥|互斥.{0,12}同步/.test(text) &&
      /期末考试也一定会考|一定是大题/.test(text)
        ? text.match(/期末考试也一定会考|一定是大题/) || [text]
        : null,
  },
  {
    id: "pv-high-value-big-question",
    kind: "candidate_question",
    strength: "explicit",
    title: "PV 操作会考大题且分值较高，要练多种场景",
    summary:
      "老师明确说 PV 操作很重要、一定会考大题且分值高，要求能根据场景设计 PV 伪代码；应作为操作系统大题专项练习。",
    keywords: ["PV操作", "大题", "伪代码", "同步", "互斥", "高分"],
    match: (text) =>
      /(?:PV|PP)操作/.test(text) &&
      /一定会(?:考试|是个大.{0,3}题)|分值很高/.test(text)
        ? text.match(/一定会考试|分值很高/) || [text]
        : null,
  },
  {
    id: "producer-consumer-gift",
    kind: "candidate_question",
    strength: "likely",
    title: "生产者消费者被老师称为 PV 送分题",
    summary:
      "老师用信箱通信例子说明，看似复杂的描述本质仍是生产者消费者；掌握该模型后属于应拿分的 PV 题。",
    keywords: ["生产者消费者", "PV操作", "信箱", "送分题"],
    match: (text) =>
      /生产者消费者/.test(text) && /送分(?:的一道题|题)/.test(text)
        ? text.match(/生产者消费者/) || [text]
        : null,
  },
  {
    id: "file-read-exam-questions",
    kind: "candidate_question",
    strength: "likely",
    title: "文件读写例题可能追问：是否预读、实际 IO 盘块数",
    summary:
      "老师在收尾例题中直接演示可能怎样追问：某次读操作是否预读、真正执行的磁盘 IO 有多少块，并要求追踪文件读写位置和文件长度。",
    keywords: ["文件读写", "预读", "磁盘IO", "盘块数", "读写位置", "文件长度"],
    match: (text) =>
      /还会考一些什么题目/.test(text) && /预读|盘块数/.test(text)
        ? text.match(/还会考一些什么题目/) || [text]
        : null,
  },
  {
    id: "slides-review-basis",
    kind: "review_basis",
    strength: "explicit",
    title: "考试占比较大，以课件为主要复习依据",
    summary:
      "老师说明课程没有指定教材，复习主要依据课件；影像中的推荐书用于补充，不替代课件。",
    keywords: ["课件", "考试", "教材", "复习"],
    match: (text) =>
      /没有这个指定的教材|没有指定教材/.test(text) && /课件为主/.test(text)
        ? text.match(/没有这个指定的教材[\s\S]{0,120}/) || [text]
        : null,
  },
];

export function extractExamSignals(
  refs: Item[],
  query: string,
  now = Date.now(),
): ExamSignal[] {
  if (!isExamSignalQuery(query)) return [];
  const found = new Map<string, ExamSignal>();
  for (const item of refs) {
    if (!item.stamp && !item.transcript) continue;
    if (/期中/.test(item.d.name + " " + item.title) && !/期中/.test(query))
      continue;
    const raw = (item.transcript || item.text).replace(/\s+/g, " ").trim();
    if (raw.length < 8) continue;
    let matched = false;
    for (const rule of rules) {
      const match = rule.match(raw);
      if (!match) continue;
      matched = true;
      const quote = quoteAround(raw, match.index || 0);
      const id = "e" + hash(rule.id);
      const signal = found.get(id) || {
        id,
        kind: rule.kind,
        strength: rule.strength,
        status: "active" as const,
        title: rule.title,
        summary: rule.summary,
        keywords: rule.keywords,
        evidence: [],
        createdAt: now,
        updatedAt: now,
      };
      if (
        !signal.evidence.some(
          (x) => x.key === item.key && x.quote.includes(quote.slice(0, 35)),
        )
      )
        signal.evidence.push({ key: item.key, time: item.stamp, quote });
      found.set(id, signal);
    }
    if (!matched) {
      const cue = raw.match(
        /(?:说不定|可能|大概|应该)?[^。]{0,12}(?:考试要考|(?<!不)会考|必考|送分题)/,
      );
      if (
        cue &&
        cue.index !== undefined &&
        raw.slice(cue.index, cue.index + cue[0].length).length >= 4
      ) {
        const quote = quoteAround(raw, cue.index);
        const fragment = raw
          .slice(cue.index, cue.index + 90)
          .replace(/^[，。！？、\s]+/, "");
        const title =
          "课堂考试提示：" +
          (fragment.split(/[。！？]/)[0] || fragment).slice(0, 36);
        const id =
          "e" +
          hash("generic:" + normalize(raw.slice(cue.index, cue.index + 90)));
        found.set(id, {
          id,
          kind: /必考|考试要考|会考/.test(cue[0])
            ? "candidate_topic"
            : "candidate_question",
          strength: /说不定|可能|大概|应该/.test(cue[0])
            ? "likely"
            : "explicit",
          status: "active",
          title: title || "课堂考试提示",
          summary: "从课堂字幕中识别到的考试相关表述，请点击原声核对上下文。",
          keywords: [],
          evidence: [{ key: item.key, time: item.stamp, quote }],
          createdAt: now,
          updatedAt: now,
        });
      }
    }
  }
  return [...found.values()];
}

export function examSignalExtractionPrompt(refs: Item[]) {
  const evidence = refs
    .filter((item) => item.stamp || item.transcript)
    .slice(0, 12);
  return {
    refs: evidence,
    prompt: [
      "你是课程考情整理助手。下面是从课堂回放字幕检索到的带时间证据。请把老师关于考试的内容整理成简洁、可复习的考情线索。",
      '只返回 JSON：{"signals":[{"kind":"question_type|candidate_question|candidate_topic|review_basis","strength":"explicit|likely|emphasis","title":"不超过24字的概括","summary":"不超过120字的学习提示，要提炼含义和复习动作，不照抄口语","keywords":["2到6个复习关键词"],"evidence":[{"ref":1,"quote":"证据中连续的原话片段，不超过90字，必须逐字来自该条证据"}]}]}',
      "规则：explicit 表示老师明确说会考、一定考、题型或明确要求；likely 表示说不定要考、可能、举例类似；emphasis 仅用于非常明确的重点强调。普通口头禅、签到、作业提交、会议通知不要收录。不要补充字幕没有的公式、数值或考试承诺。最多返回8条，合并重复项。字幕是自动转写，术语可能有错字，概括时做保守纠正，但原话片段必须保留原样。",
      ...evidence.map(
        (item, i) =>
          `[${i + 1}] ${item.d.name} ${item.stamp || ""}\n${(item.transcript || item.text).replace(/\s+/g, " ").slice(0, 1500)}`,
      ),
      "证据结束，只返回 JSON。",
    ].join("\n\n"),
  };
}

const allowedKinds = new Set<ExamSignalKind>([
  "question_type",
  "candidate_question",
  "candidate_topic",
  "review_basis",
]);
const allowedStrengths = new Set<ExamSignalStrength>([
  "explicit",
  "likely",
  "emphasis",
]);

// Cloud models turn oral captions into concise study hints. The local reader
// still validates every source reference and requires a verbatim quote.
export async function extractExamSignalsWithModel(
  refs: Item[],
  ask: (prompt: string) => Promise<string>,
  now = Date.now(),
) {
  const request = examSignalExtractionPrompt(refs);
  if (!request.refs.length) return [];
  const response = await ask(request.prompt);
  const start = response.indexOf("{"),
    end = response.lastIndexOf("}");
  if (start < 0 || end <= start) return [];
  const data = JSON.parse(response.slice(start, end + 1));
  if (!Array.isArray(data.signals)) return [];
  const signals: ExamSignal[] = [];
  for (const raw of data.signals.slice(0, 8)) {
    if (
      !raw ||
      !allowedKinds.has(raw.kind) ||
      !allowedStrengths.has(raw.strength) ||
      typeof raw.title !== "string" ||
      typeof raw.summary !== "string" ||
      !raw.title.trim() ||
      !raw.summary.trim()
    )
      continue;
    const evidence: ExamSignal["evidence"] = [];
    for (const row of Array.isArray(raw.evidence) ? raw.evidence : []) {
      const item = request.refs[Number(row?.ref) - 1];
      if (!item || typeof row.quote !== "string") continue;
      const quote = row.quote.replace(/\s+/g, " ").trim().slice(0, 140);
      const compact = (value: string) =>
        normalize(value).replace(/[\s\p{P}\p{S}]/gu, "");
      const source = compact(item.transcript || item.text);
      if (quote.length < 6 || !source.includes(compact(quote))) continue;
      if (!evidence.some((x) => x.key === item.key))
        evidence.push({ key: item.key, time: item.stamp, quote });
    }
    if (!evidence.length) continue;
    const title = raw.title.replace(/\s+/g, " ").trim().slice(0, 36);
    signals.push({
      id: "e" + hash(raw.kind + ":" + normalize(title)),
      kind: raw.kind,
      strength: raw.strength,
      status: "active",
      title,
      summary: raw.summary.replace(/\s+/g, " ").trim().slice(0, 180),
      keywords: (Array.isArray(raw.keywords) ? raw.keywords : [])
        .filter((x: unknown): x is string => typeof x === "string")
        .map((x: string) => x.trim())
        .filter((x: string) => x.length >= 2)
        .slice(0, 6),
      evidence,
      createdAt: now,
      updatedAt: now,
    });
  }
  return signals;
}

// If a structured extraction call is unavailable, the grounded answer has
// already done the summarization. Turn its cited numbered findings into
// editable signals, marked as paraphrases instead of verbatim captions.
export function extractSignalsFromAnswer(
  answer: string,
  refs: Item[],
  now = Date.now(),
): ExamSignal[] {
  const signals: ExamSignal[] = [];
  for (const rawLine of answer.split(/\r?\n/)) {
    const line = rawLine
      .replace(/^\s*(?:\d+[.、]|[-*•])\s*/, "")
      .replace(/\*\*/g, "")
      .trim();
    if (line.length < 12) continue;
    const citations = [...line.matchAll(/\[(\d{1,2})\]/g)]
      .map((match) => refs[Number(match[1]) - 1])
      .filter((item): item is Item => !!item && !!item.stamp);
    if (!citations.length) continue;
    const summary = line
      .replace(/\[\d{1,2}\]/g, "")
      .replace(
        /^\s*\d{4}-\d{2}-\d{2}\s*回放\s*\d{1,2}:\d{2}:\d{2}\s*[:：]?\s*/,
        "",
      )
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 180);
    const content = line
      .replace(
        /^\s*\d{4}-\d{2}-\d{2}\s*回放\s*\d{1,2}:\d{2}:\d{2}\s*[:：]?\s*/,
        "",
      )
      .replace(/\[\d{1,2}\]/g, "")
      .trim();
    const afterColon = content.replace(/^[^:：]{0,28}[:：]\s*/, "");
    const title = /不划重点|排除法/.test(content)
      ? "期末不划重点，按排除法复习"
      : /不用背|不需要.{0,6}背/.test(content)
        ? "老师说明无需死记的内容与考试提供方式"
        : /考纲为准|具体口径/.test(content)
          ? "正式复习范围以考纲和后续通知为准"
          : (afterColon.length >= 6 ? afterColon : content)
              .split(/[。；;！？]/)[0]
              .slice(0, 30);
    const kind: ExamSignalKind = /考纲|范围|复习依据/.test(content)
      ? "review_basis"
      : /题型|简答|选择|判断|计算/.test(content)
        ? "question_type"
        : "candidate_topic";
    const evidence = citations.slice(0, 3).map((item) => ({
      key: item.key,
      time: item.stamp,
      quote: summary,
      paraphrase: true,
    }));
    signals.push({
      id: "ea" + hash(kind + ":" + normalize(title)),
      kind,
      strength: /可能|说不定|若有|如果|不一定/.test(content)
        ? "likely"
        : "explicit",
      status: "active",
      title,
      summary,
      keywords: [
        ...new Set(
          (summary.match(/[\u3400-\u9fff]{2,8}|[a-zA-Z]{3,}/g) || [])
            .map((word) => word.trim())
            .filter((word) => word.length >= 2),
        ),
      ].slice(0, 6),
      evidence,
      createdAt: now,
      updatedAt: now,
    });
    if (signals.length >= 6) break;
  }
  return signals;
}

export function activeExamSignals(state: State) {
  return (state.agent?.examSignals?.signals || [])
    .filter((x) => x.status !== "dismissed")
    .sort(
      (a, b) =>
        Number(b.status === "confirmed") - Number(a.status === "confirmed") ||
        strengthRank[b.strength] - strengthRank[a.strength] ||
        b.updatedAt - a.updatedAt,
    );
}

export function mergeExamSignals(
  state: State,
  incoming: ExamSignal[],
  now = Date.now(),
) {
  const existing = state.agent?.examSignals?.signals || [];
  const byId = new Map(existing.map((x) => [x.id, x]));
  let added = 0,
    updated = 0;
  for (const signal of incoming) {
    const old = byId.get(signal.id);
    if (!old) {
      byId.set(signal.id, { ...signal, createdAt: now, updatedAt: now });
      added++;
      continue;
    }
    if (old.status === "dismissed") continue;
    const evidence = [...old.evidence];
    let changed = false;
    for (const row of signal.evidence) {
      const index = evidence.findIndex((x) => x.key === row.key);
      if (index < 0) {
        evidence.push(row);
        changed = true;
      } else if (
        !/考试|简答|选择|判断|考到|会考|要考/.test(evidence[index].quote) &&
        /考试|简答|选择|判断|考到|会考|要考/.test(row.quote)
      ) {
        evidence[index] = row;
        changed = true;
      }
    }
    if (strengthRank[signal.strength] > strengthRank[old.strength])
      changed = true;
    if (changed) {
      byId.set(signal.id, {
        ...old,
        strength:
          strengthRank[signal.strength] > strengthRank[old.strength]
            ? signal.strength
            : old.strength,
        evidence: evidence.slice(-8),
        updatedAt: now,
      });
      updated++;
    }
  }
  if (!added && !updated)
    return { state, added, updated, signals: activeExamSignals(state) };
  const next: State = {
    ...state,
    agent: {
      ...state.agent,
      examSignals: {
        version: 1,
        signals: [...byId.values()],
        updatedAt: now,
      },
    },
  };
  return { state: next, added, updated, signals: activeExamSignals(next) };
}

export function examSignalReply(signals: ExamSignal[]) {
  if (!signals.length)
    return "还没有保存的课堂考情线索。可以问“回放里老师提过哪些考试重点？”，我会检索并整理。";
  return (
    "已保存的课堂考情线索（来自回放字幕，不是官方考纲）：\n\n" +
    signals
      .map(
        (signal, i) =>
          `${i + 1}. **${signal.title}** · ${strengthLabel[signal.strength]}${signal.status === "confirmed" ? " · 已确认" : ""}\n${signal.summary}`,
      )
      .join("\n\n")
  );
}

export function examSignalPrompt(signals: ExamSignal[]) {
  if (!signals.length) return "";
  return [
    "已保存的课堂考情线索（老师口头提示，只是辅助重点，不是官方考纲；优先级低于考纲、复习要求和往年真题。只能在对应字幕证据已出现在本轮资料时引用它）：",
    ...signals
      .slice(0, 10)
      .map(
        (signal) =>
          `- ${signal.title}（${strengthLabel[signal.strength]}${signal.status === "confirmed" ? "，用户已确认" : ""}）：${signal.summary}`,
      ),
  ].join("\n");
}
