// 段階的な公開（#223）の判定。公開中の版とは別の「試す版」を 1 つ、条件に合う端末にだけ返す。
// 判定は純粋な関数に置き、D1 と HTTP の配管（store.ts・api.ts）から剥がす。
//
// 条件は端末が送る見出しで決める（どれも任意。送らなければ、その条件の付いた試す版は返さない）:
//   X-JsonUI-Bucket       割り振りの ID。アプリが入れたときに作る乱数（個人を特定できる値を送らない）。画面名と合わせてハッシュし、0〜99 の組に割る
//   X-JsonUI-App-Version  アプリの版（`1.2.3` の数字の区切り）。古いアプリの版には試す版を返さない（知らない部品を含みうるため）
//   X-JsonUI-Platform     `ios`・`android`・`web`
// 割合が 100 のときは、割り振りの ID が無くても（版と OS の条件に合えば）返す。

import { isObject, sha256Hex } from "./document.ts";

/** 試す版を返してよい OS。 */
export const ROLLOUT_PLATFORMS = ["ios", "android", "web"] as const;
export type RolloutPlatform = (typeof ROLLOUT_PLATFORMS)[number];

/** 割り振りの ID の形（URL に入れても安全な文字の 8〜128 文字。UUID も入る）。 */
const BUCKET_ID = /^[A-Za-z0-9_-]{8,128}$/;
/** アプリの版の形（数字を `.` で 1〜4 つ並べたもの。各区切りは 9 桁まで）。 */
const APP_VERSION = /^\d{1,9}(\.\d{1,9}){0,3}$/;

/** 試す版の条件。 */
export interface RolloutRule {
  /** 試す版を返す組の割合（0〜100 の整数）。 */
  percent: number;
  /** この版以上のアプリにだけ返す（無ければ版を見ない）。 */
  minAppVersion: string | null;
  /** この OS にだけ返す（無ければ OS を見ない）。 */
  platforms: RolloutPlatform[] | null;
}

/** 端末が送った見出しから読んだもの（形が違う値は無いものとして扱う）。 */
export interface RolloutClient {
  bucketId: string | null;
  appVersion: string | null;
  platform: string | null;
}

/** リクエストの見出しから端末の情報を読む。 */
export function rolloutClient(headers: Headers): RolloutClient {
  const bucketId = headers.get("X-JsonUI-Bucket")?.trim() ?? "";
  const appVersion = headers.get("X-JsonUI-App-Version")?.trim() ?? "";
  const platform = headers.get("X-JsonUI-Platform")?.trim().toLowerCase() ?? "";
  return {
    bucketId: BUCKET_ID.test(bucketId) ? bucketId : null,
    appVersion: APP_VERSION.test(appVersion) ? appVersion : null,
    platform: platform === "" ? null : platform,
  };
}

/**
 * アプリの版を比べる（数字の区切りごとに、足りない区切りは 0）。`a < b` なら負、同じなら 0、`a > b` なら正。
 * 形は [APP_VERSION] で確かめてから渡す。
 */
export function compareAppVersions(a: string, b: string): number {
  const left = a.split(".").map(Number);
  const right = b.split(".").map(Number);
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const difference = (left[i] ?? 0) - (right[i] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

/**
 * 割り振りの組（0〜99）。画面名と ID を合わせてハッシュするので、画面ごとに別の組になる
 * （同じ端末がどの画面でも先に試す側に入る、という偏りを作らない）。同じ画面と ID なら、いつも同じ組。
 */
export async function rolloutBucket(name: string, bucketId: string): Promise<number> {
  const hex = await sha256Hex(`${name}\n${bucketId}`);
  return Number.parseInt(hex.slice(0, 8), 16) % 100;
}

/** この端末に試す版を返すか。 */
export async function inRollout(name: string, rule: RolloutRule, client: RolloutClient): Promise<boolean> {
  if (rule.percent <= 0) return false;
  if (rule.minAppVersion !== null) {
    if (client.appVersion === null || compareAppVersions(client.appVersion, rule.minAppVersion) < 0) return false;
  }
  if (rule.platforms !== null) {
    if (client.platform === null || !(rule.platforms as string[]).includes(client.platform)) return false;
  }
  if (rule.percent >= 100) return true;
  if (client.bucketId === null) return false;
  return (await rolloutBucket(name, client.bucketId)) < rule.percent;
}

/**
 * 管理 API の本文 `{ hash, percent, minAppVersion?, platforms? }` を読む。
 * `hash` の形は呼ぶ側が確かめる（下書きの版か・今の試す版かは保存先で決まるため）。
 */
export function parseRolloutInput(value: unknown): { ok: true; hash: unknown; rule: RolloutRule } | { ok: false; message: string } {
  if (!isObject(value)) return { ok: false, message: "本文は { hash, percent, minAppVersion?, platforms? } のオブジェクト" };
  const percent = value.percent;
  if (typeof percent !== "number" || !Number.isInteger(percent) || percent < 1 || percent > 100) {
    return { ok: false, message: "percent は 1〜100 の整数（止めるときは DELETE）" };
  }
  const min = value.minAppVersion ?? null;
  if (min !== null && (typeof min !== "string" || !APP_VERSION.test(min))) {
    return { ok: false, message: "minAppVersion は 1.2.3 のような数字の区切り（1〜4 つ）" };
  }
  const platforms = value.platforms ?? null;
  if (platforms !== null) {
    const known = ROLLOUT_PLATFORMS as readonly unknown[];
    if (!Array.isArray(platforms) || platforms.length === 0 || platforms.some((p) => !known.includes(p)) || new Set(platforms).size !== platforms.length) {
      return { ok: false, message: `platforms は ${ROLLOUT_PLATFORMS.join("・")} の重ならない 1 つ以上の配列` };
    }
  }
  return { ok: true, hash: value.hash, rule: { percent, minAppVersion: min, platforms: platforms as RolloutPlatform[] | null } };
}
