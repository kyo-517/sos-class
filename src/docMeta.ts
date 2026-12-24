import type { Doc } from "./core";

export type DocFace = {
  key:
    "replay" | "captions" | "slides" | "document" | "text" | "quiz" | "image";
  label: string;
  detail?: string;
};

// Describe what the learner will actually see. This is deliberately separate
// from Role, which controls how the assistant uses the material.
export function docFace(d: Doc): DocFace {
  const ext = d.ext.toLowerCase();
  if (ext === "lesson") {
    const captions = d.subtitled !== false;
    const screenshots = d.pages.some((page) => !!page.image);
    if (d.recording)
      return {
        key: "replay",
        label: captions ? "回放 + 字幕" : "课堂回放",
        detail: screenshots ? "含课堂画面" : undefined,
      };
    return {
      key: "captions",
      label: captions ? "仅字幕" : "课堂文字稿",
      detail: screenshots ? "含课堂画面" : "已按章节整理",
    };
  }
  if (ext === "vtt" || ext === "srt")
    return { key: "captions", label: "仅字幕", detail: "逐条字幕" };
  if (ext === "quiz") return { key: "quiz", label: "自测题" };
  if (ext === "pdf") return { key: "slides", label: "PDF 文档" };
  if (ext === "pptx") return { key: "slides", label: "PPT 课件" };
  if (ext === "docx") return { key: "document", label: "Word 文档" };
  if (ext === "md" || ext === "txt") return { key: "text", label: "文字资料" };
  if (/^(png|jpe?g|webp)$/.test(ext))
    return { key: "image", label: "图片资料" };
  return { key: "document", label: ext.toUpperCase() + " 资料" };
}

export function countLabel(d: Doc) {
  if (d.ext === "lesson") return d.pages.length + " 个片段";
  if (d.ext === "quiz") return d.pages.length + " 题";
  return d.pages.length + " 页";
}
