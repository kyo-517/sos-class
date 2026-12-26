export type GeneratedStudyCard = {
  explanation: string;
  keyPoints: string[];
  question: string;
  answer: string;
};

export type StudyCardSource = {
  course: string;
  title: string;
  context?: string;
  formula?: string[];
  ocr?: boolean;
  imagePending?: boolean;
  text: string;
};

const cleanText = (value: unknown) =>
  typeof value === "string" ? value.trim() : "";

function readableText(value: unknown) {
  return cleanText(value)
    .replace(/\r\n?/g, "\n")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^>\s?/gm, "")
    .replace(/\*\*([^*\n]+)\*\*/g, "$1")
    .trim();
}

function normalizeKeyPoints(value: unknown): string[] {
  const rows = Array.isArray(value)
    ? value
    : typeof value === "string"
      ? value.split(/\r?\n|[；;]/)
      : [];
  return rows
    .map((row) => readableText(row).replace(/^(?:[-*•·]|\d+[.、)])\s*/, ""))
    .filter(Boolean)
    .slice(0, 6);
}

export function studyCardPrompt(source: StudyCardSource): string {
  const formula = (source.formula || [])
    .map((value) => value.trim())
    .filter(Boolean)
    .slice(0, 16);
  return [
    "你是严谨的课程复习助教。请把下面这一页课程资料整理成一张可以独立学习的学习卡片。",
    "要求：",
    "1. explanation：用2—4段清晰中文讲清本页核心概念“是什么、为什么或怎样工作”，总长控制在700—1400字；公式要说明各符号含义、使用条件或几何意义。课件提取文字有断行、错字、上下标丢失时，要结合上下文纠正。公式使用 $...$ LaTeX。",
    "2. keyPoints：3—5条具体、可记、可检查的结论、条件或易错点，每条20—60字，不要重复空话。",
    "3. question：设计一道能检验本页核心内容的自测题，优先考查理解与应用，控制在160字以内；若本页是例题，可以改成同型变式。",
    "4. answer：给出这道题的直接参考答案、关键步骤和结果，控制在600字以内，不能只写“见课件”。",
    "5. 所有字段都用适合直接阅读的纯文本；讲解按自然段分开，步骤可用普通编号行。不要使用 Markdown 标题、加粗、表格或代码围栏。",
    "只能依据给定页面与可靠的学科知识解释，不要虚构课件里的事实、页码或考试结论；本页信息不足时，在对应内容中明确说明缺少什么。",
    source.imagePending
      ? "页面包含尚未识别的图片。只能说明提取到的文字有哪些，不能据此断言原页没有其他内容或公式。"
      : source.ocr
        ? "本页包含 OCR 结果，变量和公式可能误识别或遗漏。按正文篇幅和内容确定重点，区分页尾新标题与前文。无法核对的符号不要当作原式，未识别到的内容不能断言原页没有。"
        : "",
    '只输出一个合法的 JSON 对象，不要代码围栏或额外说明，格式为 {"explanation":"...","keyPoints":["..."],"question":"...","answer":"..."}，字符串中的换行使用 \\n。',
    "",
    `课程：${source.course}`,
    `页面标题：${source.title}`,
    source.context ? `章节位置：${source.context.slice(0, 500)}` : "",
    formula.length ? `已提取公式：${formula.join("；")}` : "",
    `页面原文：\n${source.text.trim().slice(0, 6000)}`,
  ]
    .filter(Boolean)
    .join("\n");
}

export function cardRepairPrompt(raw: string): string {
  return [
    "下面是一份学习卡内容，但格式不符合程序读取要求。",
    "请保留其中有用的学科内容，整理成一个合法 JSON 对象；不要输出代码围栏、解释或额外文字。",
    "必须包含非空字符串 explanation、question、answer，以及字符串数组 keyPoints；解释控制在1400字以内、答案控制在600字以内，公式使用 $...$ LaTeX。所有字段用纯文本和自然段，不要使用 Markdown 标题、加粗、表格或代码围栏。",
    "原始内容：",
    raw.slice(0, 7000),
  ].join("\n");
}

function jsonObjects(source: string): string[] {
  const found: string[] = [];
  for (
    let start = source.indexOf("{");
    start >= 0;
    start = source.indexOf("{", start + 1)
  ) {
    let depth = 0;
    let quoted = false;
    let escaped = false;
    for (let i = start; i < source.length; i++) {
      const char = source[i];
      if (quoted) {
        if (escaped) escaped = false;
        else if (char === "\\") escaped = true;
        else if (char === '"') quoted = false;
        continue;
      }
      if (char === '"') quoted = true;
      else if (char === "{") depth++;
      else if (char === "}" && --depth === 0) {
        found.push(source.slice(start, i + 1));
        break;
      }
    }
  }
  return found;
}

export function parseStudyCard(raw: string): GeneratedStudyCard {
  const source = String(raw || "")
    .replace(/^\uFEFF/, "")
    .replace(/```(?:json)?\s*/gi, "")
    .replace(/```/g, "")
    .trim();
  for (const candidate of jsonObjects(source)) {
    try {
      const value = JSON.parse(candidate);
      const explanation = readableText(value?.explanation);
      const question = readableText(value?.question);
      const answer = readableText(value?.answer);
      if (!explanation || !question || !answer) continue;
      return {
        explanation,
        keyPoints: normalizeKeyPoints(value.keyPoints),
        question,
        answer,
      };
    } catch {
      // Try the next balanced object when a model included prose around JSON.
    }
  }
  throw Error("模型返回的学习卡格式不完整，请重试");
}
