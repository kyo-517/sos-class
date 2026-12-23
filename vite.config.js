import { defineConfig } from "vite";
import { cpSync } from "node:fs";
export default defineConfig({
  server: {
    proxy: {
      "/api": {
        target: "http://127.0.0.1:4317",
        changeOrigin: true,
        configure(proxy) {
          proxy.on("proxyReq", (req) => req.removeHeader("origin"));
        },
      },
    },
  },
  plugins: [
    {
      name: "pdf-assets",
      closeBundle() {
        for (const name of ["cmaps", "standard_fonts", "wasm"])
          cpSync("node_modules/pdfjs-dist/" + name, "dist/" + name, {
            recursive: true,
          });
      },
    },
  ],
});
