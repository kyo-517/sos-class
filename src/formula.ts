const symbols: [RegExp, string][] = [
  [/[−–]/g, "-"],
  [/≤/g, " \\le "],
  [/≥/g, " \\ge "],
  [/≠/g, " \\ne "],
  [/≈/g, " \\approx "],
  [/×/g, " \\times "],
  [/÷/g, " \\div "],
  [/±/g, " \\pm "],
  [/∓/g, " \\mp "],
  [/∞/g, " \\infty "],
  [/∑/g, " \\sum "],
  [/∏/g, " \\prod "],
  [/∫/g, " \\int "],
  [/∂/g, " \\partial "],
  [/∇/g, " \\nabla "],
  [/∈/g, " \\in "],
  [/∉/g, " \\notin "],
  [/⊂/g, " \\subset "],
  [/⊆/g, " \\subseteq "],
  [/∩/g, " \\cap "],
  [/∪/g, " \\cup "],
  [/→/g, " \\to "],
  [/←/g, " \\leftarrow "],
  [/⇒/g, " \\Rightarrow "],
  [/⇔/g, " \\Leftrightarrow "],
  [/∝/g, " \\propto "],
  [/·/g, " \\cdot "],
  [/∘/g, " \\circ "],
  [/∀/g, " \\forall "],
  [/∃/g, " \\exists "],
  [/α/g, " \\alpha "],
  [/β/g, " \\beta "],
  [/γ/g, " \\gamma "],
  [/δ/g, " \\delta "],
  [/ε/g, " \\varepsilon "],
  [/ζ/g, " \\zeta "],
  [/η/g, " \\eta "],
  [/θ/g, " \\theta "],
  [/λ/g, " \\lambda "],
  [/μ/g, " \\mu "],
  [/ν/g, " \\nu "],
  [/ξ/g, " \\xi "],
  [/π/g, " \\pi "],
  [/ρ/g, " \\rho "],
  [/σ/g, " \\sigma "],
  [/τ/g, " \\tau "],
  [/φ/g, " \\varphi "],
  [/χ/g, " \\chi "],
  [/ψ/g, " \\psi "],
  [/ω/g, " \\omega "],
  [/Δ/g, " \\Delta "],
  [/Σ/g, " \\Sigma "],
  [/Π/g, " \\Pi "],
  [/Ω/g, " \\Omega "],
];

const relation = /[=≈≠≤≥<>→⇒⇔∝]/;
const mathCue = /[∑∏∫√∞∂∇α-ωΑ-ΩΔΣΠΩ←→⇒⇔∈∉⊂⊆∩∪∀∃]/;
const command = /\\[a-z]+|[$^_{}]/i;

