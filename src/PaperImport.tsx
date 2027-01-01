import { useRef, useState } from "react";
import { FileUp, X } from "lucide-react";
import { useStudy } from "./main";
import { importPapers } from "./agent/paperImport";
import type { QuizSession } from "./agent/types";

export function PaperImport({ onLoad }: { onLoad: (id: string) => void }) {
  const a = useStudy();
  const dialog = useRef<HTMLDialogElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<{
    input: unknown;
    added: QuizSession[];
  }>();
  const [error, setError] = useState("");
  const [reading, setReading] = useState(false);

  async function check(input: HTMLInputElement) {
    const selected = input.files?.[0];
    if (!selected) return;
    input.value = "";
    setReading(true);
    setPreview(undefined);
    setError("");
    try {
      const data = JSON.parse(await selected.text());
      const added = importPapers(data, a.all, a.state).slice(
        a.state.agent?.papers?.length || 0,
      );
      setPreview({ input: data, added });
    } catch (e) {
      setError(
        e instanceof SyntaxError
          ? "请检查试卷 JSON 格式。"
          : e instanceof Error
            ? e.message
            : "无法读取试卷",
      );
    } finally {
      setReading(false);
    }
  }

  function apply() {
    if (!preview?.added.length) return;
    try {
      // Validate again against the current sources and keep any newer answers.
      a.update((s) => {
        const papers = importPapers(preview.input, a.all, s);
        return { ...s, agent: { ...s.agent, papers } };
      });
      dialog.current?.close();
      onLoad(preview.added[0].paper!.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "试卷校验失败");
    }
  }

  return (
    <>
      <button
        className="btn soft"
        onClick={() => {
          setPreview(undefined);
          setError("");
          dialog.current?.showModal();
        }}
      >
        <FileUp size={16} />
        导入试卷
      </button>
      <dialog className="knowledgeDialog" aria-label="导入试卷" ref={dialog}>
        <div className="dialogTitle">
          <b>导入试卷</b>
          <button aria-label="关闭" onClick={() => dialog.current?.close()}>
            <X size={19} />
          </button>
        </div>
        <p>
          先将原卷、解答和教材添加到本课程，再选择按「试卷逐题对照」格式整理的
          JSON 文件。导入前会核对题号、公式和资料出处。
        </p>
        <input
          ref={file}
          type="file"
          hidden
          accept=".json,application/json"
          aria-label="选择试卷文件"
          onChange={(e) => check(e.currentTarget)}
        />
        {error && (
          <p role="alert" className="alert">
            {error}
          </p>
        )}
        {preview && (
          <div aria-live="polite">
            {preview.added.map((q) => (
              <p key={q.id}>
                <b>{q.paper!.title}</b> · {q.questions.length} 题 ·{" "}
                {q.questions.reduce((n, t) => n + t.study!.points, 0)} 分
              </p>
            ))}
            <p>
              {preview.added.length
                ? "只添加新试卷，保留已有试卷和作答记录。"
                : "所选试卷已存在，无需重复导入。"}
            </p>
          </div>
        )}
        <div className="row wrap">
          <button
            className="btn soft"
            disabled={reading}
            onClick={() => file.current?.click()}
          >
            {reading ? "核对中…" : "选择 JSON 文件"}
          </button>
          {!!preview?.added.length && (
            <button className="btn primary" onClick={apply}>
              确认导入 {preview.added.length} 套
            </button>
          )}
        </div>
      </dialog>
    </>
  );
}
