import { reliablePlainFormula } from "../formula.ts";
import { normalize } from "../retrieve.ts";
import type { Page } from "../core.ts";

export type Fact = {
  nodeId?: string;
  topic?: string;
  hint?: string;
  reason?: string;
  setId?: string;
  useFactKey?: boolean;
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
export const factAliases: Record<string, string> = {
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
const display = (name: string) => factAliases[name.toLowerCase()] || name;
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

// Layout labels, footers and orphaned clauses are not learning objectives.
// These checks are for generated material only. Never reject a student's edit.
const metadata =
  /(?:\.(?:md|txt|docx?|pptx?|pdf|html?|png|jpe?g)\b|https?:\/\/|www\.|(?:19|20)\d{2}[-/.年]\d{1,2}[-/.月]\d{1,2}|(?:^|\s)\d+\s*\/\s*\d+\s+(?:[A-Z]{3}|20\d\d)|\bUNIVERSITY\b|[�\uE000-\uF8FF])/i;
const label =
  /^(?:\d+[.、]\s*)?(?:第?[一二三四五六七八九十\d]+[步章节轮]|(?:阶段|算法|方法|步骤)[一二三四五六七八九十\d]*|(?:基本|主要|核心|关键|具体|算法|优化|学习)?(?:条件|目标|概念|操作|原理|机制|思想|问题|方法|内容|流程|思路|步骤|特点|优点|缺点|意义|任务|优势|局限|结论|策略|挑战)|例子|示例|举例|总结|定义|例题|解答|答案|结果|求解|适用场景|应用场景|求解方法|输入|输出|注意事项|说明|证明|分析|本页|definition|advantages?|disadvantages?|examples?|solutions?|summary|key operation|optimization objective|possible solutions?)$/i;

export function badGeneratedCard(question: string, answer: string) {
  return (
    metadata.test(question) ||
    metadata.test(answer) ||
    /课件中[，,\s]*哪一项对应|在任务要求上有什么区别|请回忆本页|补全课件中的概念|^当.+[：:].+时，会发生什么/.test(
      question,
    ) ||
    label.test(answer.trim().replace(/[。.]$/, "")) ||
    [...question.matchAll(/「([^」]+)」/g)].some((m) => label.test(m[1].trim()))
  );
}

export function topicLabel(text: string) {
  return (
    metadata.test(text) ||
    label.test(text.trim()) ||
    Object.hasOwn(fields, text.trim())
  );
}

function namedTopic(text: string) {
  const name = text.trim();
  return (
    usable(name) &&
    name.length <= 50 &&
    !fragment(name) &&
    !topicLabel(name) &&
    !/^(?:这|那|剩下|最常|我们|它|其中|例如|由于|因此|以上|下面|该|如果|假设|当|尝试|对每|重复|用验证|有\s*\d|(?:this|these|those|that|it|if|when|which|there|each|a point|we|then)\b)/i.test(
      name,
    ) &&
    !/[？?。！!；;：:=→⇒“”]|[,+/—-]$|(?:的|则|会|了|是|为|包括|通过|需要|可以|具有|的是|目标|步骤|思路|策略|方法如下)$/.test(
      name,
    ) &&
    !/\b(?:is|are|then|was|were|using|can|has|have)\b/i.test(name) &&
    (/[\u3400-\u9fff]{2}/.test(name) || /[a-zA-Z]{3}|^[A-Z]{2}$/.test(name))
  );
}

function complete(text: string) {
  return (
    usable(text) &&
    !fragment(text) &&
    !metadata.test(text) &&
    !/[?？]|(?:例如|因此|并满足|以及|如下|这个|通过|因为|这一|对于|从而|包括|可以|需要|必须|来自|或是|进行|使用|[^一]的|等|[，,：:、=…])$/.test(
      text,
    ) &&
    !/\b(?:there|that|which|when|where|whether|then|is|are|the|an?|of|to|for|by|with|and|or|if|using|given|all|from|designed|composed|interconnected|its|these|between|than)\s*[.]?$/i.test(
      text,
    )
  );
}

// A physical line break may cut a word in half. Join only a short,
// visibly completed continuation; never concatenate the following caption.
function fieldAnswer(raw: string, next: string) {
  let text = raw.trim();
  if (!text || /^[*]|(?:如下|然后考察)$/.test(text)) return;
  if (
    next &&
    !/^(?:简单来说|换句话说|例如|举例|综上|小结)/.test(next) &&
    !/[。.!！]$/.test(text) &&
    !/^[•●▪◆➢\d（(]|^[^：:]{2,22}[:：]|^[^。！？]{2,40}[(（]/.test(next)
  ) {
    if (
      !/^[\u3400-\u9fff]{1,32}。$/.test(next) ||
      !/(?:于|中|上|在|的|与|和)$/.test(text)
    )
      return;
    text += next;
  }
  if (
    complete(text) &&
    !/(?:独立于|其中|以便|针对|适用于|而是|用于|为其)$/.test(text)
  )
    return text;
}

export function extractFacts(
  page: Pick<Page, "title" | "text" | "formula" | "ocrDone" | "autoQuestion">,
): Fact[] {
  const title = simpleTitle(page.title || "");
  const lines = (page.text || "")
    .slice(0, 6500)
    .split(/\r?\n/)
    .map((x) => x.trim())
    .filter(Boolean);
  const facts: Fact[] = [];
  const scanned =
    page.ocrDone ||
    lines.some((l) => /\.(?:md|pdf|pptx?)\s+(?:19|20)\d{2}[-/.]/i.test(l));
  const example = /案例|举例|示例|例题|^例子|\b(?:example|case study)\b/i.test(
    title,
  );
  const add = (
    angle: string,
    question: string,
    answer: string,
    test?: Fact["test"],
    reason?: string,
  ) => {
    if (
      !complete(answer) ||
      badGeneratedCard(question, answer) ||
      genericQuestion(question) ||
      facts.some((f) => canonical(f.question) === canonical(question))
    )
      return false;
    if (test && badGeneratedCard(test.question, test.answer)) test = undefined;
    facts.push({ angle, question, answer, test, reason });
    return true;
  };
  const groups = sections(lines);
  for (const { name, detail } of groups) {
    const term = display(name);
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
  }
  // Compare only when the actual dimension of the comparison is known.
  const a = groups.find((g) => display(g.name) === "监督学习");
  const b = groups.find((g) => display(g.name) === "无监督学习");
  if (a && b && /labeled/i.test(a.detail) && /unlabeled/i.test(b.detail)) {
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
    add(
      "任务归类",
      "聚类与降维通常属于哪类学习任务？",
      "无监督学习",
      {
        question:
          "一批样本没有类别标签，需要把相似样本自动分组。应使用哪种任务？",
        answer: "聚类",
        points: ["聚类|clustering"],
      },
      "关键看训练时是否需要目标标签。聚类按相似性分组，常见的降维方法从数据本身提取结构，两者通常都不需要目标标签。",
    );
  }
  // Only attach a field to its own named block. Numbered procedural steps
  // and diagram labels do not supply a subject. Never inherit a page header
  // across multiple sections or use an arbitrary "name: value" as a quiz.
  let subject = !scanned && namedTopic(title) ? title : "";
  const comparisons = new Map<string, { term: string; detail: string }[]>();
  for (let i = 0; i < lines.length; i++) {
    const raw = clean(lines[i]);
    const line = raw.replace(/^\d+[.、]\s*(?=\D)/, "");
    if (metadata.test(line)) {
      subject = "";
      continue;
    }
    const field = line.match(/^([^:：]{2,12})\s*[:：]\s*(.*)$/);
    if (
      field &&
      Object.hasOwn(fields, field[1]) &&
      !/^(?:步骤|流程)[：:].*(?:→|->|⇒)/.test(line)
    ) {
      const name = field[1];
      const answer = fieldAnswer(field[2], lines[i + 1] || "");
      if (
        !subject ||
        !answer ||
        (scanned &&
          /[•*=＋＝]|[一-龥][oO]\b|\b[Oo]\b|其中|注意[：:]|[a-zA-Z]\s*[＋＝]/.test(
            answer,
          ))
      )
        continue;
      // A prerequisite alone cannot explain how a method works.
      const ask =
        /机制/.test(name) && /^(它)?需要/.test(answer)
          ? fields["条件"]
          : fields[name];
      if (!add(name, "「" + subject + "」" + ask + "？", answer)) continue;
      const peers = comparisons.get(name) || [];
      if (
        !peers.some((p) => p.term === subject || p.detail === answer) &&
        !answer.includes(subject)
      ) {
        peers.push({ term: subject, detail: answer });
        comparisons.set(name, peers);
      }
      continue;
    }
    const heading = line.replace(/[：:]$/, "");
    const beforeField = Object.hasOwn(
      fields,
      clean(lines[i + 1] || "")
        .split(/[:：]/)[0]
        .trim(),
    );
    const numberedName =
      raw !== line && /^[^，。！？]{2,45}[（(].+[)）]/.test(heading);
    if (beforeField || numberedName) {
      if (
        namedTopic(heading) &&
        !/[，,]/.test(heading.replace(/[（(][^）)]*[）)]/g, ""))
      )
        subject = heading;
      else if (numberedName || !/[。！？，,:：]/.test(line)) subject = "";
    }
    if (scanned || example || !usable(line) || line === title) continue;
    // Only full statements with a named subject support automatic recall.
    // A loose "is", a bullet followed by a diagram or a pair of adjacent
    // headings gives no reliable evidence about the relationship.
    for (const part of line.split(/[。；]/).map(clean)) {
      if (!complete(part)) continue;
      const condition = part.match(
        /^(?:当|如果|若)(.{3,55}?)时?[，,](?:则|就)?(.{4,100})$/,
      );
      if (
        condition &&
        namedTopic(title) &&
        !/[:：]|^(?:也|它|有 |我们|这|那|刚才|前面)/.test(condition[1]) &&
        !/恭喜|他们|它们|上面|上述/.test(part) &&
        /[。；]$/.test(line)
      ) {
        add(
          "条件推断",
          "在「" +
            title +
            "」中，当" +
            condition[1].trim() +
            "时，会发生什么？",
          condition[2],
          {
            question:
              "在「" +
              title +
              "」中，要得到“" +
              condition[2] +
              "”这一结果，前提是什么？",
            answer: condition[1],
            points: answerPoints(condition[1]),
          },
        );
        continue;
      }
      if (/^(?:步骤|流程|操作顺序)[：:]/.test(part) && namedTopic(title)) {
        const steps = part
          .replace(/^.+?[：:]\s*/, "")
          .split(/(?:→|->|⇒)/)
          .map((s) => s.trim());
        if (
          steps.length >= 3 &&
          steps.every((s) => complete(s) && s.length <= 26 && !/[=+]/.test(s))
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
        continue;
      }
      const def = part.match(
        /^(.{2,30}?)(是指|指的是|定义为|是一种|是一个|用于|用来|包括|包含|分为|取决于|需要满足|可以解决)(.{4,145})$/,
      );
      const en = part.match(
        /^([A-Za-z][A-Za-z -]{1,36}?)\s+(is defined as|refers to|is used to|is|are|means|consists of)\s+(.{6,135}\.)$/i,
      );
      if (!def && !en) continue;
      const [, name, verb, body] = (def || en)!;
      const term = name.trim();
      if (
        !namedTopic(term) ||
        /^(?:更新后的|the |selecting |maximizing |minimizing )/i.test(term) ||
        !complete(body) ||
        /[，,;:：=]|\.com|\.org|\.net/.test(name) ||
        /^(?:不是|否|什么|为了|not |no |how |to )/i.test(body) ||
        (en &&
          /^(?:is|are)$/i.test(verb) &&
          !/^(?:an? |the |defined as|equivalent to)/i.test(body)) ||
        (def && !/[。；]$/.test(line))
      )
        continue;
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
        add("用途", "「" + term + "」的用途是什么？", body, reverse);
      else if (verb === "需要满足" || verb === "取决于")
        add("适用条件", "「" + term + "」" + verb + "什么条件？", body);
      else if (!normalize(body).includes(normalize(term)))
        add("定义", "「" + term + "」如何定义？", part, reverse);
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
  // Only explicitly typeset or labelled equations can be clozes. Flattened
  // PDF fractions often present just the denominator on the "=" line.
  for (const formula of page.formula || []) {
    if (
      scanned ||
      example ||
      !namedTopic(title) ||
      !lines.some(
        (l) =>
          l.includes(formula) &&
          (/公式|formula/i.test(l) || l.includes("$" + formula + "$")),
      ) ||
      metadata.test(formula) ||
      !reliablePlainFormula(formula) ||
      formula.split("=").length !== 2 ||
      /[≈≠≤≥]|[\u{1D400}-\u{1D7FF}]/u.test(formula)
    )
      continue;
    const [left, ...rest] = formula.split("=");
    const right = rest.join("=").trim();
    if (
      !right ||
      !/\p{L}/u.test(left) ||
      left.length > 45 ||
      /[:：]/.test(left) ||
      !/\p{L}/u.test(right)
    )
      continue;
    facts.push({
      angle: "公式",
      question: "在「" + title + "」中，补全 $" + left + "=\\,?$ 的右侧。",
      answer: right,
      exactFormula: true,
    });
  }
  // Retiring an auto-question must not assign its review history to the next
  // surviving fact. Older imports remember their original page question.
  if (
    facts.length &&
    (page.autoQuestion
      ? facts[0].question !== page.autoQuestion
      : lines.some((l) => /[:：].*[?？]$/.test(l)))
  )
    facts[0].useFactKey = true;
  return facts;
}

export function answerPoints(answer: string) {
  const chunks = answer
    .split(/[，。；、！？：,;\n]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 2);
  return [...new Set(chunks.length ? chunks : [answer.trim()])].slice(0, 5);
}
