import { useState } from "react";
import {
  AlertCircle,
  Check,
  ChevronDown,
  Eye,
  EyeOff,
  ListChecks,
  LoaderCircle,
  Pencil,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import { api, review, wrong, type Item, type Page } from "./core";
import { MathFormula, MathParagraphs, MathText } from "./MathFormula";
import {
  cardRepairPrompt,
  parseStudyCard,
  studyCardPrompt,
} from "./studyCardParser";
import { useStudy } from "./main";
import { needsOcr } from "./pdfOcr";

function readableError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  if (/未返回|返回文本/.test(message))
    return "模型这次没有返回文本。可以再试一次，已有学习卡不会被覆盖。";
  if (/格式不完整/.test(message))
    return "模型返回的内容过长或不完整，已有学习卡不受影响。再试一次会重新生成。";
  if (/额度|quota|401|403/i.test(message))
    return message + "；已有学习卡不会受影响。";
  return message || "没有生成成功，请重试。";
}

function cardProvenance(hasCard: boolean, savedModel: string, current: string) {
  if (savedModel)
    return `模型初稿由 ${savedModel} 生成，内容保存在本页，可以继续手动编辑。`;
  if (hasCard)
    return current
      ? `这张学习卡已保存在本页；重新生成时会使用当前接入的模型 ${current}。`
      : "这张学习卡已保存在本页，可以在本机继续查看和编辑。";
  if (current)
    return `将结合本页内容，使用当前接入的模型 ${current} 生成讲解、记忆要点和自测题。`;
  return "接入模型后，Agent 会把课件里的概念和公式讲清楚，并生成一道自测题。";
}

