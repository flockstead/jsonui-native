// 配信（tools/hosting の管理 API）に下書きを置く（#1262）。公開はしない（エディタで人が中身を見てから押す）。
// 認証は既存の Cloudflare Access のまま：使う人の Access のトークン（`cloudflared access token -app=<住所>` で取れる、本人のログインの証明）を
// `cf-access-token` の見出しで送り、Access が本人のメールアドレスの署名を付けて Worker に渡す。鍵を新しく作らない。

import { execFile } from "node:child_process";
import type { Json } from "../../editor/src/json.ts";
import { fail, ok, type Result } from "../../editor/src/result.ts";

/** 置ける物の種類と、管理 API のパスの頭。 */
export const DRAFT_KINDS = { screen: "screens", app: "apps", components: "components", theme: "themes", tests: "tests" } as const;
export type DraftKind = keyof typeof DRAFT_KINDS;

/** 管理 API を呼ぶ時間の上限（ミリ秒）。 */
const REQUEST_TIMEOUT = 30000;
/** cloudflared を待つ上限（ミリ秒）。 */
const CLOUDFLARED_TIMEOUT = 15000;

export interface HostingConfig {
  /** エディタ（管理 API）の住所。https か、手元の開発の http://localhost。 */
  baseUrl: URL;
  /** Access のトークンを取る（無ければ手元の Worker で、トークン無しで呼ぶ）。 */
  token: (() => Promise<string>) | null;
  fetch: typeof fetch;
}

/** 置いた下書き。 */
export type Draft = { kind: DraftKind; name: string; draftHash: string; created: boolean; editorUrl: string };
export type DraftResult = Result<Draft>;

/** 環境変数から設定を作る。JSONUI_HOSTING_URL が無ければ null（道具を出さない）。読めなければ error。 */
export function hostingFromEnv(env: NodeJS.ProcessEnv): Result<HostingConfig> | null {
  const raw = env.JSONUI_HOSTING_URL?.trim();
  if (raw === undefined || raw === "") return null;
  let baseUrl: URL;
  try {
    baseUrl = new URL(raw);
  } catch {
    return fail(`JSONUI_HOSTING_URL を読めない（${raw}）`);
  }
  const local = baseUrl.hostname === "localhost" || baseUrl.hostname === "127.0.0.1";
  if (baseUrl.protocol !== "https:" && !(local && baseUrl.protocol === "http:")) return fail("JSONUI_HOSTING_URL は https（手元の開発だけ http://localhost）");
  if (baseUrl.username !== "" || baseUrl.password !== "") return fail("JSONUI_HOSTING_URL に利用者名・パスワードを書かない");
  const fixed = env.JSONUI_HOSTING_TOKEN?.trim();
  const token = fixed !== undefined && fixed !== "" ? async () => fixed : local ? null : () => cloudflaredToken(baseUrl);
  return ok({ baseUrl, token, fetch });
}

/** `cloudflared access token -app=<住所>` で、使う人の Access のトークンを取る（先に `cloudflared access login <住所>` でログインしておく）。 */
function cloudflaredToken(baseUrl: URL): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile("cloudflared", ["access", "token", `-app=${baseUrl.origin}`], { timeout: CLOUDFLARED_TIMEOUT }, (error, stdout) => {
      const token = stdout.trim();
      if (error !== null || token === "" || /\s/.test(token)) {
        reject(new Error(`Access のトークンが取れない。cloudflared を入れて \`cloudflared access login ${baseUrl.origin}\` でログインするか、JSONUI_HOSTING_TOKEN に渡す`));
        return;
      }
      resolve(token);
    });
  });
}

/** 名前の決まり（配信の SCREEN_NAME と同じ。管理 API も同じ所で断る）。 */
export const DRAFT_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

/**
 * 下書きを置く。replace が false なら、まだ無い名前にだけ置く（If-None-Match: *。あれば断る）。
 * true なら今の下書きを読み、そのハッシュを If-Match に付けて置き換える（読んでから置くまでに変わっていたら断る）。
 */
export async function saveDraft(config: HostingConfig, kind: DraftKind, name: string, document: Json, replace: boolean): Promise<DraftResult> {
  if (!DRAFT_NAME.test(name)) return fail("name は英数字で始まり、英数字・- ・_ の 64 文字まで");
  const path = new URL(`/v1/admin/${DRAFT_KINDS[kind]}/${encodeURIComponent(name)}`, config.baseUrl);
  const headers: Record<string, string> = {};
  if (config.token !== null) headers["cf-access-token"] = await config.token();
  const call = async (url: URL, init: RequestInit): Promise<Response> =>
    config.fetch(url, { ...init, headers: { ...headers, ...(init.headers as Record<string, string> | undefined) }, redirect: "manual", signal: AbortSignal.timeout(REQUEST_TIMEOUT) });
  const conditions: Record<string, string> = {};
  if (replace) {
    const current = await call(path, { method: "GET" });
    if (current.status === 404) return fail(`${name} はまだ無い（replace を外して新しく置く）`);
    const failed = await failure(current);
    if (failed !== null) return fail(failed);
    const body = (await current.json()) as { draftHash?: unknown };
    if (typeof body.draftHash !== "string") return fail(`${name} に下書きが無い（エディタで確かめる）`);
    conditions["If-Match"] = `"${body.draftHash}"`;
  } else {
    conditions["If-None-Match"] = "*";
  }
  const saved = await call(new URL(`${path.pathname}/draft`, config.baseUrl), { method: "PUT", headers: { "Content-Type": "application/json", ...conditions }, body: JSON.stringify(document) });
  if (saved.status === 412) return fail(replace ? `${name} の下書きが読んだ後に変わった（読み直してから置く）` : `${name} はもうある（置き換えるなら replace: true。人の下書きを消さないよう、先にエディタで確かめる）`);
  const failed = await failure(saved);
  if (failed !== null) return fail(failed);
  const result = (await saved.json()) as { draftHash?: unknown };
  if (typeof result.draftHash !== "string") return fail("配信の返事を読めない");
  return ok({ kind, name, draftHash: result.draftHash, created: !replace, editorUrl: config.baseUrl.origin + "/" });
}

/** 失敗の応答を、理由の文にする（成功なら null）。Access のログインの画面への転送は、ログインが要ると伝える。 */
async function failure(response: Response): Promise<string | null> {
  if (response.ok) return null;
  if (response.status >= 300 && response.status < 400) return "Access のログインが要る（トークンが無いか切れている）";
  if (response.status === 401 || response.status === 403) return "配信に断られた（Access のログインが要る、または書き込みの許しが無い）";
  let detail = "";
  try {
    const body = (await response.json()) as { message?: unknown; problems?: unknown };
    detail = typeof body.message === "string" ? `：${body.message}` : "";
    if (Array.isArray(body.problems)) detail += `（${JSON.stringify(body.problems.slice(0, 5))}）`;
  } catch {
    detail = "";
  }
  return `配信が HTTP ${response.status} を返した${detail}`;
}
