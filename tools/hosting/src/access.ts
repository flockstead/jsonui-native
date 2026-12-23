// Cloudflare Access が付ける署名（Cf-Access-Jwt-Assertion の JWT）を Worker 自身で検証する。
// 門（Access）の設定が漏れても、署名が無い・偽物・期限切れ・別のアプリ宛てなら書き込みを断る。

import { createJwtVerifier, type FetchKeys } from "./jwt.ts";

export { KEY_MAX_AGE_MS, type FetchKeys } from "./jwt.ts";

/** 検証に要る設定。どちらも Access のアプリの画面に出る値で、秘密ではない。 */
export interface AccessConfig {
  /** `<チーム名>.cloudflareaccess.com` */
  teamDomain: string;
  /** Access のアプリの Application Audience (AUD) Tag。 */
  audience: string;
}

export type AuthResult = { ok: true; email: string } | { ok: false; reason: string };

export function accessKeysUrl(config: AccessConfig): string {
  return `https://${config.teamDomain}/cdn-cgi/access/certs`;
}

/**
 * Access の JWT を検証する関数を作る。署名・発行元・宛先・期限は jwt.ts、ここではメールアドレスを取り出す。
 * `now` は秒ではなくミリ秒（Date.now と同じ）。
 */
export function createAccessVerifier(config: AccessConfig, fetchKeys: FetchKeys, now: () => number = Date.now): (token: string | null) => Promise<AuthResult> {
  const verify = createJwtVerifier({ issuer: `https://${config.teamDomain}`, audience: config.audience, label: "Access " }, fetchKeys, now);
  return async (token) => {
    const result = await verify(token);
    if (!result.ok) return result;
    const email = result.payload.email;
    if (typeof email !== "string" || email === "") return { ok: false, reason: "メールアドレスが無い" };
    return { ok: true, email };
  };
}
