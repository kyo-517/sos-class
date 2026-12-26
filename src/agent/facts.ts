import { reliablePlainFormula } from "../formula.ts";
import { normalize } from "../retrieve.ts";
import type { Page } from "../core.ts";

export type Fact = {
  nodeId?: string;
  quote?: string;
  angle: string;
  question: string;
  answer: string;
  // A different direction of recall, grounded in the same source.
  test?: { question: string; answer: string; points: string[] };
  exactFormula?: boolean;
};

export function genericQuestion(q: string) {
  return (
    !q?.trim() ||
    /请回忆本页|本页的?关键要点|^(?:如何解释|请写出「.*」中的公式或关系|请概括「.*」的核心含义)|^什么是「.*」[?？]$/.test(
      q.trim(),
    )
  );
}
export const canonical = (text: string) =>
  normalize(text)
    .replace(/\b([a-z]{4,})s\b/g, "$1")
    .replace(/([\u3400-\u9fff])的(?=[\u3400-\u9fff])/g, "$1")
    .replace(/[\s，。；：、！？”“「」‘’【】·.,;:!?"'（）()\[\]]/g, "");
const simpleTitle = (s: string) =>
  s.replace(/^([\u3400-\u9fff]{2,})\s+[A-Za-z][A-Za-z -]+$/, "$1").trim();
export function sameTopic(a: string, b: string) {
  const x = canonical(simpleTitle(a)),
    y = canonical(simpleTitle(b));
  if (
    x !== y &&
    [x, y].some((s) =>
      /^(无监督学习|半监督学习|unsupervisedlearning|semisupervisedlearning)$/.test(
        s,
      ),
    ) &&
    [x, y].some((s) => /^(监督学习|supervisedlearning)$/.test(s))
  )
    return false;
  return (
    x.length >= 2 &&
    (x === y ||
      (Math.min(x.length, y.length) >= 4 && (x.includes(y) || y.includes(x))))
  );
}

const clean = (s: string) =>
  s
    .replace(/^[\s•·●▪◆➢✓①-⑨–—*-]+/, "")
    .replace(/\[\d+\]/g, "")
    .trim();
function fragment(text: string) {
  return (
    (text.match(/[(（]/g)?.length || 0) !==
      (text.match(/[)）]/g)?.length || 0) ||
    /^(?:简单来说|进群|扫码|because\b|⚫?\s*\[credit)|(?:不|或|就|\band so)$/i.test(
      text.trim(),
    ) ||
    /(?:\b(?:and|or|is|at|the|a|an|of|to|by|in|from|for|with|not|more|than|layer|select)|[，,:：+、等的与为及和在])$/i.test(
      text.trim(),
    ) ||
    /^(?:如何|为什么|这种|这个|这就|问题|如下|例如|示例|优缺点|其他|例题|示意图|example|solution|note|typical methods|when to use|introduction|there are|it is|we |and |the following|they |that )/i.test(
      text.trim(),
    )
  );
}
function usable(text: string) {
  return (
    text.length >= 2 &&
    text.length <= 200 &&
    !/[�]|https?:|www\.|^(?:第?\d+\s*\/|版权|本页|暂无可靠|请回到|目录|参考资料|参考文献|谢谢|summary$|outline$)/i.test(
      text,
    )
  );
}
const fields: Record<string, string> = {
  功能: "实现什么功能",
  机制: "如何工作",
  核心机制: "如何工作",
  主要局限: "有哪些局限",
  主要优势: "有哪些优势",
  Goal: "要达到什么目标",
  Idea: "的基本思路是什么",
  优点: "有哪些优势",
  优势: "有哪些优势",
  缺点: "有哪些局限",
  局限: "有哪些局限",
  不足: "有哪些局限",
  怎么做: "如何更新或执行",
  步骤: "按什么顺序执行",
  条件: "需要满足什么条件",
  适用条件: "在什么条件下适用",
  作用: "解决什么问题",
  目的: "要达到什么目标",
  特点: "有哪些特点",
  原理: "如何工作",
  定义: "如何定义",
  应用: "可用于哪些场景",
  例子: "有哪些典型例子",
  输入: "需要哪些输入",
  输出: "输出什么",
  时间复杂度: "的时间复杂度是多少",
  空间复杂度: "的空间复杂度是多少",
};
const aliases: Record<string, string> = {
  "supervised learning": "监督学习",
  "unsupervised learning": "无监督学习",
  "reinforcement learning": "强化学习",
  "random forest": "随机森林",
  "decision tree": "决策树",
  classification: "分类",
  regression: "回归",
  clustering: "聚类",
  "dimensionality reduction": "降维",
};
const display = (name: string) => aliases[name.toLowerCase()] || name;
const labelKey = (name: string) =>
  [display(name), name].filter((v, i, a) => a.indexOf(v) === i).join("|");

// Parse indented slide bullets before flattening prose. Keep a heading and its
// wrapped continuation together, never join text from different pages.
function sections(lines: string[]) {
  const groups: { name: string; detail: string }[] = [];
  for (const line of lines) {
    if (/^[•●▪◆➢]/.test(line)) {
      const name = clean(line);
      if (usable(name) && name.length <= 46 && !/[。！？.:：=]/.test(name))
        groups.push({ name, detail: "" });
      else groups.push({ name: "", detail: "" });
    } else {
      const last = groups.at(-1);
      if (!last?.name) continue;
      if (/^[–—-]/.test(line) && last.detail) last.detail += "；";
      last.detail +=
        (last.detail && !last.detail.endsWith("；") ? " " : "") + clean(line);
    }
  }
  return groups.filter(
    (g) =>
      usable(g.detail) &&
      g.detail.length >= 5 &&
      !fragment(g.name) &&
      !fragment(g.detail) &&
      !/\b(?:has|receives|needs|when|which)\b/i.test(g.name) &&
      !/[=∈𝜕]|\b(?:from|to|is|of|and|for|by|the|in|with|that)$/iu.test(
        g.name,
      ) &&
      !/[=∈]/.test(g.detail) &&
      !(g.name.split(" ").length > 5),
  );
}

export function extractFacts(
  page: Pick<Page, "title" | "text" | "formula">,
): Fact[] {
  const title = simpleTitle(page.title || "");
  const lines = (page.text || "")
    .slice(0, 6500)
    .split(/\r?\n/)
    .map((x) => x.trim())
    .filter(Boolean);
  const facts: Fact[] = [];
  const add = (
    angle: string,
    question: string,
    answer: string,
    test?: Fact["test"],
  ) => {
    if (
      !usable(answer) ||
      genericQuestion(question) ||
      facts.some((f) => canonical(f.question) === canonical(question))
    )
      return;
    facts.push({ angle, question, answer, test });
  };
  const groups = sections(lines);
  for (const { name, detail } of groups) {
    const term = display(name);
    const cue = detail.replace(/[.。；]+$/, "");
    if (
      /^(?:supervised learning|监督学习)$/i.test(name) &&
      /\blabeled training data|带标签/i.test(detail)
    ) {
      add(
        "学习目标",
        "监督学习的训练样本需要提供什么信息？模型要从中学到什么？",
        "训练样本需要带有标签，模型学习从输入到标签的映射。",
        {
          question:
            "训练集包含邮件正文和人工标注的垃圾邮件标签。学习从正文到标签的映射属于哪类学习？",
          answer: term,
          points: [labelKey(name)],
        },
      );
      continue;
    }
    if (
      /^(?:unsupervised learning|无监督学习)$/i.test(name) &&
      /hidden structure|隐藏结构/i.test(detail) &&
      /unlabeled|无标签/i.test(detail)
    ) {
      add(
        "数据条件",
        "无监督学习没有目标标签，它还能从样本中发现什么？",
        "可以发现无标签数据中的隐藏结构。",
        {
          question:
            "没有任何人工标签，只通过样本之间的相似性发现隐藏结构。这属于哪类学习？",
          answer: term,
          points: [labelKey(name)],
        },
      );
      continue;
    }
    if (
      /^(?:reinforcement learning|强化学习)$/i.test(name) &&
      /reward|奖励/i.test(detail) &&
      /policy|策略/i.test(detail)
    ) {
      add(
        "反馈机制",
        "在动态环境中，强化学习的智能体依据什么反馈来学习行动策略？",
        "依据采取行动后获得的奖励来学习策略。",
        {
          question:
            "机器人尝试不同动作，根据环境给出的奖励不断调整行动策略。它采用了哪类学习？",
          answer: term,
          points: [labelKey(name)],
        },
      );
      continue;
    }
    if (normalize(cue).includes(normalize(name))) continue;
    const prompt =
      /\b(?:infer|learn|find|predict|objective|goal)\b|目标|学习|寻找/i.test(
        cue,
      )
        ? "的学习目标是什么"
        : /优点|缺点|优势|advantage|benefit/i.test(cue)
          ? "有什么优势或局限"
          : "有哪些特征";
    add("目标辨析", "「" + term + "」" + prompt + "？", detail, {
      question: "根据这段描述判断对应的概念：" + cue + "。",
      answer: term,
      points: [labelKey(name)],
    });
  }
  if (groups.length >= 2) {
    const [a, b] = groups;
    if (
      display(a.name) === "监督学习" &&
      display(b.name) === "无监督学习" &&
      /labeled/i.test(a.detail) &&
      /unlabeled/i.test(b.detail)
    ) {
      add(
        "对比",
        "监督学习和无监督学习在训练信号上有何区别？",
        "前者使用带标签的样本，后者从无标签的数据中发现结构。",
        {
          question:
            "任务一要从无标签的数据里发现结构，任务二要从带标签数据学习映射。按顺序写出两种学习方式。",
          answer: "无监督学习、监督学习",
          points: [labelKey(b.name), labelKey(a.name)],
        },
      );
    } else if (
      !normalize(a.detail).includes(normalize(a.name)) &&
      !normalize(b.detail).includes(normalize(b.name))
    ) {
      add(
        "对比",
        "「" +
          display(a.name) +
          "」和「" +
          display(b.name) +
          "」在任务要求上有什么区别？",
        display(a.name) +
          "：" +
          a.detail +
          "\n" +
          display(b.name) +
          "：" +
          b.detail,
        {
          question:
            "下列描述分别对应哪两个概念？请按顺序作答。\n① " +
            b.detail +
            "\n② " +
            a.detail,
          answer: display(b.name) + "、" + display(a.name),
          points: [labelKey(b.name), labelKey(a.name)],
        },
      );
    }
  }
  // A taxonomy alone does not establish which output is continuous. Only
  // construct the transfer exercise when both contrasts occur in the evidence.
  const text = lines.join(" ").replace(/\s+/g, " ");
  if (
    /分类|classification/i.test(text) &&
    /回归|regression/i.test(text) &&
    /离散|discrete/i.test(text) &&
    /连续|continuous/i.test(text)
  ) {
    add(
      "判断依据",
      "已知目标变量，如何根据它的取值类型区分分类和回归？",
      "分类预测离散类别，回归预测连续数值。",
      {
        question:
          "同一批房屋数据，预测具体成交价和预测房屋所属价格档位，分别属于哪种任务？请按顺序作答。",
        answer: "回归、分类",
        points: ["回归|regression", "分类|classification|categorization"],
      },
    );
  }
  if (
    /聚类|clustering/i.test(text) &&
    /降维|dimensionality reduction/i.test(text) &&
    /无监督|unsupervised/i.test(text)
  ) {
    add("任务归类", "聚类与降维通常属于哪类学习任务？", "无监督学习", {
      question:
        "一批样本没有类别标签，需要把相似样本自动分组。应使用哪种任务？",
      answer: "聚类",
      points: ["聚类|clustering"],
    });
  }
  let subject = title;
  const comparisons = new Map<string, { term: string; detail: string }[]>();
  for (let i = 0; i < lines.length; i++) {
    const line = clean(lines[i]).replace(/^\d+[.、]\s*(?=\D)/, "");
    if (!usable(line) || fragment(line)) continue;
    if (
      line.length <= 55 &&
      Object.hasOwn(
        fields,
        clean(lines[i + 1] || "")
          .split(/[:：]/)[0]
          .trim(),
      ) &&
      !/[:：。]/.test(line)
    )
      subject = line;
    const pair = line.match(/^([^：:]{2,38})\s*[:：]\s*(.{2,140})$/);
    if (
      pair &&
      usable(pair[2]) &&
      !/一句话|如图|注意事项|参考|来源|页码/.test(pair[1])
    ) {
      const name = pair[1].trim(),
        answer = pair[2].trim();
      if (
        Object.hasOwn(fields, name) &&
        usable(subject) &&
        !Object.hasOwn(fields, subject) &&
        !fragment(answer) &&
        !/^(?:考察|如下)|(?:然后考察|如下)$/.test(answer)
      ) {
        add(name, "「" + subject + "」" + fields[name] + "？", answer);
        const peers = comparisons.get(name) || [];
        if (
          !peers.some((p) => p.term === subject || p.detail === answer) &&
          !answer.includes(subject)
        ) {
          peers.push({ term: subject, detail: answer });
          comparisons.set(name, peers);
        }
      } else if (
        !Object.hasOwn(fields, name) &&
        canonical(name) !== canonical(title) &&
        !/^(?:主要|核心|方式\s*\d|Problem$|Correct$|Results$|In total$|Task [A-Z]$|⚫)/i.test(
          name,
        ) &&
        !fragment(name) &&
        !fragment(answer) &&
        !/[？?=,，<>]|^\d/.test(name) &&
        answer.length >= 12 &&
        !/[=∈]|[，,]$|\d{4}|et al/i.test(answer) &&
        !answer.includes(name)
      )
        add(
          "概念辨认",
          "课件中，哪一项对应“" + answer.replace(/[。.]$/, "") + "”？",
          name,
        );
    }
    for (const part of line.split(/[。；]/).map(clean)) {
      if (!usable(part) || /[?？]/.test(part)) continue;
      const def = part.match(
        /^(.{2,30}?)(是指|指的是|定义为|称为|是一种|是一个|就是|是|用于|用来|通过|包括|包含|分为|由|取决于|适用于|需要满足|可以解决)(.{3,150})$/,
      );
      const en = part.match(
        /^([A-Za-z][A-Za-z -]{1,36}?)\s+(is defined as|refers to|is used to|is|are|means|consists of)\s+(.{6,135})$/i,
      );
      const condition = part.match(
        /^(?:当|如果|若)(.{2,55}?)(?:时)?[，,]\s*(?:则|就)?(.{3,100})$/,
      );
      if (condition) {
        add(
          "条件推断",
          "当" + condition[1] + "时，会发生什么？",
          condition[2],
          {
            question:
              "要得到“" + condition[2] + "”这一结果，课件给出的前提是什么？",
            answer: condition[1],
            points: answerPoints(condition[1]),
          },
        );
        continue;
      }
      const action = part.match(
        /^([\u3400-\u9fffA-Za-z -]{2,18}?)(寻找|最小化|最大化|依赖于|依赖|负责|要求|利用|需要|采用|优化)([^，,]{3,60})$/,
      );
      if (
        action &&
        !fragment(action[1]) &&
        !fragment(action[3]) &&
        !/^(它|通过|其中|这些|我们)/.test(action[1])
      ) {
        add(
          "机制",
          "「" + action[1].trim() + "」" + action[2] + "什么？",
          action[3].trim(),
        );
        continue;
      }
      if (def || en) {
        const [, name, verb, body] = (def || en)!;
        if (
          /[，,;:：=]|^(?:这|它|其中|因此|我们|所以|如果|当|由于|这里|一个|the following|these|there|it |this )/i.test(
            name,
          ) ||
          fragment(name) ||
          fragment(body) ||
          /\b(?:when|that|has|have|had|can|if|are|will|not|which)\b/i.test(
            name,
          ) ||
          /^(?:不是|否|什么|为了|not |no |how |to )/i.test(body)
        )
          continue;
        const term = name.trim();
        const reverse = {
          question: "哪一个概念符合描述“" + body.replace(/[.]$/, "") + "”？",
          answer: term,
          points: [labelKey(term)],
        };
        if (/包括|包含|分为|consists of/i.test(verb))
          add(
            "组成",
            "「" +
              term +
              "」" +
              (verb === "分为" ? "可以分为哪几类" : "由哪些部分组成") +
              "？",
            body,
          );
        else if (/用于|用来|可以解决|is used to/i.test(verb))
          add(
            "用途",
            "「" +
              term +
              "」" +
              (verb === "适用于" ? "在什么场景下适用" : "的用途是什么") +
              "？",
            body,
            reverse,
          );
        else if (verb === "通过")
          add("机制", "「" + term + "」是通过什么方式实现的？", body);
        else if (verb === "需要满足" || verb === "取决于")
          add("适用条件", "「" + term + "」" + verb + "什么条件？", body);
        else if (verb === "由" && /组成|构成/.test(body))
          add("组成", "「" + term + "」由哪些部分组成？", body);
        else if (
          verb !== "由" &&
          verb !== "称为" &&
          !normalize(body).includes(normalize(term))
        )
          add("定义", "「" + term + "」如何定义？", part, reverse);
      }
      const steps = part.split(/(?:→|->|⇒)/).map((s) => s.trim());
      if (
        steps.length >= 3 &&
        steps.every((s) => s.length >= 2 && s.length <= 26 && !/[=+]/.test(s))
      ) {
        add(
          "步骤",
          "在「" +
            title +
            "」中，从“" +
            steps[0] +
            "”到“" +
            steps.at(-1) +
            "”还需要哪些步骤？",
          steps.slice(1, -1).join(" → "),
        );
      }
    }
  }
  // Two methods described along the same dimension support a matching test.
  // Replace one recall prompt in the quiz without adding a redundant card.
  for (const [name, peers] of comparisons) {
    if (peers.length < 2) continue;
    const [a, b] = peers;
    const card = facts.find((f) => f.angle === name && f.answer === a.detail);
    if (
      !card ||
      [a, b].some((p) => p.detail.length > 95 || /[和与、，,]/.test(p.term))
    )
      continue;
    const key = (term: string) =>
      [term, ...term.split(/[（()）]/).filter((s) => s.trim().length > 1)]
        .filter((s, i, all) => all.indexOf(s) === i)
        .join("|");
    card.test = {
      question:
        "根据以下两段描述判断各自对应的对象，请按顺序写出名称。\n① " +
        b.detail +
        "\n② " +
        a.detail,
      answer: b.term + "、" + a.term,
      points: [key(b.term), key(a.term)],
    };
    break;
  }
  // A complete statement with an explicit subject can support a cloze even
  // when no definition, comparison or step sequence was detected.
  if (
    !facts.length &&
    title.length >= 2 &&
    title.length <= 32 &&
    usable(title) &&
    !fragment(title)
  ) {
    for (const line of lines.map(clean)) {
      if (
        !usable(line) ||
        !line.startsWith(title) ||
        line.length < title.length + 12 ||
        !/[。.]$/.test(line) ||
        /[=<>?？]/.test(line)
      )
        continue;
      const rest = line.slice(title.length);
      if (rest.includes(title) || !/^([\u3400-\u9fff]|\s+[a-z])/.test(rest))
        continue;
      add("语境填空", "补全课件中的概念：____" + rest, title);
      break;
    }
  }
  for (const formula of page.formula || []) {
    if (
      !reliablePlainFormula(formula) ||
      formula.split("=").length !== 2 ||
      /[≈≠≤≥]|[\u{1D400}-\u{1D7FF}]/u.test(formula)
    )
      continue;
    const [left, ...rest] = formula.split("=");
    const right = rest.join("=").trim();
    if (!right || !left.trim() || left.length > 45) continue;
    facts.push({
      angle: "公式",
      question: "在「" + title + "」中，补全 $" + left + "=\\,?$ 的右侧。",
      answer: right,
      exactFormula: true,
    });
  }
  return facts;
}

export function answerPoints(answer: string) {
  const chunks = answer
    .split(/[，。；、！？：,;\n]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 2);
  return [...new Set(chunks.length ? chunks : [answer.trim()])].slice(0, 5);
}
