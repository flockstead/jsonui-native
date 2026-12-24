// Cloudflare に置く。ふだんは Cloudflare の Workers Builds（main への push）がデプロイのコマンドとして動かす。
// GitHub Actions の「Deploy hosting」（手動実行だけ）からも同じように動く。
//
// 1. D1 のデータベース jsonui-hosting を作る（あれば使う）し、表（migrations/）を当てる。
// 2. ログインの門（Access）のアプリを管理 API の Worker の住所に作る（あれば許可するメールを合わせる）。
// 3. Worker を 2 つ置く。
//    - jsonui-editor: 管理 API（Access の内側。エディタを build してあればそれも）。配信 API も返す。
//    - jsonui-cdn: 配信 API だけ（ROLE=public。アプリはこちらを読む）。
// 4. リポジトリの見本（tools/editor/samples と画面のテスト tools/editor/screen-tests）のうち、公開中から変わったものを公開する（scripts/publish-samples.ts）。
//
// 要る環境変数（Workers Builds の「ビルド変数とシークレット」、または GitHub の Environment「cloudflare」の Secrets）:
//   CLOUDFLARE_API_TOKEN・CLOUDFLARE_ACCOUNT_ID・ACCESS_ALLOWED_EMAILS（カンマ区切り）
// どれか無いとき、GitHub Actions では何もせずに終わる（準備の途中で main に入っても落とさない）。
// Workers Builds（WORKERS_CI がある）では、置かずに成功に見えると気づけないので失敗にする。
// トークン・アカウント ID・メールアドレスは出力に出さない（workers.dev の名前・Access のチーム名・AUD は
// 秘密ではないので、wrangler の出力や最後のまとめに出る）。

import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { publicWorkerConfig } from "./public-config.mjs";
import { deploySettings } from "./settings.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const DATABASE = "jsonui-hosting";
// 名前と、D1 の書き出しを読んでよいリポジトリは、置く人ごとの設定から読む（無ければ既定の名前で、書き出しは閉じたまま）。
const settingsPath = join(root, "deploy.settings.json");
const settings = deploySettings(existsSync(settingsPath) ? readFileSync(settingsPath, "utf8") : null);
const EDITOR_WORKER = settings.adminWorker;
const PUBLIC_WORKER = settings.publicWorker;
const ACCESS_APP = "JsonUI editor";

const token = process.env.CLOUDFLARE_API_TOKEN ?? "";
const account = process.env.CLOUDFLARE_ACCOUNT_ID ?? "";
const emails = (process.env.ACCESS_ALLOWED_EMAILS ?? "")
  .split(",")
  .map((email) => email.trim())
  .filter((email) => email !== "");
const summaryPath = process.env.GITHUB_STEP_SUMMARY;

function summary(line) {
  console.log(line);
  if (summaryPath) writeFileSync(summaryPath, `${line}\n`, { flag: "a" });
}

if (token === "" || account === "" || emails.length === 0) {
  const missing = [
    ["CLOUDFLARE_API_TOKEN", token === ""],
    ["CLOUDFLARE_ACCOUNT_ID", account === ""],
    ["ACCESS_ALLOWED_EMAILS", emails.length === 0],
  ]
    .filter(([, absent]) => absent)
    .map(([name]) => name)
    .join("・");
  if ((process.env.WORKERS_CI ?? "") !== "") {
    console.error(`ビルド変数とシークレットに ${missing} が無いので、置けない。`);
    process.exit(1);
  }
  summary(`Cloudflare の準備がまだ（${missing} が無い）ので、デプロイを飛ばした。`);
  process.exit(0);
}

// 途中で止まって、データベースや Access のアプリだけができた状態を残さない。
if (!existsSync(join(root, "src", "generated", "document-validator.js"))) {
  console.error("検査関数が無い。先に tools/hosting で pnpm run generate を回す。");
  process.exit(1);
}

async function api(method, path, body) {
  const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const value = await response.json().catch(() => ({}));
  if (!response.ok || value.success === false) {
    let errors = JSON.stringify(value.errors ?? value).replaceAll(account, "<account>");
    for (const email of emails) errors = errors.replaceAll(email, "<email>");
    throw new Error(`${method} ${path.replaceAll(account, "<account>")} → HTTP ${response.status} ${errors}`);
  }
  return value.result;
}

