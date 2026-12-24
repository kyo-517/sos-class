const cache = new Map();

function plainWiki(value) {
  return value
    .replace(/\[\[(?:File|文件|Image|图像):[^\]]+\]\]/gi, "")
    .replace(/<ref[^>]*>[\s\S]*?<\/ref>/gi, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\{\{[^{}]*\}\}/g, " ")
    .replace(/\[\[(?:[^|\]]+\|)?([^\]]+)\]\]/g, "$1")
    .replace(/'''?/g, "")
    .replace(/\{\[?displaystyle[^}]*\}?/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function cleanTex(value) {
  return value
    .replace(/^\s*(?:\{\[?displaystyle)?\s*/i, "")
    .replace(/\\displaystyle\s*/g, "")
    .replace(/\\tag\{[^}]*\}/g, "")
    .replace(/\\label\{[^}]*\}/g, "")
    .replace(/\\begin\{(?:aligned|align\*?|equation\*?)\}/g, (x) =>
      x.includes("aligned") || x.includes("align") ? "\\begin{aligned}" : "",
    )
    .replace(/\\end\{(?:aligned|align\*?|equation\*?)\}/g, (x) =>
      x.includes("aligned") || x.includes("align") ? "\\end{aligned}" : "",
    )
    .replace(/&=/g, "&=")
    .replace(/\s+/g, " ")
    .replace(/^\s+|\s+$/g, "")
    .replace(/[.,，。;；]+$/g, "")
    .trim();
}

function readableWiki(value) {
  return plainWiki(value)
    .replace(/\\[a-zA-Z]+(?:\{[^{}]*\})?/g, " ")
    .replace(/[${}]/g, "")
    .replace(/[:：][\s\S]*$/, "")
    .replace(/\s+/g, " ")
    .trim();
}

async function wikipedia(lang, title) {
  const base = `https://${lang}.wikipedia.org/w/api.php`;
  const params = new URLSearchParams({
    action: "parse",
    page: title,
    prop: "wikitext",
    format: "json",
    formatversion: "2",
    origin: "*",
  });
  const response = await fetch(base + "?" + params, {
    headers: { "User-Agent": "SOSClass/1.0 (personal study assistant)" },
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw Error("维基百科请求失败");
  const data = await response.json();
  return data?.parse?.wikitext || "";
}

async function search(lang, query) {
  const base = `https://${lang}.wikipedia.org/w/api.php`;
  const params = new URLSearchParams({
    action: "query",
    list: "search",
    srsearch: query,
    srlimit: "3",
    format: "json",
    formatversion: "2",
    origin: "*",
  });
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await fetch(base + "?" + params, {
      headers: { "User-Agent": "SOSClass/1.0 (personal study assistant)" },
      signal: AbortSignal.timeout(15000),
    });
    if (response.ok) return (await response.json())?.query?.search || [];
    if (attempt === 0)
      await new Promise((resolve) => setTimeout(resolve, 2500));
  }
  return [];
}

function candidatesFrom(title, wiki, url, concept) {
  const expressions = [];
  for (const match of wiki.matchAll(/<math[^>]*>([\s\S]*?)<\/math>/gi))
    expressions.push({ tex: match[1], index: match.index });
  for (const match of wiki.matchAll(
    /\{\[?displaystyle\s*([^{}]+(?:(?:\{[^{}]*\})[^{}]*)*)\}?/gi,
  ))
    expressions.push({ tex: match[1], index: match.index });
  const terms =
    concept.toLowerCase().match(/[a-z]{3,}|[\u3400-\u9fff]{2,4}/g) || [];
  const lead = plainWiki(wiki.slice(0, 1800))
    .replace(/\[\[Category:[^\]]+\]\]/gi, "")
    .slice(0, 240);
  const seen = new Set();
  return expressions
    .map(({ tex, index }) => {
      const formula = cleanTex(tex);
      const context = plainWiki(wiki.slice(Math.max(0, index - 300), index))
        .replace(/\\[a-zA-Z]+(?:\{[^{}]*\})?/g, " ")
        .replace(/[${}]/g, "")
        .replace(/\s+/g, " ")
        .trim();
      const score =
        (formula.includes("\\frac") ||
        formula.includes("\\sum") ||
        formula.includes("\\lim")
          ? 3
          : 0) +
        (formula.includes("\\begin") ? 2 : 0) +
        terms.filter((term) => context.toLowerCase().includes(term)).length -
        (/\\begin\{pmatrix\}|\\begin\{bmatrix\}/.test(formula) ? 8 : 0);
      return { formula, context, score };
    })
    .filter(
      (x) =>
        x.formula.length >= 8 &&
        x.formula.length <= 280 &&
        (x.formula.match(/\{/g) || []).length ===
          (x.formula.match(/\}/g) || []).length &&
        !seen.has(x.formula) &&
        seen.add(x.formula),
    )
    .sort((a, b) => b.score - a.score)
    .slice(0, 5)
    .map((x, i) => ({
      id: `${title}:${i}`,
      formula: x.formula,
      explanation:
        lead || x.context.slice(-180) || `来自公开资料“${title}”中的公式。`,
      title,
      url,
      provider: url.includes("zh.wikipedia") ? "中文维基百科" : "维基百科",
    }));
}

function conceptsFrom(title, wiki, url, concept) {
  const excluded =
    /^(?:参见|參閱|另请参见|另請參見|参考|參考|参考来源|參考來源|外部链接|外部連結|注释|註釋|参考文献|參考文獻|延伸阅读|延伸閱讀|来源|來源|历史|歷史)$/;
  const generic =
    /^(?:定理|公式|定义|定義|一般定义|一般定義|等价定义|等價定義|基本概念|方法|一般解法.*|问题|問題|性质|性質|例子|示例|内容|內容|证明|證明|推导|推導|说明|說明|应用|應用|推广|推廣|文字叙述|文字敘述|其他形式|简介|簡介|术语.*|術語.*|严格定义|嚴格定義|其他定义|其他定義|参考资料|參考資料)$/;
  const seen = new Set([
    concept.replace(/\s/g, "").toLowerCase(),
    title.replace(/\s/g, "").toLowerCase(),
  ]);
  const rows = [];
  const headings = [...wiki.matchAll(/^==+\s*([^=\n]+?)\s*==+/gm)];
  for (const [i, match] of headings.entries()) {
    const name = plainWiki(match[1]);
    if (
      name.length < 2 ||
      name.length > 28 ||
      name.includes(":") ||
      excluded.test(name) ||
      generic.test(name)
    )
      continue;
    const key = name.replace(/\s/g, "").toLowerCase();
    if (seen.has(key)) continue;
    const start = (match.index || 0) + match[0].length;
    const end = headings[i + 1]?.index ?? wiki.length;
    const explanation = readableWiki(
      wiki.slice(start, Math.min(end, start + 1800)),
    )
      .replace(/\[\[Category:[^\]]+\]\]/gi, "")
      .slice(0, 190);
    seen.add(key);
    rows.push({
      title: name,
      explanation: explanation || `公开资料“${title}”中的相关主题。`,
      url,
      provider: url.includes("zh.wikipedia") ? "中文维基百科" : "维基百科",
      relation: "subtopic",
    });
  }
  if (rows.length < 3) {
    const lead = wiki.slice(0, 2200);
    for (const match of lead.matchAll(/'''([^'\n]{2,26})'''/g)) {
      const name = plainWiki(match[1]);
      const key = name.replace(/\s/g, "").toLowerCase();
      if (
        name.length < 2 ||
        name.length > 24 ||
        generic.test(name) ||
        seen.has(key)
      )
        continue;
      seen.add(key);
      rows.push({
        title: name,
        explanation: readableWiki(lead).slice(0, 190),
        url,
        provider: url.includes("zh.wikipedia") ? "中文维基百科" : "维基百科",
        relation: "related",
      });
      if (rows.length >= 6) break;
    }
  }
  const leadLinks = wiki.slice(0, 1600);
  for (const match of leadLinks.matchAll(/\[\[([^|\]#]+)(?:\|[^\]]+)?\]\]/g)) {
    const name = plainWiki(match[1]);
    const key = name.replace(/\s/g, "").toLowerCase();
    if (
      name.length < 3 ||
      name.length > 28 ||
      name.includes(":") ||
      !/定理|公式|引理|法则|不等式|中值|余项/.test(name) ||
      generic.test(name) ||
      seen.has(key) ||
      rows.length >= 7
    )
      continue;
    seen.add(key);
    rows.push({
      title: name,
      explanation: readableWiki(leadLinks).slice(0, 190),
      url,
      provider: url.includes("zh.wikipedia") ? "中文维基百科" : "维基百科",
      relation: "related",
    });
  }
  return rows.slice(0, 6);
}

export async function researchConcept(input) {
  const concept = String(input.title || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
  const rawEnglish = String(input.title || "")
    .match(/[A-Za-z][A-Za-z -]{2,50}/)?.[0]
    ?.trim();
  const english = rawEnglish?.split(/\s+/).length >= 2 ? rawEnglish : undefined;
  if (!concept) throw Error("缺少知识点名称");
  if (cache.has(concept)) return cache.get(concept);
  const aliases = {
    微分方程: "常微分方程",
    一阶线性微分方程: "一阶常微分方程",
    分部积分法: "分部积分",
  };
  const refined = [
    aliases[concept] || concept,
    concept,
    english,
    concept.replace(/法$/, ""),
    concept === "微分方程" ? "常微分方程" : "",
    concept === "一阶线性微分方程" ? "一阶常微分方程" : "",
    concept.startsWith("可分离变量") ? "可分离变量" : "",
  ];
  const queries = [...new Set(refined.filter(Boolean))].slice(0, 4);
  const results = [];
  const concepts = [];
  for (const [index, query] of queries.entries()) {
    const lang = /^[A-Za-z]/.test(query) ? "en" : "zh";
    const found = await search(lang, query).catch(() => []);
    for (const row of found.slice(0, 1)) {
      try {
        const wiki = await wikipedia(lang, row.title);
        const url = `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(row.title.replaceAll(" ", "_"))}`;
        results.push(...candidatesFrom(row.title, wiki, url, concept));
        concepts.push(...conceptsFrom(row.title, wiki, url, concept));
      } catch {}
    }
    if (results.length || concepts.length) break;
  }
  const unique = new Map();
  for (const row of results)
    if (!unique.has(row.formula.replace(/\s+/g, "")))
      unique.set(row.formula.replace(/\s+/g, ""), row);
  const uniqueConcepts = new Map();
  for (const row of concepts)
    if (!uniqueConcepts.has(row.title.replace(/\s/g, "").toLowerCase()))
      uniqueConcepts.set(row.title.replace(/\s/g, "").toLowerCase(), row);
  const payload = {
    concept,
    candidates: [...unique.values()].slice(0, 8),
    concepts: [...uniqueConcepts.values()].slice(0, 8),
    searchedAt: Date.now(),
  };
  if (payload.candidates.length || payload.concepts.length)
    cache.set(concept, payload);
  if (cache.size > 80) cache.delete(cache.keys().next().value);
  return payload;
}
