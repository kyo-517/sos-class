import { useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  Highlighter,
  ListRestart,
  NotebookPen,
  Pencil,
  Pin,
  Search,
  X,
} from "lucide-react";
import { useStudy } from "./main";
import { review, type Item } from "./core";
import { MathParagraphs, MathText } from "./MathFormula";
import { PaperContent, PaperSolution } from "./PaperContent";
import { solutionSteps } from "./paperFormat";
import { PracticeLinks } from "./PracticeLinks";
import {
  bookEntries,
  filterEntries,
  recordMistakes,
  type BookFilter,
  type Entry,
} from "./notebook";
import "./notebook.css";

function EditNote({ page }: { page: Item }) {
  const a = useStudy(),
    dialog = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState("");
  return (
    <>
      <button
        className="btn soft"
        onClick={() => {
          setDraft(page.m.note || "");
          dialog.current?.showModal();
        }}
      >
        <Pencil size={14} />
        编辑笔记
      </button>
      <dialog className="bookEditor" ref={dialog}>
        <div className="row between">
          <strong>编辑笔记</strong>
          <button aria-label="关闭" onClick={() => dialog.current?.close()}>
            <X size={18} />
          </button>
        </div>
        <p>
          {page.d.name} · {page.stamp || "第 " + (page.i + 1) + " 页"}
        </p>
        <textarea
          aria-label="笔记内容"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
        />
        <div className="row between">
          <button className="btn" onClick={() => dialog.current?.close()}>
            取消
          </button>
          <button
            className="btn primary"
            disabled={!draft.trim()}
            onClick={() => {
              a.mark(page.key, { note: draft });
              dialog.current?.close();
            }}
          >
            保存笔记
          </button>
        </div>
      </dialog>
    </>
  );
}

function Detail({ row, tab }: { row: Entry; tab: string }) {
  const a = useStudy();
  const { page, nodeId, quiz, reviewed } = row;
  function toggle() {
    a.update((s) => {
      if (quiz) {
        const history = recordMistakes(s.agent?.quizMistakes, s.agent?.quiz);
        return {
          ...s,
          agent: {
            ...s.agent,
            quizMistakes: history.map((q) =>
              q.answer === quiz.answer ? { ...q, reviewed: !reviewed } : q,
            ),
          },
        };
      }
      const change = (mark: Item["m"]) =>
        reviewed
          ? {
              ...mark,
              wrong: mark.wrong || row.wrong,
              level: 0,
              due: Date.now(),
            }
          : review(mark, true);
      if (nodeId) {
        const marks = s.agent?.knowledgeProgress || {};
        return {
          ...s,
          agent: {
            ...s.agent,
            knowledgeProgress: { ...marks, [nodeId]: change(marks[nodeId]) },
          },
        };
      }
      if (page)
        return {
          ...s,
          marks: { ...s.marks, [page.key]: change(s.marks[page.key] || {}) },
        };
      return s;
    });
  }
  const source = row.items[0];
  const fromNode =
    a.previous?.practice?.view === 3 &&
    a.practiceStart?.view === 4 &&
    a.practiceStart.selected === row.id
      ? a.previous.practice.selected
      : undefined;
  return (
    <article className="bookDetail">
      <div className="row wrap between">
        <small>
          {quiz ? "模拟作答" : nodeId ? "知识图谱" : source?.d.course}{" "}
          {tab === "错题" && " · 累计错误 " + row.wrong + " 次"}
        </small>
        {tab === "笔记" && page && (
          <div className="row wrap">
            <button
              className="btn soft"
              aria-pressed={!!page.m.notePinned}
              onClick={() =>
                a.mark(page.key, { notePinned: !page.m.notePinned })
              }
            >
              <Pin size={14} />
              {page.m.notePinned ? "取消置顶" : "置顶"}
            </button>
            <EditNote page={page} />
          </div>
        )}
        {tab === "错题" && (
          <button className="btn soft" onClick={toggle}>
            <Check size={15} />
            {reviewed
              ? "移回待复习"
              : quiz
                ? "标为已复习"
                : "记住了 · 明天复习"}
          </button>
        )}
      </div>
      <h2>
        <MathText text={row.title} />
      </h2>
      {source && (
        <button className="bookOrigin" onClick={() => a.jump(source)}>
          {source.d.name} · {source.stamp || "第 " + (source.i + 1) + " 页"} ↗
        </button>
      )}
      {tab === "笔记" && (
        <MathParagraphs className="bookText" text={page?.m.note} />
      )}
      {tab === "错题" && (
        <>
          {quiz?.task.study && solutionSteps(quiz.task.answer).length ? (
            <PaperContent text={quiz.task.question} />
          ) : (
            <MathParagraphs className="bookText" text={row.question} />
          )}
          {quiz && (
            <>
              {quiz.task.options?.map((option) => (
                <div key={option}>
                  <MathText text={option} />
                </div>
              ))}
              {quiz.task.study && solutionSteps(quiz.task.answer).length ? (
                <>
                  <h3>我的作答</h3>
                  <PaperContent text={quiz.answer.text} />
                </>
              ) : (
                <p>
                  我的作答 · <MathText text={quiz.answer.text} />
                </p>
              )}
              <p>{quiz.answer.feedback}</p>
            </>
          )}
          {row.answer && (
            <details className="bookSolution">
              <summary>查看参考答案</summary>
              {quiz?.task.study && solutionSteps(row.answer).length ? (
                <PaperSolution text={row.answer} />
              ) : (
                <MathParagraphs className="bookText" text={row.answer} />
              )}
            </details>
          )}
          {nodeId && (
            <button
              className="btn soft"
              onClick={() => {
                a.setFocus("knowledge:" + nodeId);
                a.go(3);
              }}
            >
              在图谱中复习此节点
            </button>
          )}
          {page?.m.note && (
            <>
              <strong>本页笔记</strong>
              <MathParagraphs className="bookText" text={page.m.note} />
            </>
          )}
        </>
      )}
      {tab === "勾画" && page && (
        <button className="btn soft" onClick={() => a.jump(page)}>
          回到原页查看 {page.m.strokes?.length} 处勾画
        </button>
      )}
      <PracticeLinks
        task={
          quiz?.task || {
            nodeId: row.nodeId || fromNode,
            topic: row.title,
            question: row.question,
            refs: row.items.map((x) => x.key),
          }
        }
      />
    </article>
  );
}