// Workers Builds は、つないだ Worker（jsonui-editor）以外へ置かないよう、wrangler に名前の上書き
// （WRANGLER_CI_OVERRIDE_NAME）と照合（WRANGLER_CI_MATCH_TAG）を渡す。そのままだと配信用の設定を置いても
// jsonui-editor が上書きされる（静的ファイルの無い ROLE=public になる）ので、配信用を置くときだけ外す。
function wrangler(args, { otherWorker = false } = {}) {
  const env = { ...process.env, WRANGLER_SEND_METRICS: "false", CI: "true" };
  if (otherWorker) {
    delete env.WRANGLER_CI_OVERRIDE_NAME;
    delete env.WRANGLER_CI_MATCH_TAG;
  }
  const result = spawnSync("npx", ["wrangler", ...args], { cwd: root, stdio: "inherit", env });
  if (result.status !== 0) throw new Error(`wrangler ${args[0]} が失敗した（${result.status}）`);
}

/** wrangler.jsonc を読む。コメントは行頭の // だけに対応する（行の途中にコメントを書かない）。 */
function readBaseConfig() {
  const text = readFileSync(join(root, "wrangler.jsonc"), "utf8")
    .split("\n")
    .filter((line) => !line.trim().startsWith("//"))
    .join("\n");
  return JSON.parse(text);
}

function writeConfig(file, config) {
  writeFileSync(join(root, file), `${JSON.stringify(config, null, 2)}\n`);
  return file;
}

// 1. データベース
const databases = await api("GET", `/d1/database?name=${DATABASE}`);
let database = databases.find((db) => db.name === DATABASE);
if (database === undefined) {
  database = await api("POST", "/d1/database", { name: DATABASE });
  summary(`D1 のデータベース ${DATABASE} を作った。`);
}
const base = readBaseConfig();
base.d1_databases = base.d1_databases.map((db) => ({ ...db, database_id: database.uuid }));

const editorConfig = writeConfig("wrangler.editor.generated.json", { ...base, name: EDITOR_WORKER, workers_dev: true, preview_urls: false });
const publicConfig = writeConfig("wrangler.public.generated.json", publicWorkerConfig(base, { name: PUBLIC_WORKER, vars: settings.exportVars }));
wrangler(["d1", "migrations", "apply", DATABASE, "--remote", "-c", editorConfig]);

// 2. ログインの門
let subdomain;
try {
  ({ subdomain } = await api("GET", "/workers/subdomain"));
} catch (error) {
  throw new Error(`workers.dev のサブドメインが無い。ダッシュボードの Workers & Pages を一度開いて決める（${error.message}）`, { cause: error });
}
const editorHost = `${EDITOR_WORKER}.${subdomain}.workers.dev`;
const publicHost = `${PUBLIC_WORKER}.${subdomain}.workers.dev`;
// チームの住所（<チーム名>.cloudflareaccess.com）。まず API で実際の値を調べる（ダッシュボードでチーム名を
// 変えても、変数が古いままだとログインの証明を確かめられなくなるため）。トークンに Access の組織を読む権限が無くて
// 調べられないときだけ、変数 ACCESS_TEAM_DOMAIN を使う。
const teamDomainVariable = process.env.ACCESS_TEAM_DOMAIN ?? "";
let teamDomain = "";
try {
  teamDomain = (await api("GET", "/access/organizations"))?.auth_domain ?? "";
} catch (error) {
  console.log(`Access の組織を読めない（変数 ACCESS_TEAM_DOMAIN を使う）: ${error.message}`);
}
if (teamDomain === "") {
  teamDomain = teamDomainVariable;
} else if (teamDomainVariable !== "" && teamDomainVariable !== teamDomain) {
  summary(`変数 ACCESS_TEAM_DOMAIN（${teamDomainVariable}）は実際のチームの住所（${teamDomain}）と違うので、実際の方を使った。変数は直すか消す。`);
}
if (!/^[a-z0-9-]+\.cloudflareaccess\.com$/.test(teamDomain)) {
  throw new Error("Access のチームの住所が分からない。ビルドの変数 ACCESS_TEAM_DOMAIN に <チーム名>.cloudflareaccess.com を入れる");
}

// メールのコード（One-time PIN）でログインできるか。足すには組織の設定を変える権限が要るので、ここでは足さずに知らせる。
try {
  const providers = (await api("GET", "/access/identity_providers")) ?? [];
  if (!providers.some((provider) => provider.type === "onetimepin")) {
    summary("Access のログイン方法に One-time PIN が無い。Zero Trust の Settings → Authentication → Login methods で足す（無いとメールのコードでログインできない）。");
  }
} catch (error) {
  console.log(`Access のログイン方法を読めない: ${error.message}`);
}

