// 試す版（段階的な公開。tools/hosting の README の「段階的な公開」）の入力欄の読み取りと表示の文言。React には触らない。

import { ROLLOUT_PLATFORMS, type RolloutPlatform, type RolloutRule } from "./hosting-client.ts";

/** アプリの版の形（tools/hosting の APP_VERSION と同じ。数字を `.` で 1〜4 つ）。入力欄の pattern にも使う。 */
export const APP_VERSION_PATTERN = String.raw`\d{1,9}(\.\d{1,9}){0,3}`;
const APP_VERSION = new RegExp(`^${APP_VERSION_PATTERN}$`);

/** OS の表示名。 */
export const PLATFORM_LABELS: Record<RolloutPlatform, string> = { ios: "iOS", android: "Android", web: "Web" };

/** 入力欄の値（文字のまま）。 */
export interface RolloutFormValues {
  percent: string;
  minAppVersion: string;
  /** 選んだ OS。全部選んだか 1 つも選ばないときは OS を見ない。 */
  platforms: readonly RolloutPlatform[];
}

/** 入力欄の値を配信に送る条件にする。読めなければ、直す所を言う文言。 */
export function readRolloutForm(values: RolloutFormValues): { ok: true; rule: RolloutRule } | { ok: false; message: string } {
  const text = values.percent.trim();
  const percent = /^\d{1,3}$/.test(text) ? Number(text) : Number.NaN;
  if (!Number.isInteger(percent) || percent < 1 || percent > 100) return { ok: false, message: "割合は 1〜100 の整数" };
  const min = values.minAppVersion.trim();
  if (min !== "" && !APP_VERSION.test(min)) return { ok: false, message: "アプリの版は 1.2.3 のような数字の区切り" };
  const chosen = ROLLOUT_PLATFORMS.filter((platform) => values.platforms.includes(platform));
  const platforms = chosen.length === 0 || chosen.length === ROLLOUT_PLATFORMS.length ? null : chosen;
  return { ok: true, rule: { percent, minAppVersion: min === "" ? null : min, platforms } };
}

/** 置いた条件を入力欄の値に戻す（条件を変えるとき）。 */
export function rolloutFormValues(rule: RolloutRule | null): RolloutFormValues {
  if (rule === null) return { percent: "10", minAppVersion: "", platforms: [...ROLLOUT_PLATFORMS] };
  return { percent: String(rule.percent), minAppVersion: rule.minAppVersion ?? "", platforms: rule.platforms ?? [...ROLLOUT_PLATFORMS] };
}

/** 条件を 1 行で（例: `10%・アプリ 2.0 以上・iOS・Android`）。 */
export function describeRollout(rule: RolloutRule): string {
  const parts = [`${rule.percent}%`];
  if (rule.minAppVersion !== null) parts.push(`アプリ ${rule.minAppVersion} 以上`);
  parts.push(rule.platforms === null ? "すべての OS" : rule.platforms.map((platform) => PLATFORM_LABELS[platform]).join("・"));
  return parts.join("・");
}
