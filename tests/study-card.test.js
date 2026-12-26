import test from "node:test";
import assert from "node:assert/strict";
import {
  cardRepairPrompt,
  parseStudyCard,
  studyCardPrompt,
} from "../src/studyCardParser.ts";

test("study card parser accepts plain and fenced model output", () => {
  const direct = parseStudyCard(
    JSON.stringify({
      explanation: "导数 $f'(x)$ 描述函数在该点的变化率。",
      keyPoints: ["- 定义", "2. 几何意义", "3、可导必连续"],
      question: "可导与连续有什么关系？",
      answer: "可导必连续，连续不一定可导。",
    }),
  );
  assert.equal(direct.keyPoints.length, 3);
  assert.deepEqual(direct.keyPoints, ["定义", "几何意义", "可导必连续"]);
  assert.match(direct.explanation, /f'\(x\)/);

  const fenced = parseStudyCard(`下面是整理结果：
\`\`\`json
${JSON.stringify({
  explanation: "集合 $\\{x | x > 0\\}$ 使用花括号。",
  keyPoints: ["边界要检查"],
  question: "定义域是什么？",
  answer: "$(0,+\\infty)$",
})}
\`\`\`
希望有帮助。`);
  assert.equal(fenced.keyPoints[0], "边界要检查");
  assert.match(fenced.answer, /infty/);
});

test("study card parser skips brace fragments before valid JSON", () => {
  const card = parseStudyCard(
    '先说明 {这不是 JSON}，然后给出结果：{"explanation":"讲解","keyPoints":"甲；乙；丙","question":"问题","answer":"答案"}',
  );
  assert.deepEqual(card, {
    explanation: "讲解",
    keyPoints: ["甲", "乙", "丙"],
    question: "问题",
    answer: "答案",
  });
});

test("study card parser turns common Markdown decoration into readable plain text", () => {
  const card = parseStudyCard(
    JSON.stringify({
      explanation:
        "### 核心概念\n\n**梯度方向**指向增长最快的方向。\n\n> 沿反方向更新。",
      keyPoints: ["**学习率**控制步长", "- 过大可能震荡"],
      question: "学习率过大会怎样？",
      answer: "可能越过最优点并发生**震荡**。",
    }),
  );
  assert.equal(
    card.explanation,
    "核心概念\n\n梯度方向指向增长最快的方向。\n\n沿反方向更新。",
  );
  assert.deepEqual(card.keyPoints, ["学习率控制步长", "过大可能震荡"]);
  assert.equal(card.answer, "可能越过最优点并发生震荡。");
});

test("study card parser rejects incomplete content instead of saving garbage", () => {
  assert.throws(
    () => parseStudyCard('{"explanation":"只有讲解","question":"只有问题"}'),
    /格式不完整/,
  );
  assert.throws(() => parseStudyCard("模型返回了一段普通文字"), /格式不完整/);
  assert.throws(
    () => parseStudyCard('{"explanation":" ","question":"题","answer":"答"}'),
    /格式不完整/,
  );
});

test("study card prompt carries page evidence and repair keeps the first response", () => {
  const prompt = studyCardPrompt({
    course: "机器学习",
    title: "损失函数 Loss function",
    context: "第三章 监督学习",
    formula: ["L(y,f(x)) = (y-f(x))^2"],
    text: "Mean Squared Error，注意上下标。",
  });
  assert.match(prompt, /课程：机器学习/);
  assert.match(prompt, /页面标题：损失函数 Loss function/);
  assert.match(prompt, /章节位置：第三章 监督学习/);
  assert.match(prompt, /Mean Squared Error/);
  assert.match(prompt, /LaTeX/);
  assert.match(prompt, /explanation/);
  assert.match(prompt, /纯文本/);
  assert.match(prompt, /Markdown/);
  assert.match(cardRepairPrompt("模型初稿内容"), /模型初稿内容/);
  assert.match(cardRepairPrompt("模型初稿内容"), /keyPoints/);
});
