// 版の正本（D1）を、ディレクトリにファイルとして書き出す（#720）。「Deploy hosting」の export のジョブ（6 時間ごと・手動実行）が、
// 書き出した先を hosting-export のブランチに commit する。何を書くかは src/export.ts。
//
//   node --experimental-strip-types scripts/export-snapshot.ts <書き出す先>
//
// D1 は配信用の Worker の GET /v1/export で読む（Cloudflare の鍵は使わない）。送るのは GitHub Actions の OIDC トークンで、
// ジョブに `permissions: id-token: write` が要る（環境変数 ACTIONS_ID_TOKEN_REQUEST_URL・ACTIONS_ID_TOKEN_REQUEST_TOKEN を GitHub が入れる）。
// 環境変数 JSONUI_EXPORT_URL に、Worker の `https://…/v1/export` を入れる。トークンは出力に出さない。
// 書き出す先の、書き出しが持つファイル（screens/・apps/ の下、theme.*.json・index.json・board.json）のうち、今の D1 に無いものは消す
// （消した画面がブランチに残らないように）。それ以外のファイル（README など）には触らない。

import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { EXPORT_AUDIENCE } from "../src/export-api.ts";
import { EXPORT_BODIES_PER_REQUEST, exportFiles, isExportDump, referencedHashes, type ExportDump } from "../src/export.ts";

const out = process.argv[2];
const exportUrl = process.env.JSONUI_EXPORT_URL ?? "";
const requestUrl = process.env.ACTIONS_ID_TOKEN_REQUEST_URL ?? "";
const requestToken = process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN ?? "";
if (out === undefined || out === "") {
  console.error("書き出す先のディレクトリを渡す");
  process.exit(1);
}
if (!exportUrl.startsWith("https://") || requestUrl === "" || requestToken === "") {
  console.error("JSONUI_EXPORT_URL（https）と、GitHub Actions の OIDC（ジョブに permissions: id-token: write）が要る");
  process.exit(1);
}

async function oidcToken(): Promise<string> {
  const url = new URL(requestUrl);
  url.searchParams.set("audience", EXPORT_AUDIENCE);
  const response = await fetch(url, { headers: { Authorization: `Bearer ${requestToken}` }, signal: AbortSignal.timeout(30_000) });
  const body = (await response.json().catch(() => null)) as { value?: unknown } | null;
  if (!response.ok || typeof body?.value !== "string") throw new Error(`GitHub の OIDC トークンを取れない（HTTP ${response.status}）`);
  return body.value;
}

const token = await oidcToken();

async function get(url: string): Promise<unknown> {
  const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(120_000) });
  if (!response.ok) throw new Error(`書き出しを取れない（HTTP ${response.status}: ${(await response.text()).slice(0, 200)}）`);
  return response.json();
}

// 札・リリースなどを先に取り、本文は数個ずつ取る（1 回の応答を小さく保つ。src/export.ts）。
const dump = (await get(exportUrl)) as ExportDump;
if (!isExportDump(dump)) throw new Error("書き出しの形が違う");
const hashes = referencedHashes(dump);
for (let i = 0; i < hashes.length; i += EXPORT_BODIES_PER_REQUEST) {
  const page = (await get(`${exportUrl}?bodies=${hashes.slice(i, i + EXPORT_BODIES_PER_REQUEST).join(",")}`)) as { bodies?: unknown };
  if (typeof page !== "object" || page === null || typeof page.bodies !== "object" || page.bodies === null) throw new Error("本文の形が違う");
  Object.assign(dump.bodies, page.bodies);
}
if (!isExportDump(dump)) throw new Error("本文の形が違う");
// 取っている間に札が別の版を指すと、前の本文は返らない。欠けたまま書くとブランチのファイルを消してしまうので、書かずに次の回に回す。
const missing = hashes.filter((hash) => !Object.hasOwn(dump.bodies, hash));
if (missing.length > 0) throw new Error(`本文が ${missing.length} 個取れない（取っている間に変わった）。次の回でやり直す`);
const files = exportFiles(dump);
const keep = new Set(files.map((file) => file.path));

/** 書き出しが持つファイルか（`path` は `/` 区切りの相対パス）。 */
const owned = (path: string) => path.startsWith("screens/") || path.startsWith("apps/") || /^theme\.(draft|published)\.json$/.test(path) || path === "index.json" || path === "board.json";

function walk(dir: string, prefix: string): string[] {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries.flatMap((entry) => {
    if (entry.name === ".git") return [];
    const path = `${prefix}${entry.name}`;
    return entry.isDirectory() ? walk(join(dir, entry.name), `${path}/`) : [path];
  });
}

let removed = 0;
for (const path of walk(out, "")) {
  if (owned(path) && !keep.has(path)) {
    rmSync(join(out, path));
    removed += 1;
  }
}
for (const file of files) {
  const target = join(out, file.path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, file.text);
}
console.log(`書き出した: ${files.length} ファイル（消したもの ${removed}）`);
