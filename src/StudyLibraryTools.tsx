import { useRef, useState } from "react";
import { useStudy } from "./main";
import { validateLibrary } from "./agent/libraryImport";
import { buildKnowledgeGraph } from "./agent/knowledge";
import type { StudyLibrary } from "./agent/types";

export function StudyLibraryTools({
  onLoad,
}: {
  onLoad: (id: string) => void;
}) {
  const a = useStudy();
  const current = a.state.agent?.studyLibrary;
  const file = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<StudyLibrary>();
  const [error, setError] = useState("");
  const active =
    a.state.agent?.knowledge?.nodes.filter((n) => n.guide).length || 0;
  function download() {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(
      new Blob([JSON.stringify(current, null, 2)], {
        type: "application/json",
      }),
    );
    link.download =
      (a.config.spaces.find((s) => s.id === a.id)?.name || "课程") +
      "复习库.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  async function preview(input: HTMLInputElement) {
    const selected = input.files?.[0];
    input.value = "";
    if (!selected) return;
    setDraft(undefined);
    setError("");
    try {
      setDraft(
        validateLibrary(JSON.parse(await selected.text()), a.all, a.state),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "无法读取复习库");
    }
  }
  function apply() {
    try {
      const library = validateLibrary(draft, a.all, a.state);
      const knowledge = buildKnowledgeGraph(a.all, {
        ...a.state,
        agent: { ...a.state.agent, studyLibrary: library },
      });
      a.update((s) => ({
        ...s,
        agent: { ...s.agent, studyLibrary: library, knowledge },
      }));
      setDraft(undefined);
      onLoad(library.entry);
    } catch (e) {
      setError(e instanceof Error ? e.message : "复习库校验失败");
    }
  }
  return (
    <div className="libraryTools">
      <p>
        {current
          ? "复习库已启用，按章节保留用法、条件、证明和例题。导出的 JSON 含短摘录，不含学习记录和聊天。"
          : "已有复习库 JSON 时，可导入已整理的讲解、习题和知识点关系。需要本课程的对应原文。"}
      </p>
      {current && active < current.nodes.length && (
        <p className="alert">
          {current.nodes.length - active}{" "}
          个知识点的主来源已被排除或无法核对，暂不显示。
        </p>
      )}
      <input
        ref={file}
        type="file"
        hidden
        accept=".json,application/json"
        aria-label="选择复习库文件"
        onChange={(e) => preview(e.currentTarget)}
      />
      <div className="row wrap">
        {current && (
          <button className="btn soft" onClick={download}>
            导出复习库
          </button>
        )}
        <button className="btn soft" onClick={() => file.current?.click()}>
          导入复习库
        </button>
      </div>
      {error && <p className="alert">{error}</p>}
      {draft && (
        <>
          <p>
            已核对 {Object.keys(draft.evidence).length} 处原文。
            {draft.nodes.length} 个知识点 · {draft.edges.length} 条关系 ·{" "}
            {draft.nodes.length * 3} 张闪卡。
            {current
              ? "应用后将替换当前复习库，保留同编号的学习记录。"
              : "应用后将按复习库展示图谱。"}
          </p>
          <div className="row wrap">
            <button className="btn primary" onClick={apply}>
              应用复习库
            </button>
            <button className="btn soft" onClick={() => setDraft(undefined)}>
              取消
            </button>
          </div>
        </>
      )}
    </div>
  );
}
