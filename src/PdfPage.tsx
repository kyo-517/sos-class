import { useEffect, useRef, useState } from "react";
import type { Item } from "./core";
import { useStudy } from "./main";

export function Pdf({ x }: { x: Item }) {
  const a = useStudy(),
    canvas = useRef<HTMLCanvasElement>(null),
    [err, set] = useState("");
  const [doc, loaded] = useState<import("pdfjs-dist").PDFDocumentProxy>();
  useEffect(() => {
    let disposed = false,
      stop = () => {};
    async function load() {
      const pdf = await import("pdfjs-dist");
      pdf.GlobalWorkerOptions.workerSrc = (
        await import("pdfjs-dist/build/pdf.worker.min.mjs?url")
      ).default;
      if (disposed) return;
      const job = pdf.getDocument({
        url: "/api/file?space=" + a.id + "&id=" + x.d.id,
        cMapUrl: "/cmaps/",
        cMapPacked: true,
        standardFontDataUrl: "/standard_fonts/",
        wasmUrl: "/wasm/",
        disableStream: true,
        disableAutoFetch: true,
        rangeChunkSize: 262144,
      });
      // A quick return to practice can unmount the reader while PDF.js
      // is parsing its header. Let initialization settle before teardown.
      stop = () => {
        const release = () => job.destroy();
        void job.promise
          .then(release, release)
          .catch((e) => console.warn("关闭课件失败", e));
      };
      const result = await job.promise;
      if (!disposed) loaded(result);
    }
    load().catch((e) => {
      if (!disposed) set(e.message);
    });
    return () => {
      disposed = true;
      stop();
    };
  }, [a.id, x.d.id]);
  useEffect(() => {
    if (!doc) return;
    let disposed = false,
      stop = () => {};
    set("");
    async function draw() {
      const page = await doc!.getPage(x.i + 1);
      if (disposed) return;
      const viewport = page.getViewport({
        scale: 1500 / page.getViewport({ scale: 1 }).width,
      });
      const el = canvas.current!;
      el.width = viewport.width;
      el.height = viewport.height;
      const task = page.render({ canvas: el, viewport });
      stop = () => {
        task.cancel();
        page.cleanup();
      };
      await task.promise;
    }
    draw().catch((e) => {
      if (!disposed) set(e.message);
    });
    return () => {
      disposed = true;
      stop();
    };
  }, [doc, x.i]);
  return err ? (
    <p>{err}</p>
  ) : (
    <canvas
      key={x.i}
      ref={canvas}
      style={{ width: "100%", display: "block" }}
    />
  );
}
