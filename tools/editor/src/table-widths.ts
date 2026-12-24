// 表（table）の列の幅の決め方（仕様 13 節の「表の列の幅」）。端末のコアの SduiTableLayout.columnWidths と同じで、
// 共有の表 schema/samples/table/columns.json・words.json で確かめる。React に触れない。

/** これより（中身の幅がもっと狭ければ中身の幅より）細くしない。 */
const MIN_COLUMN_WIDTH = 48;

/**
 * 列ごとの幅。
 * - natural: 中身の幅（見出しとセルを 1 行で描いた幅のうち最も広いもの。余白を含む）。固定の列の値は使わない。
 * - words: 途中で折り返すと読めない短い語（keepsOneLine）のセルを 1 行で描いた幅のうち最も広いもの。無い列は 0。
 * - fixed: 固定の幅（width）。無ければ中身から決める。
 * - available: 表に使える幅。null（上限の無い横の中）なら、どの列も中身の幅。
 */
export function columnWidths(natural: readonly number[], words: ReadonlyArray<number | null>, fixed: ReadonlyArray<number | null | undefined>, available: number | null): number[] {
  const count = Math.max(natural.length, fixed.length);
  const naturals = Array.from({ length: count }, (_, i) => clean(natural[i]));
  const widths = naturals.map((width, i) => (fixed[i] == null ? width : clean(fixed[i])));
  if (available === null || !Number.isFinite(available)) return widths;
  let rest = naturals.map((_, i) => i).filter((i) => fixed[i] == null);
  if (rest.length === 0) return widths;
  const width = (i: number) => naturals[i] ?? 0;
  const sum = (columns: readonly number[], of: (i: number) => number) => columns.reduce((total, i) => total + of(i), 0);
  let budget = Math.max(clean(available) - fixed.reduce<number>((total, value) => total + clean(value), 0), 0);
  const total = sum(rest, width);
  if (total <= budget) {
    // 余りは中身の幅に比例して足す。
    for (const i of rest) widths[i] = total > 0 ? width(i) + ((budget - total) * width(i)) / total : budget / rest.length;
    return widths;
  }
  const least = (i: number) => Math.min(width(i), MIN_COLUMN_WIDTH);
  for (const [i, share] of narrowed(rest, width, budget)) widths[i] = Math.max(share, least(i));
  const floors = naturals.map((value, i) => Math.min(value, Math.max(MIN_COLUMN_WIDTH, clean(words[i]))));
  const floor = (i: number) => floors[i] ?? 0;
  if (rest.every((i) => (widths[i] ?? 0) >= floor(i))) return widths;
  // 語の幅が入りきらない間、いちばん広い語の列（同じ幅なら前の列）からあきらめる。1 回ごとに 1 列減るので止まる。
  let kept = rest.filter((i) => floor(i) > least(i));
  while (sum(rest, floor) > budget + 1e-6) {
    const first = kept[0];
    if (first === undefined) return widths;
    const widest = kept.reduce((best, i) => (floor(i) > floor(best) ? i : best), first);
    floors[widest] = least(widest);
    kept = kept.filter((i) => i !== widest);
  }
  // 語の幅に届かない列を語の幅に決め、残りの列で残りの幅を分け直す。1 回ごとに列が減るので止まる。
  while (rest.length > 0) {
    const shares = narrowed(rest, width, budget);
    const short = rest.filter((i) => (shares.get(i) ?? 0) < floor(i));
    for (const i of rest) widths[i] = shares.get(i) ?? 0;
    if (short.length === 0) break;
    for (const i of short) {
      widths[i] = floor(i);
      budget -= floor(i);
    }
    rest = rest.filter((i) => !short.includes(i));
  }
  return widths;
}

const clean = (value: number | null | undefined): number => (typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0);

/** 広い列から細くして budget に収めた幅。狭い順に見て、残りを等分した幅に収まる列は中身の幅のまま、ほかはどれもその幅。 */
function narrowed(columns: readonly number[], width: (i: number) => number, budget: number): Map<number, number> {
  const order = [...columns].sort((a, b) => width(a) - width(b) || a - b);
  const out = new Map<number, number>();
  let left = budget;
  for (let k = 0; k < order.length; k++) {
    const i = order[k] as number;
    const cap = left / (order.length - k);
    if (width(i) > cap) {
      for (const j of order.slice(k)) out.set(j, cap);
      break;
    }
    out.set(i, width(i));
    left -= width(i);
  }
  return out;
}

/** 途中で折り返すと読めない短い語（数・サイズ・価格など。コードポイント 12 個まで）か、文字の無いセルか。日本語を含むもの・長い語は数えない。 */
export function keepsOneLine(text: string): boolean {
  const points = [...text].map((letter) => letter.codePointAt(0) ?? 0);
  if (points.length > 12) return false;
  return points.every((code, i) => {
    if (code === 0x2d) return i === 0;
    if (code === 0x26 || code === 0x2f || code === 0x3f || code === 0xad) return false;
    return (code >= 0x21 && code <= 0x7e) || (code >= 0xa0 && code <= 0x52f) || code === 0x2011 || code === 0x2019 || (code >= 0x20a0 && code <= 0x20cf) || code === 0x2212;
  });
}
