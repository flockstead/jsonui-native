// キャンバスで日時を選んでいない間の、アプリの時計（env.now）で決まる visible の見え方。
// 公開期間（period.ts）・「期間の外だけ出す」・締め切りの出し分けは、どれかの時刻で出るなら出しておく（どちらの見た目も編集できるように）。
// 時刻のほかの条件（state・data など）はそのまま評価する。React に触れない。

import { dependsOnPendingData } from "./pending-visible.ts";
import type { Json } from "./json.ts";
import { resolve, type Scope } from "./sample.ts";

/** 値が `${…}` の中でアプリの時計（env.now）を読むか。 */
export function readsNow(value: Json | undefined): boolean {
  return typeof value === "string" && value.includes("${") && /(^|[^.\w$])env\s*\.\s*now\b/.test(value);
}

/** 式に書いた時刻（timestamp('…') の中の日時と、13 桁ほどのミリ秒の数）。 */
function writtenTimes(value: string): number[] {
  const times: number[] = [];
  for (const match of value.matchAll(/timestamp\(\s*'([^']*)'\s*\)/g)) {
    const ms = Date.parse(match[1] ?? "");
    if (Number.isFinite(ms)) times.push(ms);
  }
  for (const match of value.matchAll(/\b\d{12,14}\b/g)) times.push(Number(match[0]));
  return times;
}

/** 試す時刻の数の上限（式が長くても止まる）。 */
const MAX_TRIES = 64;

/**
 * visible が、どれかの時刻の env.now で真（null・false でない）になるか。試すのは、式に書いた時刻とその前後 1 ミリ秒と、
 * ずっと前・ずっと後（期間の前・中・後のどれも試せる）。env.now を読まない式はそのまま評価する。
 */
export function visibleAtSomeTime(visible: Json, scope: Scope): boolean {
  const truthy = (value: Json | undefined) => value !== null && value !== false && value !== undefined;
  if (!readsNow(visible) || typeof visible !== "string") return truthy(resolve(visible, scope));
  const tries = [0, 8.64e15];
  for (const at of writtenTimes(visible)) tries.push(at - 1, at, at + 1);
  const env = scope.env !== null && typeof scope.env === "object" && !Array.isArray(scope.env) ? scope.env : {};
  return tries.slice(0, MAX_TRIES).some((now) => {
    const at = { ...scope, env: { ...env, now } };
    // その時刻なら、まだ無い取得したデータしだいで出る（公開期間を付けた商品の棚など）なら出す。
    return dependsOnPendingData(visible, at) || truthy(resolve(visible, at));
  });
}
