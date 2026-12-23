// GitHub Actions の OIDC トークン（ジョブが GitHub に頼んで作る、数分で切れる JWT）を Worker 自身で検証する。
// D1 の書き出し（#720）を、Cloudflare の鍵を GitHub に置かずに取りに来させるため。鍵の代わりに「どのリポジトリの
// どの workflow が、main で動いているか」を GitHub の署名で確かめる。

import { createJwtVerifier, type FetchKeys } from "./jwt.ts";

export const GITHUB_OIDC_ISSUER = "https://token.actions.githubusercontent.com";
export const GITHUB_OIDC_KEYS_URL = `${GITHUB_OIDC_ISSUER}/.well-known/jwks`;

export interface GithubOidcConfig {
  /** トークンの `aud` に要る値（ジョブがトークンを頼むときに渡す）。 */
  audience: string;
  /** `持ち主/名前`。GitHub は名前の大文字小文字を区別しないので、比べるときも区別しない。 */
  repository: string;
  /**
   * リポジトリの数字の ID（`repository_id`）。名前は改名・削除のあとに他人が取り直せるので、変わらない ID も合わせて見る。
   */
  repositoryId: string;
  /** リポジトリの中の workflow のパス（`.github/workflows/deploy-hosting.yml`）。 */
  workflow: string;
}

export type GithubOidcResult = { ok: true; actor: string } | { ok: false; reason: string };

/** 受けるきっかけ。PR（pull_request）は、ブランチの workflow を書き換えて動かせるので受けない。 */
const EVENTS = new Set(["workflow_dispatch", "schedule"]);
const MAIN = "refs/heads/main";

/**
 * GitHub Actions の OIDC トークンを検証する関数を作る。署名・発行元・宛先・期限は jwt.ts、ここではリポジトリ・
 * ブランチ・workflow・きっかけを見る。`now` はミリ秒。
 */
export function createGithubOidcVerifier(config: GithubOidcConfig, fetchKeys: FetchKeys, now: () => number = Date.now): (token: string | null) => Promise<GithubOidcResult> {
  const verify = createJwtVerifier({ issuer: GITHUB_OIDC_ISSUER, audience: config.audience, label: "GitHub の OIDC トークン" }, fetchKeys, now);
  const repository = config.repository.toLowerCase();
  const workflowRef = `${repository}/${config.workflow}@${MAIN}`;
  return async (token) => {
    const result = await verify(token);
    if (!result.ok) return result;
    const claims = result.payload;
    const text = (name: string) => (typeof claims[name] === "string" ? (claims[name] as string) : "");
    if (text("repository").toLowerCase() !== repository || text("repository_id") !== config.repositoryId) return { ok: false, reason: "別のリポジトリのトークン" };
    if (text("ref") !== MAIN) return { ok: false, reason: "main でないトークン" };
    // workflow_ref は呼び出し元の workflow、job_workflow_ref はジョブを書いた workflow（再利用の workflow なら別のもの）。両方を見る。
    for (const name of ["workflow_ref", "job_workflow_ref"]) {
      const value = text(name);
      const at = value.lastIndexOf("@");
      if (at < 0 || `${value.slice(0, at).toLowerCase()}${value.slice(at)}` !== workflowRef) return { ok: false, reason: "別の workflow のトークン" };
    }
    if (!EVENTS.has(text("event_name"))) return { ok: false, reason: "受けないきっかけのトークン" };
    return { ok: true, actor: text("actor") === "" ? "github-actions" : text("actor") };
  };
}
