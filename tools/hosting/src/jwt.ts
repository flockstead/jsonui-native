// RS256 の JWT を Worker 自身で検証する（公開鍵の一覧は JWK で取る）。Cloudflare Access の署名（access.ts）と、
// GitHub Actions の OIDC トークン（github-oidc.ts）が使う。発行元・宛先・期限までをここで見て、残りの中身は呼ぶ側が見る。

/** 公開鍵の一覧（JWK）を取る。Worker では fetch、テストでは手で作った鍵を返す。 */
export type FetchKeys = () => Promise<JsonWebKey[]>;

export type JwtResult = { ok: true; payload: Record<string, unknown> } | { ok: false; reason: string };

export interface JwtConfig {
  /** `iss` に要る値。 */
  issuer: string;
  /** `aud`（文字列か配列）に含まれているべき値。 */
  audience: string;
  /** 断った理由に付ける名前（「Access の公開鍵を取れない」など）。 */
  label: string;
}

/** 時計のずれを見込む幅（秒）。 */
const LEEWAY_SECONDS = 60;
/** 公開鍵を取り直す間隔の下限（ミリ秒）。知らない kid が来るたびに取りに行かない。 */
const KEY_REFRESH_INTERVAL_MS = 60_000;
/** 知っている kid でも、この時間が経ったら鍵を取り直す（Cloudflare が外した鍵を使い続けない）。 */
export const KEY_MAX_AGE_MS = 60 * 60 * 1000;

function decodeBase64Url(text: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) return null;
  const base64 = text.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (text.length % 4)) % 4);
  try {
    return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
  } catch {
    return null;
  }
}

function decodeJsonPart(text: string): Record<string, unknown> | null {
  const bytes = decodeBase64Url(text);
  if (bytes === null) return null;
  try {
    const value: unknown = JSON.parse(new TextDecoder().decode(bytes));
    return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/**
 * JWT を検証する関数を作る。公開鍵は作った関数の中に覚え、知らない kid が来たら取り直す。
 * `now` は秒ではなくミリ秒（Date.now と同じ）。
 */
export function createJwtVerifier(config: JwtConfig, fetchKeys: FetchKeys, now: () => number = Date.now) {
  let keys = new Map<string, CryptoKey>();
  /** 最後に取りに行った時刻（取りに行く間隔の下限に使う。取れなくても進める）。 */
  let attemptedAt = Number.NEGATIVE_INFINITY;
  /** 最後に鍵が取れた時刻（鍵の古さに使う。取れたときだけ進める。#517）。 */
  let loadedAt = Number.NEGATIVE_INFINITY;
  /** 取っている最中の取得。その間に来た要求は同じ取得を待つ（取得は 1 回のまま。#516）。 */
  let inflight: Promise<void> | null = null;

  async function load(): Promise<void> {
    const next = new Map<string, CryptoKey>();
    for (const jwk of await fetchKeys()) {
      const kid = (jwk as { kid?: unknown }).kid;
      if (typeof kid !== "string" || jwk.kty !== "RSA") continue;
      try {
        next.set(kid, await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]));
      } catch {
        // 読めない鍵は使わない（他の鍵での検証は続ける）。
      }
    }
    // 鍵が 1 つも取れない応答で、今の鍵を捨てない（全員が締め出されるのを避ける）。取れたとは数えない。
    if (next.size > 0) {
      keys = next;
      loadedAt = now();
    }
  }

  function refresh(): Promise<void> {
    if (inflight !== null) return inflight;
    if (now() - attemptedAt < KEY_REFRESH_INTERVAL_MS) return Promise.resolve();
    attemptedAt = now();
    inflight = load().finally(() => {
      inflight = null;
    });
    return inflight;
  }

  return async function verify(token: string | null): Promise<JwtResult> {
    if (token === null || token === "") return { ok: false, reason: `${config.label}の署名が無い` };
    const parts = token.split(".");
    if (parts.length !== 3) return { ok: false, reason: "JWT の形でない" };
    const [headerPart, payloadPart, signaturePart] = parts as [string, string, string];
    const header = decodeJsonPart(headerPart);
    const payload = decodeJsonPart(payloadPart);
    const signature = decodeBase64Url(signaturePart);
    if (header === null || payload === null || signature === null) return { ok: false, reason: "JWT を読めない" };
    // 署名の方式は RS256 だけを受ける（none や HS256 にすり替えた JWT を通さない）。
    if (header.alg !== "RS256" || typeof header.kid !== "string") return { ok: false, reason: "署名の方式が RS256 でない" };

    if (now() - loadedAt >= KEY_MAX_AGE_MS) {
      try {
        await refresh();
      } catch {
        // 取り直せなくても、手元の鍵での検証は続ける（取りに行く間隔が過ぎた次の要求でまた取りに行く）。
      }
    }
    let key = keys.get(header.kid);
    if (key === undefined) {
      try {
        await refresh();
      } catch (error) {
        return { ok: false, reason: `${config.label}の公開鍵を取れない: ${String(error)}` };
      }
      key = keys.get(header.kid);
    }
    if (key === undefined) return { ok: false, reason: "知らない鍵で署名されている" };

    const signed = new TextEncoder().encode(`${headerPart}.${payloadPart}`);
    const valid = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, signature, signed);
    if (!valid) return { ok: false, reason: "署名が合わない" };

    const seconds = now() / 1000;
    if (payload.iss !== config.issuer) return { ok: false, reason: "発行元が違う" };
    const audiences = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
    if (!audiences.includes(config.audience)) return { ok: false, reason: "別のアプリ宛ての署名" };
    if (typeof payload.exp !== "number" || payload.exp + LEEWAY_SECONDS <= seconds) return { ok: false, reason: "期限切れ" };
    if (typeof payload.nbf === "number" && payload.nbf - LEEWAY_SECONDS > seconds) return { ok: false, reason: "まだ有効でない" };
    return { ok: true, payload };
  };
}
