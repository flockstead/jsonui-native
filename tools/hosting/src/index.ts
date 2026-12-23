// Worker の入口。/v1/ は API（src/api.ts）、それ以外は静的ファイル（設定に assets があるときだけ。無ければ 404）を返す。
// アカウント ID・ドメイン・Access の値はコードに書かない（scripts/deploy.mjs が置くときに Worker の設定として渡す）。

import { accessKeysUrl, createAccessVerifier, type AccessConfig, type AuthResult } from "./access.ts";
import { createApi } from "./api.ts";
import { EXPORT_AUDIENCE, EXPORT_WORKFLOW, exportRoute } from "./export-api.ts";
import { createGithubOidcVerifier, GITHUB_OIDC_KEYS_URL, type GithubOidcResult } from "./github-oidc.ts";
import { cacheable, limited, unknownQuery, type RateLimiter } from "./public-guard.ts";
import type { SqlDatabase } from "./sql.ts";
import { Store } from "./store.ts";

export interface Env {
  DB: SqlDatabase;
  ASSETS?: { fetch(request: Request): Promise<Response> };
  /** `<チーム名>.cloudflareaccess.com`。無ければ管理 API は全部断る。 */
  ACCESS_TEAM_DOMAIN?: string;
  /** Access のアプリの AUD タグ。 */
  ACCESS_AUD?: string;
  /**
   * `public` にすると配信 API（GET だけ）しか返さない Worker になる（管理 API は 404）。
   * アプリが読む配信用と、ログインの門の内側に置く管理用を、同じコードの 2 つの Worker に分けるため。
   */
  ROLE?: string;
  /**
   * `持ち主/名前`。あると GET /v1/export（D1 の書き出し）を、そのリポジトリの main の GitHub Actions の OIDC トークンにだけ返す。
   * 無ければ 404（scripts/deploy.mjs が配信用の Worker にだけ入れる）。
   */
  EXPORT_REPOSITORY?: string;
  /** EXPORT_REPOSITORY の数字の ID。両方が無ければ書き出しは 404。 */
  EXPORT_REPOSITORY_ID?: string;
  /** 配信用の Worker で、同じ相手からの連打を数える束縛（src/public-guard.ts。scripts/public-config.mjs が付ける）。無ければ数えない。 */
  PUBLIC_LIMITER?: RateLimiter;
  /** `insecure-local` にすると、localhost からの要求だけ認証を飛ばす（wrangler dev 用。.dev.vars に書く）。 */
  AUTH_MODE?: string;
  /** 元の版（言語を付けずに作った画面）の言語（`ja` など。#1626）。言語の版を選ぶときに元の版もこの言語の候補にする。 */
  BASE_LOCALE?: string;
}

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

// 公開鍵の覚えを要求をまたいで使い回すため、設定ごとに 1 つだけ作る。
let verifier: { key: string; verify: (token: string | null) => Promise<AuthResult> } | null = null;

/** 管理 API の送り主を確かめる関数を作る。`fetchKeys` はテストで Access の公開鍵を差し替えるため。 */
export function authenticator(env: Env, fetchKeysOverride?: () => Promise<JsonWebKey[]>): (request: Request) => Promise<AuthResult> {
  return async (request) => {
    if (env.AUTH_MODE === "insecure-local" && LOCAL_HOSTS.has(new URL(request.url).hostname)) {
      return { ok: true, email: "local@localhost" };
    }
    if (!env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD) return { ok: false, reason: "Access が未設定" };
    const config: AccessConfig = { teamDomain: env.ACCESS_TEAM_DOMAIN, audience: env.ACCESS_AUD };
    const key = `${config.teamDomain} ${config.audience}`;
    if (fetchKeysOverride !== undefined) {
      return createAccessVerifier(config, fetchKeysOverride)(request.headers.get("Cf-Access-Jwt-Assertion"));
    }
    if (verifier === null || verifier.key !== key) {
      const fetchKeys = async () => {
        const response = await fetch(accessKeysUrl(config));
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const value = (await response.json()) as { keys?: JsonWebKey[] };
        return Array.isArray(value.keys) ? value.keys : [];
      };
      verifier = { key, verify: createAccessVerifier(config, fetchKeys) };
    }
    return verifier.verify(request.headers.get("Cf-Access-Jwt-Assertion"));
  };
}

let oidcVerifier: { key: string; verify: (token: string | null) => Promise<GithubOidcResult> } | null = null;

/** 書き出しの送り主を確かめる関数（GitHub の公開鍵の覚えは要求をまたいで使い回す）。 */
function exportVerifier(repository: string, repositoryId: string): (token: string | null) => Promise<GithubOidcResult> {
  const key = `${repository} ${repositoryId}`;
  if (oidcVerifier === null || oidcVerifier.key !== key) {
    const fetchKeys = async () => {
      const response = await fetch(GITHUB_OIDC_KEYS_URL);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const value = (await response.json()) as { keys?: JsonWebKey[] };
      return Array.isArray(value.keys) ? value.keys : [];
    };
    oidcVerifier = { key, verify: createGithubOidcVerifier({ audience: EXPORT_AUDIENCE, repository, repositoryId, workflow: EXPORT_WORKFLOW }, fetchKeys) };
  }
  return oidcVerifier.verify;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const publicOnly = env.ROLE === "public";
    if (publicOnly) {
      const refused = unknownQuery(url) ?? (await limited(request, env.PUBLIC_LIMITER));
      if (refused !== null) return refused;
    }
    if (url.pathname === "/v1/export" && env.EXPORT_REPOSITORY && env.EXPORT_REPOSITORY_ID) {
      return exportRoute(request, new Store(env.DB), exportVerifier(env.EXPORT_REPOSITORY, env.EXPORT_REPOSITORY_ID));
    }
    // 配信の道（既定のテーマは /v1/theme、名前付きのテーマは /v1/themes/<名前>。?channel=draft はプレビュー用トークンで api.ts が確かめる）。
    if (publicOnly && !/^\/v1\/(manifest|screens|apps|components|themes|blobs|demo)(\/|$)/.test(url.pathname) && url.pathname !== "/v1/theme") {
      return new Response(JSON.stringify({ error: "notFound", message: "その API は無い" }), {
        status: 404,
        headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
      });
    }
    if (url.pathname === "/v1" || url.pathname.startsWith("/v1/")) {
      const api = createApi({
        store: new Store(env.DB),
        authenticate: authenticator(env),
        now: Date.now,
        randomBytes: (length) => crypto.getRandomValues(new Uint8Array(length)),
        baseLocale: env.BASE_LOCALE ?? null,
      });
      try {
        const response = await api(request);
        return publicOnly ? cacheable(response) : response;
      } catch (error) {
        console.error("API で想定しない失敗", error);
        return new Response(JSON.stringify({ error: "internal", message: "サーバの中で失敗した" }), {
          status: 500,
          headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
        });
      }
    }
    if (env.ASSETS) return env.ASSETS.fetch(request);
    return new Response("Not Found", { status: 404 });
  },
};
