// キャンバスで日時を選んでいない間の、アプリの時計（env.now）で決まる visible の見え方。
// 公開期間（period.ts）・「期間の外だけ出す」・締め切りの出し分けは、どれかの時刻で出るなら出しておく（どちらの見た目も編集できるように）。
// 時刻のほかの条件（state・data など）はそのまま評価する。React に触れない。

import { dependsOnPendingData } from "./pending-visible.ts";
import { isObject, type Json } from "./json.ts";
import { hiddenByPeriod, periodOf } from "./period.ts";
import { treeRows, nodeAt } from "./tree.ts";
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

/** 時刻だけで決まり、片方が出ている間はもう片方が出ない 2 つの visible か（「終了まで」と「終了しました」など）。 */
function takeTurns(a: Json | undefined, b: Json | undefined): boolean {
  if (typeof a !== "string" || typeof b !== "string") return false;
  if ([a, b].some((visible) => !readsNow(visible) || periodOf(visible)?.rest !== null)) return false;
  return [...writtenTimes(a), ...writtenTimes(b)].flatMap((at) => [at - 1, at, at + 1]).concat(0, 8.64e15).every((at) => hiddenByPeriod(a, at) !== hiddenByPeriod(b, at));
}

/** 残り時間を出す部品か（visible のほかで env.now を読む）。 */
function countsDown(value: Json | undefined): boolean {
  if (Array.isArray(value)) return value.some(countsDown);
  return isObject(value) ? Object.entries(value).some(([key, item]) => key !== "visible" && countsDown(item)) : readsNow(value);
}

/**
 * 日時を選んでいない間も描かない部品の場所（JSON にしたもの）。同じ枠の中の別の部品と入れ替わりで出て、[now] には出ないもの。
 * どちらかが残り時間を出すときだけ（年末と新年のバナーの差し替えなど、予約した部品は、両方とも見えないと直せない）。
 * 両方を描くと「残り 7 日」と「終了しました」が並び、アプリでも一緒に出るように見える。
 */
export function replacedNow(root: Json, now: number): ReadonlySet<string> {
  const found = new Set<string>();
  for (const { path } of treeRows(root)) {
    const parent = nodeAt(root, path);
    if (parent === null || !Array.isArray(parent.children)) continue;
    const { children } = parent;
    const shown = children.map((child) => (isObject(child) ? child.visible : undefined));
    shown.forEach((visible, i) => {
      if (hiddenByPeriod(visible, now) && shown.some((other, j) => takeTurns(visible, other) && (countsDown(children[i]) || countsDown(children[j])))) found.add(JSON.stringify([...path, { slot: "children", index: i }]));
    });
  }
  return found;
}