export function StudyCard({ x }: { x: Item }) {
  const a = useStudy(),
    m = x.m,
    [generating, setGenerating] = useState(false),
    [generationError, setGenerationError] = useState(""),
    [reveal, flip] = useState(false);
  const explanation = m.explanation?.trim() || "";
  const keyPoints = m.keyPoints || [];
  const prebuiltQuiz = x.d.ext === "quiz";
  const question = m.question ?? (prebuiltQuiz ? x.question : "");
  const answer = m.answer ?? (prebuiltQuiz ? x.answer : "");
  const savedModel = m.cardModel?.trim() || "";
  const hasExplanation = !!explanation;
  const hasSelfTest = !!(question.trim() || answer.trim());
  const hasCard = !!(hasExplanation || keyPoints.length || hasSelfTest);
  const modelNote = cardProvenance(hasCard, savedModel, a.config.model);
  const readingMinutes = hasExplanation
    ? Math.max(
        1,
        Math.ceil(
          (explanation.replace(/\s/g, "").length +
            keyPoints.join("").replace(/\s/g, "").length) /
            350,
        ),
      )
    : 0;
  const cardHeading =
    hasExplanation && hasSelfTest
      ? "理解这一页，再自测一遍"
      : hasExplanation
        ? "这一页的讲解已经整理好"
        : hasSelfTest
          ? "用一道题检验这一页"
          : "把这一页整理成学习卡";
  const formula = x.formula || [];
  const rawText = x.text?.trim() || "";

  const pending = x.d.ext === "pdf" && !m.ocr && needsOcr(x);
  const scanning = pending && x.d.scanning;
  const updated = m.cardAt && (m.ocrAt ?? x.ocrAt ?? 0) > m.cardAt;

  async function generate() {
    if (generating) return;
    setGenerating(true);
    setGenerationError("");
    try {
      // Older imports can still be awaiting OCR. Use the returned page for
      // this request, without waiting for React's next document refresh.
      let page: Page = x;
      if (pending && a.config.book) {
        const result = await api("recognize?space=" + a.id, {
          id: x.d.id,
          page: x.i,
        });
        page = result.page;
        a.reload();
        if (!page?.ocrDone || !page.text.trim())
          throw Error("未能识别本页文字，请核对原页后重试。");
      }
      const prompt = studyCardPrompt({
        course: x.d.course,
        title: m.title || page.title,
        context: x.context,
        formula: m.formula ?? page.formula,
        text: page.text,
        ocr: !!(m.ocr || page.ocrDone),
        imagePending:
          x.d.ext === "pdf" &&
          !m.ocr &&
          (needsOcr(page) || (!!page.imageHeavy && !page.ocrAt)),
      });
      const firstReply = await api("ask?space=" + a.id, {
        prompt,
        history: [],
        brief: false,
        maxTokens: 6500,
      });
      const first = String(firstReply.text || "");
      let card,
        generatedBy = String(firstReply.model || a.config.model || "");
      try {
        card = parseStudyCard(first);
      } catch {
        const repairReply = await api("ask?space=" + a.id, {
          prompt: cardRepairPrompt(first),
          history: [],
          brief: false,
          maxTokens: 6500,
        });
        generatedBy = String(repairReply.model || generatedBy);
        const repaired = String(repairReply.text || "");
        card = parseStudyCard(repaired);
      }
      a.mark(x.key, {
        ...card,
        cardModel: generatedBy.trim().slice(0, 160) || undefined,
        cardAt: Date.now(),
      });
      flip(false);
    } catch (error) {
      setGenerationError(readableError(error));
    } finally {
      setGenerating(false);
    }
  }

  return (
    <section className="studyCard" aria-label="本页学习卡片">
      <div className="studyCardHead">
        <div className="studyCardIntro">
          <span className="studyCardEyebrow">
            <Sparkles size={14} />
            Agent 学习卡
          </span>
          <h3>{cardHeading}</h3>
          <p>{modelNote}</p>
          {hasCard && (
            <div className="studyCardMeta" aria-label="学习卡概览">
              {hasExplanation && <span>预计阅读 {readingMinutes} 分钟</span>}
              {!!keyPoints.length && <span>{keyPoints.length} 条记忆要点</span>}
              {hasSelfTest && <span>1 道自测题</span>}
            </div>
          )}
        </div>
        {a.config.model ? (
          <button
            type="button"
            className="btn primary studyCardGenerate"
            disabled={generating || scanning}
            aria-busy={generating}
            onClick={generate}
          >
            {generating ? (
              <LoaderCircle className="studySpin" size={17} />
            ) : hasCard ? (
              <RotateCcw size={16} />
            ) : (
              <Sparkles size={16} />
            )}
            {generating
              ? hasCard
                ? "正在重新整理…"
                : "正在生成…"
              : hasCard
                ? "重新生成学习卡"
                : "生成讲解与自测"}
          </button>
        ) : (
          <button type="button" className="btn soft" onClick={() => a.go(7)}>
            去接入模型
          </button>
        )}
      </div>

      {pending && (
        <p className="studyCardSaved" role="status">
          {scanning
            ? "正在识别本页图片文字，完成后即可生成学习卡。"
            : a.config.book
              ? "生成学习卡前会先在本机识别本页图片文字。"
              : "本页图片文字尚未识别，学习卡可能遗漏内容。"}
        </p>
      )}
      {x.imageHeavy && x.ocrDone && !x.ocrAt && !m.ocr && (
        <p className="studyCardSaved" role="status">
          OCR 未提取到额外文字，请对照原图核对本页内容。
        </p>
      )}
      {!!updated && hasCard && (
        <p className="studyCardSaved" role="status">
          本页已补充图片文字。当前学习卡仍是旧版，重新生成后会使用更新的原文。
        </p>
      )}

      {generationError && (
        <div className="studyCardError" role="alert">
          <AlertCircle size={18} />
          <div>
            <b>这次没有生成成功</b>
            <p>{generationError}</p>
          </div>
          <button
            type="button"
            className="btn soft"
            disabled={generating || scanning}
            onClick={generate}
          >
            再试一次
          </button>
        </div>
      )}

      {generating && (
        <div className="studyCardProgress" role="status" aria-live="polite">
          <LoaderCircle className="studySpin" size={22} />
          <div>
            <b>
              {hasCard ? "正在重新组织本页内容…" : "正在阅读本页并组织讲解…"}
            </b>
            <p>
              {hasCard
                ? "新内容成功返回后才会替换当前学习卡。"
                : "通常需要几秒，成功后会自动保存到这一页。"}
            </p>
          </div>
        </div>
      )}

      {hasCard && (
        <div
          className={
            generating ? "studyCardBody regenerating" : "studyCardBody"
          }
        >
          {explanation && (
            <section className="studyCardSection">
              <div className="studyCardSectionHead">
                <span className="studyCardMark">理解</span>
                <h4>先弄懂这一页</h4>
              </div>
              <MathParagraphs className="studyCardCopy" text={explanation} />
            </section>
          )}

          {!!keyPoints.length && (
            <section className="studyCardSection">
              <div className="studyCardSectionHead">
                <span className="studyCardMark">记忆</span>
                <h4>抓住这些要点</h4>
              </div>
              <ol className="studyCardPoints">
                {keyPoints.map((point, index) => (
                  <li key={index + point}>
                    <span>{index + 1}</span>
                    <div>
                      <MathText text={point} />
                    </div>
                  </li>
                ))}
              </ol>
            </section>
          )}

          {(question.trim() || answer.trim()) && (
            <section className="studyCardSection studyCardQuiz">
              <div className="studyCardSectionHead">
                <span className="studyCardMark">自测</span>
                <h4>现在试着回答</h4>
              </div>
              <div className="studyCardQuestion">
                <MathText text={question || "请回忆并复述本页的核心内容。"} />
              </div>
              <div className="studyCardQuizActions">
                <button
                  type="button"
                  className="btn soft"
                  aria-expanded={reveal}
                  onClick={() => flip(!reveal)}
                >
                  {reveal ? <EyeOff size={16} /> : <Eye size={16} />}
                  {reveal ? "收起参考答案" : "查看参考答案"}
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    a.mark(x.key, review(m, false));
                    flip(true);
                  }}
                >
                  <AlertCircle size={16} />
                  {wrong(x) ? "已加入错题" : "加入错题"}
                </button>
              </div>
              {reveal && (
                <div className="studyCardAnswer" aria-live="polite">
                  <small>参考答案</small>
                  <MathParagraphs
                    className="studyCardAnswerText"
                    text={answer || "暂无参考答案，可以在下方编辑学习卡补充。"}
                  />
                </div>
              )}
            </section>
          )}

          <div className="studyCardSaved">
            <Check size={15} />
            已保存到本页，下次打开仍会保留
          </div>
        </div>
      )}

      {!hasCard && !generating && !generationError && (
        <div className="studyCardPreview" aria-label="生成内容预览">
          <span>
            <b>讲解</b>
            公式与概念的含义
          </span>
          <span>
            <b>要点</b>
            3—5条记忆线索
          </span>
          <span>
            <b>自测</b>
            题目与参考答案
          </span>
        </div>
      )}

      <details className="studyCardEditor" key={"edit-" + x.key}>
        <summary>
          <Pencil size={14} />
          编辑学习卡
        </summary>
        <div className="studyCardEditorGrid">
          <label>
            标题
            <input
              value={m.title ?? x.title}
              onChange={(e) => a.mark(x.key, { title: e.target.value })}
            />
          </label>
          <label>
            讲解
            <textarea
              rows={5}
              placeholder="可以补充自己的理解或改写讲解…"
              value={m.explanation ?? ""}
              onChange={(e) => a.mark(x.key, { explanation: e.target.value })}
            />
          </label>
          <label>
            记忆要点（每行一条）
            <textarea
              rows={4}
              placeholder="每条写一个结论、条件或易错点"
              value={(m.keyPoints || []).join("\n")}
              onChange={(e) =>
                a.mark(x.key, {
                  keyPoints: e.target.value
                    .split(/\r?\n/)
                    .map((value) => value.trim())
                    .filter(Boolean),
                })
              }
            />
          </label>
          <label>
            自测题
            <textarea
              rows={3}
              value={m.question ?? (prebuiltQuiz ? x.question : "")}
              onChange={(e) => a.mark(x.key, { question: e.target.value })}
            />
          </label>
          <label>
            参考答案
            <textarea
              rows={4}
              value={m.answer ?? (prebuiltQuiz ? x.answer : "")}
              onChange={(e) => a.mark(x.key, { answer: e.target.value })}
            />
          </label>
          <label>
            公式（每行一个，支持 LaTeX）
            <textarea
              className="formulaEditor"
              rows={3}
              placeholder="例如：\\frac{a}{b} = c"
              value={formula.join("\n")}
              onChange={(e) =>
                a.mark(x.key, {
                  formula: e.target.value
                    .split(/\r?\n/)
                    .map((value) => value.trim())
                    .filter(Boolean),
                })
              }
            />
          </label>
        </div>
      </details>

      {(formula.length > 0 || rawText || m.ocr) && (
        <details className="studyCardSource" key={"source-" + x.key}>
          <summary>
            <ChevronDown size={15} />
            查看本页原文与自动提取内容
            <small>核对出处，或手动校正识别问题</small>
          </summary>
          {formula.length > 0 && (
            <div className="formulaStack">
              {formula.map((value, index) => (
                <MathFormula key={index + value} source={value} block />
              ))}
              <small>
                自动提取的公式可能有排版或缺字，可在“编辑学习卡”里校正。
              </small>
            </div>
          )}
          {rawText && (
            <div className="studyCardRaw">
              <small>
                {m.ocr || x.ocrDone
                  ? "本页原文（含 OCR 识别结果）"
                  : "本页原文"}
              </small>
              <p>{rawText}</p>
            </div>
          )}
        </details>
      )}

      {!m.explanation && !m.question && prebuiltQuiz && (
        <div className="studyCardSaved">
          <ListChecks size={15} /> 这道自测题来自当前资料
        </div>
      )}
    </section>
  );
}