export function Notes() {
  const a = useStudy(),
    saved = a.practiceStart;
  const [f, set] = useState<BookFilter>(
    saved?.view === 4
      ? saved
      : {
          view: 4,
          tab: a.reviewMode === "错题" ? "错题" : "笔记",
          query: "",
          course: "",
          doc: "",
          selected: "",
          reviewed: false,
          order: "资料顺序",
        },
  );
  const groups = useMemo(
    () =>
      ["笔记", "错题", "勾画"].map((tab) => bookEntries(a.all, a.state, tab)),
    [a.all, a.state],
  );
  const tabs = ["笔记", "错题", "勾画"],
    wrong = f.tab === "错题",
    rows = groups[tabs.indexOf(f.tab)];
  const docs = [...new Set(rows.flatMap((r) => r.items.map((x) => x.d)))];
  const courses = [...new Set(docs.map((d) => d.course))];
  const list = filterEntries(rows, f),
    current = list.find((x) => x.id === f.selected) || list[0];
  const active = useRef<HTMLButtonElement>(null);
  // Keep the open note selected when pinning changes its position.
  const currentId = current?.id;
  useLayoutEffect(() => {
    if (currentId && f.selected !== currentId)
      set((prev) => ({ ...prev, selected: currentId }));
  }, [currentId, f.selected]);
  useLayoutEffect(() => {
    a.practice.current = { ...f, selected: current?.id || "" };
  });
  useLayoutEffect(() => {
    const button = active.current;
    if (button && button.parentElement) {
      const box = button.parentElement;
      if (
        button.offsetTop < box.scrollTop ||
        button.offsetTop + button.offsetHeight >
          box.scrollTop + box.clientHeight
      )
        box.scrollTop = button.offsetTop;
    }
  }, [current?.id]);
  function patch(changes: Partial<BookFilter>) {
    set({ ...f, selected: "", ...changes });
  }
  const reset = { course: "", doc: "", query: "", order: "资料顺序" };
  const pending = groups[1].filter((r) => !r.reviewed).length;
  const icons = [NotebookPen, ListRestart, Highlighter];
  return (
    <section className="book">
      <div className="bookTabs">
        {tabs.map((tab, i) => {
          const Icon = icons[i];
          return (
            <button
              key={tab}
              aria-pressed={tab === f.tab}
              onClick={() => patch({ ...reset, tab, reviewed: false })}
            >
              <Icon size={16} />
              {tab}
              <span>{i === 1 ? pending : groups[i].length}</span>
            </button>
          );
        })}
      </div>
      <div className="bookPanel">
        <div className="bookTools">
          <label>
            <Search size={16} />
            <input
              type="search"
              aria-label="搜索当前分类"
              placeholder="搜索标题、正文、题目或页码"
              value={f.query}
              onChange={(e) => patch({ query: e.target.value })}
            />
          </label>
          <select
            aria-label="课程"
            value={f.course}
            onChange={(e) => patch({ course: e.target.value, doc: "" })}
          >
            <option value="">全部课程</option>
            {courses.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
          <select
            aria-label="课件"
            value={f.doc}
            onChange={(e) => patch({ doc: e.target.value })}
          >
            <option value="">全部课件</option>
            {docs
              .filter((d) => !f.course || d.course === f.course)
              .map((d) => (
                <option value={d.id} key={d.id}>
                  {d.name}
                </option>
              ))}
          </select>
          <select
            aria-label="排序"
            value={f.order}
            onChange={(e) => patch({ order: e.target.value })}
          >
            {[
              "资料顺序",
              "标题",
              ...(wrong ? ["错误最多", "到期优先"] : []),
            ].map((order) => (
              <option key={order}>{order}</option>
            ))}
          </select>
        </div>
        {wrong && (
          <div className="bookStatus">
            {[false, true].map((v) => (
              <button
                key={String(v)}
                aria-pressed={f.reviewed === v}
                onClick={() => patch({ reviewed: v })}
              >
                {v ? "已复习 " + (rows.length - pending) : "待复习 " + pending}
              </button>
            ))}
            {!!groups[1].some((r) => r.page && !r.reviewed && r.answer) && (
              <button onClick={() => a.go(2, "", "错题")}>
                复习全部错题闪卡 →
              </button>
            )}
          </div>
        )}
        {current ? (
          <div className="bookGrid">
            <div className="bookIndex">
              <div className="row between">
                <strong>
                  {f.tab}索引 · {list.length}
                </strong>
                {(f.course || f.doc || f.query) && (
                  <button onClick={() => patch(reset)}>清除筛选</button>
                )}
              </div>
              <div className="bookRows">
                {list.map((r) => {
                  const x = r.items[0];
                  return (
                    <button
                      key={r.id}
                      ref={current === r ? active : null}
                      aria-current={r === current}
                      onClick={() => patch({ selected: r.id })}
                    >
                      <small>
                        {r.quiz
                          ? "模拟作答"
                          : r.nodeId
                            ? "知识图谱"
                            : x?.d.name}
                      </small>
                      <b>
                        {f.tab === "笔记" && r.page?.m.notePinned && (
                          <Pin size={13} />
                        )}{" "}
                        <MathText text={r.title} />
                      </b>
                      <small>
                        {x && (x.stamp || "第 " + (x.i + 1) + " 页")}
                        {wrong
                          ? " · 错 " + r.wrong + " 次"
                          : f.tab === "笔记"
                            ? " · " + r.page?.m.note?.trim().length + " 字"
                            : " · " + r.page?.m.strokes?.length + " 处"}
                      </small>
                    </button>
                  );
                })}
              </div>
            </div>
            <Detail key={f.tab + current.id} row={current} tab={f.tab} />
          </div>
        ) : (
          <div className="bookEmpty">
            {f.course || f.doc || f.query ? (
              <>
                <p>没有符合条件的{f.tab}</p>
                <button className="btn soft" onClick={() => patch(reset)}>
                  清除筛选
                </button>
              </>
            ) : wrong ? (
              <p>{f.reviewed ? "暂无已复习的错题" : "没有待复习的错题"}</p>
            ) : (
              <>
                <p>在课件阅读页添加{f.tab}，这里会按来源自动汇总。</p>
                <button className="btn soft" onClick={() => a.go(1)}>
                  打开课程资料
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
