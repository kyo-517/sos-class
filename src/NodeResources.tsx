import {
  questionSources,
  questionPrompt,
  parseQuestions,
} from "./agent/questionSet";
import { useMemo, useState, type ReactNode } from "react";
import { ChevronRight, Play } from "lucide-react";
import { api, isGuideCard, readingProgress, type Item } from "./core";
import { useStudy, readingUnit } from "./main";
import { MathText } from "./MathFormula";
import type { KnowledgeNode } from "./agent/types";
import { nodeResources, nodeQuestions, startNodeQuiz } from "./nodeStudy";
import "./nodeStudy.css";

export function NodeResources({
  node,
  tab,
  select,
  heading,
  actions,
  children,
  relations,
}: {
  node: KnowledgeNode;
  heading: ReactNode;
  actions: ReactNode;
  children: ReactNode;
  relations: { count: number; list: ReactNode };
  tab: string;
  select: (t: string) => void;
}) {
  const a = useStudy();
  const resources = useMemo(
    () => nodeResources(a.all, a.state, node),
    [a.all, a.state, node],
  );
  const { sources, notes, cards, mistakes } = resources;
  const questions = useMemo(
    () => nodeQuestions(node, resources),
    [node, resources],
  );
  const [generating, setGenerating] = useState(false);
  const [notice, setNotice] = useState("");
  const evidence = useMemo(
    () => questionSources(node, sources),
    [node, sources],
  );
  async function generate() {
    if (generating || !evidence.length) return;
    setGenerating(true);
    setNotice("");
    try {
      const result = await api("ask?space=" + a.id, {
        prompt: questionPrompt(node, evidence, cards),
        history: [],
        brief: false,
        maxTokens: 4800,
      });
      const batch = parseQuestions(
        String(result.text || ""),
        node,
        evidence,
        cards,
      );
      if (!batch.length) {
        setNotice("没有找到有明确原文依据的新题，已保留现有题目。");
        return;
      }
      a.update((s) => {
        const sets = s.agent?.practiceSets;
        return {
          ...s,
          agent: {
            ...s.agent,
            practiceSets: {
              ...sets,
              [node.id]: [...(sets?.[node.id] || []), ...batch],
            },
          },
        };
      });
      setNotice(
        "已补充 " + batch.length + " 组闪卡和模拟题，下轮专项作答可用。",
      );
    } catch (e) {
      setNotice(
        e instanceof SyntaxError
          ? "题目格式异常，未保存。请重试。"
          : "出题失败，原有题目已保留。" +
              (e instanceof Error ? e.message : ""),
      );
    } finally {
      setGenerating(false);
    }
  }
  const existing = a.state.agent?.nodeQuizzes?.[node.id];
  const resume = existing?.status === "answering";
  const mark = a.state.agent?.knowledgeProgress?.[node.id],
    stats = mark?.quizStats;
  const tabs = [
    ["笔记", notes.length],
    ["错题", mistakes.length],
    ["闪卡", cards.length],
    ["课件", sources.length],
    ["相关知识点", relations.count],
  ] as const;
  const active = tab || tabs.find(([, n]) => n)?.[0] || "课件";
  const pageLabel = (page: Item) =>
    page.d.name +
    " · " +
    (page.stamp || "第 " + (page.i + 1) + " " + readingUnit(page.d));
  function openEntry(id: string, reviewed = false) {
    a.openPractice({
      view: 4,
      selected: id,
      tab: active,
      query: "",
      course: "",
      doc: "",
      reviewed,
      order: "资料顺序",
    });
  }
  function practice() {
    if (!resume) a.update((s) => startNodeQuiz(s, node.id, questions));
    a.openPractice({
      view: 9,
      nodeId: node.id,
      session: resume ? existing.id : "",
      index: resume ? existing.index : 0,
    });
  }
  const items =
    active === "相关知识点"
      ? []
      : active === "错题"
        ? mistakes.map((row) => ({
            key: row.id,
            title: row.question || row.title,
            meta:
              (row.reviewed ? "已复习" : "待复习") +
              " · " +
              (row.quiz ? "模拟题" : row.nodeId ? "图谱" : "闪卡") +
              " · 错 " +
              row.wrong +
              " 次",
            open: () => openEntry(row.id, row.reviewed),
          }))
        : (active === "笔记" ? notes : active === "闪卡" ? cards : sources).map(
            (page) => {
              if (active === "笔记")
                return {
                  key: page.key,
                  title: page.m.note!.trim(),
                  meta: pageLabel(page),
                  open: () => openEntry("page:" + page.key),
                };
              if (active === "闪卡")
                return {
                  key: page.key,
                  title: page.question,
                  meta:
                    (isGuideCard(page)
                      ? "复习库 · "
                      : page.card?.nodeId
                        ? "AI · "
                        : "") +
                    (page.card?.angle || "自测") +
                    " · " +
                    pageLabel(page) +
                    (page.card && page.card.refs.length > 1
                      ? " 等 " + page.card.refs.length + " 处"
                      : ""),
                  open: () =>
                    a.openPractice({
                      view: 2,
                      key: page.key,
                      scope: cards.map((x) => x.key),
                      nodeId: node.id,
                      doc: "",
                    }),
                };
              const p = readingProgress(a.state, page.d);
              return {
                key: page.key,
                title: pageLabel(page),
                meta:
                  (page.seen ? "已读" : "未读") +
                  " · 课件进度 " +
                  p.read +
                  "/" +
                  p.total +
                  " · " +
                  p.percent +
                  "%",
                open: () => a.jump(page),
              };
            },
          );
  return (
    <section className="nodeStudy" aria-label="知识点学习">
      <div className="nodeHeading">
        <div className="nodeIdentity">
          {heading}
          <div className="nodeStats">
            {stats ? (
              <span>
                专项答对{" "}
                <b>
                  {stats.correct}/{stats.attempts}
                </b>{" "}
                题{stats.skipped > 0 ? " · 跳过 " + stats.skipped + " 题" : ""}
              </span>
            ) : (
              <span>尚未专项作答</span>
            )}
            {!!mark?.due && (
              <span>
                {mark.due <= a.now
                  ? "已到复习时间"
                  : "下次复习 " +
                    new Date(mark.due).toLocaleString("zh-CN", {
                      month: "numeric",
                      day: "numeric",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
              </span>
            )}
          </div>
        </div>
        <div className="nodeActions">
          {actions}
          <button
            className="btn primary nodeStart"
            disabled={!resume && !questions.length}
            onClick={practice}
          >
            <Play size={15} />
            {resume
              ? "继续专项作答 · 第 " + (existing.index + 1) + " 题"
              : "专项模拟作答" +
                (questions.length ? " · " + questions.length + " 题" : "")}
          </button>
        </div>
      </div>
      {!resume && !questions.length && (
        <small>暂无可判分的题目。可在来源课件中补充复习卡片。</small>
      )}
      {children}
      <div className="resourceBar">
        <h3>关联资料</h3>
        <div className="nodeTabs">
          {tabs.map(([name, count]) => (
            <button
              key={name}
              aria-pressed={name === active}
              onClick={() => select(name)}
            >
              {name} <b>{count}</b>
            </button>
          ))}
        </div>
      </div>
      {active === "闪卡" && (
        <div className="deckTools">
          <span>
            {cards.length
              ? "按考点合并重复题，保留各页出处。"
              : "课件中没有提取到可靠的自测题。"}
            {a.config.model &&
              !!evidence.length &&
              " 补充出题会将相关课件摘录和已有题干发给当前模型。"}
          </span>
          {!!a.config.model && !!evidence.length && (
            <button
              className="btn soft"
              disabled={generating}
              onClick={generate}
            >
              {generating ? "生成中…" : "补充进阶题"}
            </button>
          )}
          {notice && <span role="status">{notice}</span>}
        </div>
      )}
      {active === "相关知识点" ? (
        relations.list
      ) : (
        <div className="nodeItems" key={active}>
          {items.map((item) => (
            <button key={item.key} onClick={item.open}>
              <span>
                <span>
                  <MathText text={item.title} />
                </span>
                <small>{item.meta}</small>
              </span>
              <ChevronRight size={15} />
            </button>
          ))}
          {!items.length && (
            <small>
              暂无关联{active}
              {active === "笔记" && sources.length > 0
                ? "，可在课件原页添加。"
                : "。"}
            </small>
          )}
        </div>
      )}
    </section>
  );
}
