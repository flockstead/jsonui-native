// プレビューで、maxLines の行に入りきらない文字を字の大きさを縮めて入れる（仕様 12 節の minimumScaleFactor）。
// 端末は SwiftUI の minimumScaleFactor・Compose の TextAutoSize で縮める。ブラウザには同じ指定が無いので、描いてから測って決める。
import type { Json, JsonObject } from "./json.ts";

/** 縮めてよい割合（0 より大きく 1 未満）。`maxLines` が無い・読めない・1 以上なら `undefined`（縮めない）。式（`${…}`）は見本の値を決めないので縮めない（端末は評価した値で縮める）。 */
export function minimumScaleOf(props: JsonObject): number | undefined {
  const lines: Json | undefined = props.maxLines;
  const factor: Json | undefined = props.minimumScaleFactor;
  if (typeof lines !== "number" || !Number.isInteger(lines) || lines < 1 || lines > 1000) return undefined;
  if (typeof factor !== "number" || !(factor > 0) || factor >= 1) return undefined;
  return factor;
}

/** 縮める割合を決める回数（2 分探しの回数。1/2^10 ≒ 0.1% の細かさ）。 */
const STEPS = 10;

/**
 * `overflows(s)`（割合 `s` で描くと入りきらないか）が偽になる、`factor` 以上でいちばん大きい割合。
 * 1 で入ればそのまま 1、`factor` でも入らなければ `factor`（その先は「…」で切る）。
 */
export function fitScale(factor: number, overflows: (scale: number) => boolean): number {
  if (!overflows(1)) return 1;
  if (overflows(factor)) return factor;
  let low = factor;
  let high = 1;
  for (let i = 0; i < STEPS; i++) {
    const mid = (low + high) / 2;
    if (overflows(mid)) high = mid;
    else low = mid;
  }
  return low;
}
