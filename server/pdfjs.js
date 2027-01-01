import { dirname, sep } from "node:path";
import { fileURLToPath } from "node:url";

// Node reads filesystem paths, but PDF.js requires a trailing "/" on Windows too.
const pdfRoot = dirname(
  fileURLToPath(import.meta.resolve("pdfjs-dist/package.json")),
).replaceAll(sep, "/");

export const pdfResources = {
  cMapUrl: `${pdfRoot}/cmaps/`,
  cMapPacked: true,
  standardFontDataUrl: `${pdfRoot}/standard_fonts/`,
};

// This path reads PDF text and bookmarks. PDF.js probes an optional
// native canvas renderer while it is imported and prints warnings to stderr
// when that renderer is absent. The native macOS version omits it, so ignore
// those three load/polyfill messages while importing and preserve all other
// warnings from PDF.js or the application.
const optionalRenderer = [
  'Cannot load "@napi-rs/canvas" package:',
  "Cannot polyfill `DOMMatrix`",
  "Cannot polyfill `Path2D`",
];

export async function loadPdfjs() {
  const warn = console.warn;
  console.warn = (...args) => {
    const message = args.map(String).join(" ");
    if (optionalRenderer.some((prefix) => message.includes(prefix))) return;
    warn.apply(console, args);
  };
  try {
    return await import("pdfjs-dist/legacy/build/pdf.mjs");
  } finally {
    console.warn = warn;
  }
}
