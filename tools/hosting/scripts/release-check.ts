// 本物の D1 で、まとめて公開と戻すを 1 回だけ確かめる（src/release-check.ts）。scripts/deploy.mjs が見本の公開の後に動かす。
// 要る環境変数: CLOUDFLARE_API_TOKEN・CLOUDFLARE_ACCOUNT_ID・JSONUI_D1_DATABASE_ID（deploy.mjs が渡す）。トークンは出力に出さない。

import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import { D1HttpDatabase } from "../src/d1-http.ts";
import { ensureReleaseCheck } from "../src/release-check.ts";
import { Store } from "../src/store.ts";

const token = process.env.CLOUDFLARE_API_TOKEN ?? "";
const accountId = process.env.CLOUDFLARE_ACCOUNT_ID ?? "";
const databaseId = process.env.JSONUI_D1_DATABASE_ID ?? "";
if (token === "" || accountId === "" || databaseId === "") {
  console.error("CLOUDFLARE_API_TOKEN・CLOUDFLARE_ACCOUNT_ID・JSONUI_D1_DATABASE_ID が要る");
  process.exit(1);
}
const store = new Store(new D1HttpDatabase({ accountId, databaseId, token }));
const result = await ensureReleaseCheck(store, { now: () => new Date().toISOString(), newId: () => randomBytes(12).toString("base64url") });
const lines = result.lines.map((line) => `リリースの確かめ: ${line}`);
for (const line of lines) console.log(line);
if (process.env.GITHUB_STEP_SUMMARY && lines.length > 0) writeFileSync(process.env.GITHUB_STEP_SUMMARY, `${lines.join("\n")}\n`, { flag: "a" });
process.exit(result.ok ? 0 : 1);