const include = emails.map((email) => ({ email: { email } }));
const apps = await api("GET", "/access/apps");
let app = apps.find((candidate) => candidate.name === ACCESS_APP);
const appBody = {
  name: ACCESS_APP,
  domain: editorHost,
  type: "self_hosted",
  session_duration: "24h",
  app_launcher_visible: false,
};
if (app === undefined) {
  app = await api("POST", "/access/apps", appBody);
  summary(`Access のアプリを ${editorHost} に作った。`);
} else if (app.domain !== editorHost) {
  app = await api("PUT", `/access/apps/${app.id}`, appBody);
}
// アプリごとの許可の決まり（古い形の API だが今も使える。使い回せる決まり /access/policies への移行は後で）。
const policies = await api("GET", `/access/apps/${app.id}/policies`);
const policyBody = { name: "allowed emails", decision: "allow", include, precedence: 1 };
const policy = policies.find((candidate) => candidate.name === policyBody.name);
if (policy === undefined) await api("POST", `/access/apps/${app.id}/policies`, policyBody);
else await api("PUT", `/access/apps/${app.id}/policies/${policy.id}`, policyBody);

// 3. Worker（静的ファイル（エディタ）を返すときは、よそのサイトの iframe に入れさせないヘッダーを付ける）
if (base.assets) copyFileSync(join(root, "assets", "_headers"), join(root, base.assets.directory, "_headers"));
wrangler(["deploy", "-c", editorConfig, "--var", `ACCESS_TEAM_DOMAIN:${teamDomain}`, "--var", `ACCESS_AUD:${app.aud}`]);
wrangler(["deploy", "-c", publicConfig], { otherWorker: true });

summary(`管理: https://${editorHost}/ （Access でログイン）`);
summary(`配信: https://${publicHost}/v1/manifest`);

// 4. 見本の公開。Worker を置いた後に行う（新しい部品を使う見本を、それを知らない Worker より先に配らない）。
// 渡す環境変数は要るものだけにする。失敗した見本があればデプロイを失敗にする（Worker はもう置いてある）。
// main 以外のビルドだと分かるとき（Workers Builds の WORKERS_CI_BRANCH・Actions の GITHUB_REF）は公開しない
// （Workers Builds はダッシュボードで main だけに絞ってあるが、設定が変わっても配信に出さないための二重の守り）。
const branch = process.env.WORKERS_CI_BRANCH || (process.env.GITHUB_REF ?? "").replace(/^refs\/heads\//, "");
if (branch !== "" && branch !== "main") {
  summary(`main 以外のビルド（${branch}）なので、見本の公開を飛ばした。`);
  process.exit(0);
}
const published = spawnSync(process.execPath, ["--experimental-strip-types", "--no-warnings", "scripts/publish-samples.ts"], {
  cwd: root,
  stdio: "inherit",
  env: {
    PATH: process.env.PATH ?? "",
    CLOUDFLARE_API_TOKEN: token,
    CLOUDFLARE_ACCOUNT_ID: account,
    SDUI_D1_DATABASE_ID: database.uuid,
    WORKERS_CI_COMMIT_SHA: process.env.WORKERS_CI_COMMIT_SHA ?? "",
    GITHUB_SHA: process.env.GITHUB_SHA ?? "",
    ...(summaryPath ? { GITHUB_STEP_SUMMARY: summaryPath } : {}),
  },
});
if (published.status !== 0) {
  console.error(`見本の公開が失敗した（${published.status}）。上の一覧を見る。`);
  process.exit(1);
}

// 使い終わった Worker（住所を移した後の古い方）を消す。新しい住所が画面の一覧を返さないうちは消さない。D1 には触らない。
if (settings.retiredWorkers.length > 0) {
  const answered = await fetch(`https://${publicHost}/v1/manifest`, { signal: AbortSignal.timeout(30_000) }).then(
    async (response) => response.ok && Object.keys((await response.json())?.screens ?? {}).length > 0,
    () => false,
  );
  if (!answered) throw new Error("新しい配信の住所が画面の一覧を返さないので、使い終わった Worker を消さずに止めた");
  const existing = new Set((await api("GET", "/workers/scripts")).map((script) => script.id));
  for (const name of settings.retiredWorkers.filter((name) => existing.has(name))) {
    await api("DELETE", `/workers/scripts/${name}`);
    summary(`使い終わった Worker ${name} を消した。`);
  }
}