function cleanFormula(source: string) {
  return source
    .replace(/^\s*[•·▪◦*-]\s*/, "")
    .replace(/^\$+|\$+$/g, "")
    .replace(/^\\\(|^\\\[|\\\)$|\\\]$/g, "")
    .replace(/[，,；;。]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

const mathSpan =
  /[A-Za-z0-9∂∇∑∫√(][A-Za-z0-9α-ωΑ-Ω∂∇∑∫√()[\]{}_^+\-−*/·.,|²³⁴⁵ⁿ%!′ ]{0,40}(?:=|≈|≠|≤|≥|←|→|⇒|⇔|∝)[A-Za-z0-9α-ωΑ-Ω∂∇∑∫√()[\]{}_^+\-−*/·.,|²³⁴⁵ⁿ%!′ <>=≈≠≤≥∝→←⇒]{1,110}/;

function discardProse(chunk: string) {
  if (!/[\u3400-\u9fff]/.test(chunk)) return chunk;
  return cleanFormula(chunk.match(mathSpan)?.[0] || "");
}

export function reliablePlainFormula(value: string) {
  const source = value.trim();
  if (source.length < 3 || source.length > 140) return false;
  if (/\.{3}|…|�|[？?]|[，,。]|[.。]$|（|）|［|］|｛|｝/.test(source))
    return false;
  if (/[=≈≠≤≥+\-−*/^_(]\s*$/.test(source)) return false;
  if (/^[*}\]^+\-/]/.test(source)) return false;
  const stack: string[] = [];
  const close: Record<string, string> = { ")": "(", "}": "{", "]": "[" };
  for (const char of source) {
    if ("({[".includes(char)) stack.push(char);
    else if (" )}]".includes(char)) {
      if (stack.pop() !== close[char]) return false;
    }
    if ("|｜".includes(char) && stack.length === 0) return false;
  }
  if (stack.length) return false;
  const relation = source.search(/[=≈≠≤≥→⇒⇔∝←]/);
  if (relation <= 0) return false;
  const left = source.slice(0, relation).trim();
  if (!left || /^[\d.\s]+$/.test(left)) return false;
  if (/[*+/^_\-]\s*$/.test(left)) return false;
  if (/\b[A-Z]{3,}\b/.test(source)) return false;
  if (
    /lxl/i.test(source) ||
    /\b\d+x[a-z]\b/i.test(source) ||
    /\bx[a-z]\b/i.test(source)
  )
    return false;
  if (/l/.test(source) || /[a-z0-9]x[a-z0-9]/i.test(source)) return false;
  if (/["'`;]/.test(source) || /lim\s*[*]/i.test(source)) return false;
  const compact = source.replace(/\s/g, "");
  if (/^[\p{L}]=[\p{L}\d.]+$/u.test(compact)) return false;
  if (/^[\p{L}]=[+-]?\d+(?:\.\d+)?$/u.test(compact)) return false;
  const rich = source.match(/[=≈≠≤≥+\-−*/^_()[\]{}√∑∫∂∇<>∩∪→←⇒⇔∝|]/g);
  if (!rich || rich.length < 2) return false;
  return /[\p{L}α-ωΑ-Ω]/u.test(source);
}

function likelyFormula(value: string) {
  return (
    value.length >= 3 &&
    value.length <= 220 &&
    (relation.test(value) || mathCue.test(value) || command.test(value))
  );
}

function joinMathLines(raw: string) {
  const lines = raw.split(/\r?\n/).map((line) => line.trim());
  const out: string[] = [];
  let carry = "";
  for (const line of lines) {
    if (!line) {
      if (carry) out.push(carry);
      carry = "";
      continue;
    }
    const formulaLine = likelyFormula(line) && line.length <= 180;
    if (carry) {
      carry += (carry.endsWith("-") ? "" : " ") + line;
      if (!/[=+\-*/^_(⇒→]\s*$/.test(line)) {
        out.push(carry);
        carry = "";
      }
    } else if (formulaLine && /[=+\-*/^_(⇒→]\s*$/.test(line)) {
      carry = line;
    } else out.push(line);
  }
  if (carry) out.push(carry);
  return out;
}

// Extract formula candidates before they reach the renderer. Delimited LaTeX is
// preserved; plain-text Unicode math is retained verbatim and converted only
// when displayed, so correcting a renderer never loses the source expression.
export function extractFormulaCandidates(raw: string) {
  const explicit: string[] = [];
  const delimited =
    /\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\((.+?)\\\)|(?<!\\)\$([^$\n]+?)\$/g;
  for (const match of raw.matchAll(delimited)) {
    const value = cleanFormula(
      match[1] || match[2] || match[3] || match[4] || "",
    );
    if (likelyFormula(value) || /\\[a-z]+/i.test(value)) explicit.push(value);
  }
  const source = raw.replace(delimited, " ");
  const rows = joinMathLines(source);
  const found = [...explicit];
  for (const row of rows) {
    const chunks = row
      .split(/[。；;]/)
      .map(cleanFormula)
      .filter(Boolean);
    for (const rawChunk of chunks) {
      const chunk = discardProse(rawChunk);
      if (likelyFormula(chunk) && chunk.length <= 180) {
        found.push(chunk);
      }
    }
  }
  const explicitSet = new Set(explicit);
  return [...new Set(found)]
    .filter((value) => explicitSet.has(value) || reliablePlainFormula(value))
    .slice(0, 12);
}

const superscripts: Record<string, string> = {
  "²": "2",
  "³": "3",
  "⁴": "4",
  "⁵": "5",
  "⁻": "-",
  "⁺": "+",
  ⁿ: "n",
};

function unicodeScripts(value: string) {
  return value
    .replace(/([A-Za-z0-9)\]}])?([²³⁴⁵⁻⁺ⁿ]+)/g, (_, base, script) => {
      const text = [...script].map((c) => superscripts[c] || c).join("");
      return (base || "{}") + "^{" + text + "}";
    })
    .replace(/√\s*\(([^()]{1,24})\)/g, "\\sqrt{$1}")
    .replace(/√\s*([A-Za-z0-9α-ωΑ-Ω]+)/g, "\\sqrt{$1}");
}

export type LatexResult = { tex: string; converted: boolean; safe: boolean };

export function formulaToLatex(
  input: string,
  delimited = false,
): LatexResult {
  // A leading minus in explicit TeX is part of the expression, never a list bullet.
  let value = delimited ? input.trim() : cleanFormula(input);
  let converted = false;
  for (const [pattern, replacement] of symbols) {
    const next = value.replace(pattern, replacement);
    if (next !== value) {
      value = next;
      converted = true;
    }
  }
  const scripts = unicodeScripts(value);
  if (scripts !== value) {
    value = scripts;
    converted = true;
  }
  value = value
    .replace(/(?<!\\)%/g, "\\%")
    .replace(/\s+/g, " ")
    .trim();
  return {
    tex: value,
    converted,
    safe:
      (delimited || likelyFormula(value)) &&
      !/\\href|\\url|\\html|\\class|\\style/i.test(value),
  };
}
