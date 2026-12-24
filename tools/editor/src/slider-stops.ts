// slider のつまみの止まる位置（仕様 13.1 節）。両実装の Slider.snap・Slider.value・Slider.bounds と同じ計算
// （表は schema/samples/inputs/slider.json・slider-model-random.json）。React に触れない。
import type { Json, JsonObject } from "./json.ts";

/** min・max の大きさの上限（コアの Slider.MAX_MAGNITUDE）。 */
const MAX_MAGNITUDE = 1e15;
/** 10 の累乗（倍精度でちょうど表せる）。 */
const POWERS_OF_TEN = [1, 10, 100, 1e3, 1e4, 1e5, 1e6, 1e7, 1e8, 1e9];

/** 評価した props から読んだ、つまみの動く範囲。step が null なら刻まない。 */
export interface SliderTrack {
  readonly min: number;
  readonly max: number;
  readonly step: number | null;
}

const finite = (v: Json | undefined): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
/** -0 を 0 にする。 */
const unsigned = (n: number) => (n === 0 ? 0 : n);

/** min・max（既定は 0・1。±1e15 に収め、max が min より小さければ min）・step（正の数でなければ刻まない）。 */
export function sliderTrack(props: JsonObject): SliderTrack {
  const bound = (key: string, fallback: number) => {
    const n = finite(props[key]);
    if (n === null) return fallback;
    return unsigned(Math.min(Math.max(n, -MAX_MAGNITUDE), MAX_MAGNITUDE));
  };
  const min = bound("min", 0);
  const step = finite(props.step);
  return { min, max: Math.max(bound("max", 1), min), step: step !== null && step > 0 ? step : null };
}

/** 最も近い整数（真ん中は 0 から遠い方）。 */
function nearestInteger(x: number): number {
  const a = Math.abs(x);
  const f = Math.floor(a);
  const r = a - f >= 0.5 ? f + 1 : f;
  return x < 0 ? -r : r;
}

/** すべての値が小数 9 桁までの 10 進の数として表せるなら、整数にするために掛ける 10 の累乗。 */
function decimalScale(values: readonly number[]): number | null {
  for (const scale of POWERS_OF_TEN) {
    const exact = values.every((x) => {
      const n = nearestInteger(x * scale);
      return Math.abs(n) < Number.MAX_SAFE_INTEGER + 1 && n / scale === x;
    });
    if (exact) return scale;
  }
  return null;
}

/** 位置 raw を min〜max に収め、最も近い刻み（min・min + step … と max。真ん中なら大きい方）に合わせる。 */
export function sliderSnap({ min, max, step }: SliderTrack, raw: number): number {
  if (!Number.isFinite(raw)) return min;
  const clamped = Math.min(Math.max(raw, min), max);
  if (step === null) return unsigned(clamped);
  const found = decimalScale([min, max, step]);
  const scale = found !== null && nearestInteger(step * found) > 0 ? found : null;
  const whole = (n: number) => (scale === null ? n : nearestInteger(n * scale));
  const by = scale ?? 1;
  const [lower, upper, unit] = [whole(min), whole(max), whole(step)];
  const last = Math.floor((upper - lower) / unit);
  const v = clamped * by;
  const k = Math.min(Math.floor((v - lower) / unit + 0.5), last);
  const stop = lower + k * unit;
  // 最後の刻みより先は、upper の方が近ければ upper。
  const at = k === last && stop < upper && upper - v <= v - stop ? upper : Math.min(stop, upper);
  return unsigned(Math.min(Math.max(at / by, min), max));
}

/** bind の値から決めたつまみの位置（数でなければ min）。 */
export function sliderPosition(track: SliderTrack, value: Json): number {
  const n = finite(value);
  return n === null ? track.min : sliderSnap(track, n);
}

/** bind の値から決めた 2 つのつまみの位置（2 つの数の配列でなければ min・max。逆なら入れ替える）。 */
export function sliderRange(track: SliderTrack, value: Json): [number, number] {
  if (!Array.isArray(value) || value.length !== 2) return [track.min, track.max];
  const a = finite(value[0]);
  const b = finite(value[1]);
  if (a === null || b === null) return [track.min, track.max];
  const low = sliderSnap(track, Math.min(a, b));
  const high = sliderSnap(track, Math.max(a, b));
  return [Math.min(low, high), Math.max(low, high)];
}
