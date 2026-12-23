// リポジトリの見本（tools/editor/samples の画面・テーマ・アプリの骨格と、tools/editor/screen-tests の画面のテスト、tools/editor/screen-locales の画面の言語の版）を配信に公開する。
// main に入ったときに scripts/deploy.mjs が、Worker を置いた後に動かす（Workers Builds。PR では動かない）。
// 公開中と中身が同じものは何もしない。どう決めるかは src/publish.ts の planEntry。
//
//   node --experimental-strip-types scripts/publish-samples.ts           公開する（下の環境変数が要る）
//   node --experimental-strip-types scripts/publish-samples.ts --check   検査だけ（D1 に触らない。鍵は要らない）
//
// 要る環境変数: CLOUDFLARE_API_TOKEN・CLOUDFLARE_ACCOUNT_ID・JSONUI_D1_DATABASE_ID（deploy.mjs が渡す）。
// トークン・アカウント ID は出力に出さない。

import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { D1HttpDatabase } from "../src/d1-http.ts";
import { checkSample, collectSamples, formatReports, isFailure, publishSamples } from "../src/publish.ts";
import { Store } from "../src/store.ts";

const samplesDir = join(dirname(fileURLToPath(import.meta.url)), "../../editor/samples");
const testsDir = join(dirname(fileURLToPath(import.meta.url)), "../../editor/screen-tests");
const localesDir = join(dirname(fileURLToPath(import.meta.url)), "../../editor/screen-locales");
const checkOnly = process.argv.includes("--check");
const summaryPath = process.env.GITHUB_STEP_SUMMARY;

function print(lines: string[]): void {
  for (const line of lines) console.log(line);
  if (summaryPath) writeFileSync(summaryPath, `${lines.join("\n")}\n`, { flag: "a" });
}

/** 置き場の直下と 1 段下のファイルを読む（`<名前>` か `<フォルダ>/<名前>`）。 */
function readTwoLevels(dir: string): Array<{ path: string; text: string }> {
  const files: Array<{ path: string; text: string }> = [];
  for (const item of readdirSync(dir, { withFileTypes: true })) {
    if (item.isFile()) files.push({ path: item.name, text: readFileSync(join(dir, item.name), "utf8") });
    if (!item.isDirectory()) continue;
    for (const child of readdirSync(join(dir, item.name), { withFileTypes: true })) {
      if (child.isFile()) files.push({ path: `${item.name}/${child.name}`, text: readFileSync(join(dir, item.name, child.name), "utf8") });
    }
  }
  return files;
}

const { entries, problems } = collectSamples(readTwoLevels(samplesDir), readTwoLevels(testsDir), readTwoLevels(localesDir));
if (problems.length > 0) {
  print(["見本の置き方に問題がある:", ...problems.map((p) => `- ${p}`)]);
  process.exit(1);
}

if (checkOnly) {
  let failed = 0;
  for (const entry of entries) {
    const checked = await checkSample(entry);
    if (!checked.ok) {
      failed += 1;
      print([`- ${entry.source}: ${checked.message} ${JSON.stringify(checked.problems ?? [])}`]);
    }
  }
  print([`見本 ${entries.length} 件を検査した。断ったもの ${failed} 件。`]);
  process.exit(failed === 0 ? 0 : 1);
}

const token = process.env.CLOUDFLARE_API_TOKEN ?? "";
const accountId = process.env.CLOUDFLARE_ACCOUNT_ID ?? "";
const databaseId = process.env.JSONUI_D1_DATABASE_ID ?? "";
if (token === "" || accountId === "" || databaseId === "") {
  console.error("CLOUDFLARE_API_TOKEN・CLOUDFLARE_ACCOUNT_ID・JSONUI_D1_DATABASE_ID が要る");
  process.exit(1);
}

const commit = (process.env.WORKERS_CI_COMMIT_SHA || process.env.GITHUB_SHA || "").slice(0, 7);
const store = new Store(new D1HttpDatabase({ accountId, databaseId, token }));
const reports = await publishSamples(store, entries, {
  // 履歴の「誰が」。エディタで見ると、リポジトリから入れた版だと分かる。
  actor: commit === "" ? "repo (main)" : `repo (main ${commit})`,
  now: () => new Date().toISOString(),
});
print(["見本の公開（tools/editor/samples・screen-tests）:", ...formatReports(reports)]);
process.exit(reports.some(isFailure) ? 1 : 0);
