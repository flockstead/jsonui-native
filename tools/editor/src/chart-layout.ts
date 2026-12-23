// グラフ（chart）のエディタの見た目が使う、端末と同じ決め方（仕様 13 節「グラフ」。端末は JsonUIChartLayout。表は
// schema/samples/chart/layout.json）。React に触らない。

/** 縦の軸（端末の JsonUIChartLayout.axis と同じ決め方）。 */
export function chartAxis(values: number[], includeZero: boolean, min: number | undefined, max: number | undefined): { lower: number; upper: number; ticks: number[]; digits: number } {
  const points = [...values.filter(Number.isFinite), ...(includeZero ? [0] : [])];
  let lo = min ?? (points.length > 0 ? Math.min(...points) : 0);
  let hi = max ?? (points.length > 0 ? Math.max(...points) : 1);
  if (hi <= lo) {
    if (min !== undefined && max === undefined) hi = lo + (lo !== 0 ? Math.abs(lo) : 1);
    else if (max !== undefined && min === undefined) lo = hi - (hi !== 0 ? Math.abs(hi) : 1);
    else if (hi === 0) hi = 1;
    else if (lo > 0) lo = 0;
    else hi = 0;
  }
  const raw = (hi - lo) / 4;
  if (!Number.isFinite(raw) || raw <= 0) return { lower: 0, upper: 1, ticks: [0, 0.25, 0.5, 0.75, 1], digits: 2 };
  const pow = (n: number): number => (n < 0 ? 1 / pow(-n) : Array.from({ length: n }).reduce<number>((r) => r * 10, 1));
  let e = 0;
  if (raw >= 1) while (e < 400 && pow(e + 1) <= raw) e++;
  else while (e > -400 && pow(e) > raw) e--;
  const m = raw / pow(e);
  let s = m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10;
  if (s === 10) {
    s = 1;
    e++;
  }
  const multiple = (k: number): number => (e >= 0 ? k * s * pow(e) : (k * s) / pow(-e));
  const step = multiple(1);
  const first = min !== undefined ? Math.ceil(lo / step - 1e-9) : Math.floor(lo / step + 1e-9);
  const last = max !== undefined ? Math.floor(hi / step + 1e-9) : Math.ceil(hi / step - 1e-9);
  const ticks: number[] = [];
  for (let k = first; k <= last && ticks.length < 64; k++) ticks.push(multiple(k));
  return { lower: min ?? ticks[0] ?? lo, upper: max ?? ticks[ticks.length - 1] ?? hi, ticks, digits: Math.max(0, -e) };
}

/** なめらかな線の制御点（端末の JsonUIChartLayout.smooth と同じ。単調な 3 次エルミート、Steffen の方法）。 */
export function chartSmooth(values: number[]): [number, number][] {
  if (values.length < 2) return [];
  const d = values.slice(1).map((v, i) => v - (values[i] ?? 0));
  const slopes = values.map(() => 0);
  slopes[0] = d[0] ?? 0;
  slopes[values.length - 1] = d[d.length - 1] ?? 0;
  for (let i = 1; i < values.length - 1; i++) {
    const a = d[i - 1] ?? 0;
    const b = d[i] ?? 0;
    if (!(a * b > 0)) continue;
    slopes[i] = (a > 0 ? 1 : -1) * 2 * Math.min(Math.abs(a), Math.abs(b), Math.abs(a + b) / 4);
  }
  for (let i = 0; i < slopes.length; i++) if (!Number.isFinite(slopes[i])) slopes[i] = 0;
  return d.map((_, i) => [(values[i] ?? 0) + (slopes[i] ?? 0) / 3, (values[i + 1] ?? 0) - (slopes[i + 1] ?? 0) / 3]);
}
