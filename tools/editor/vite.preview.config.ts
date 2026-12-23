// MCP サーバが絵を撮るページ（src/preview-page.tsx）を、1 つのスクリプト dist-preview/preview.js にまとめる（#1262）。
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  build: {
    outDir: "dist-preview",
    emptyOutDir: true,
    sourcemap: false,
    lib: { entry: "src/preview-page.tsx", formats: ["iife"], name: "JsonUIPreview", fileName: () => "preview.js" },
  },
});
