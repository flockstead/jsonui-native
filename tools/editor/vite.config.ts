import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  // スキーマ（../../schema）を取り込むので、開発サーバにそこだけ読ませる。
  // /v1/ は手元の配信の Worker（tools/hosting の pnpm run dev）へ回す。
  server: { fs: { allow: [".", "../../schema"] }, proxy: { "/v1": "http://localhost:8787" } },
  build: { outDir: "dist", sourcemap: true },
});
