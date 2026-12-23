// HTML の取り込み（#343）の、grid の列（トラック）の読み方（純粋な関数）。
// 計算済みの grid-template-columns（px の並び）と描いた箱から、セルが列の幅いっぱいに伸びているか、中身なりの幅か、
// 列の組がどこに寄せてあるか（justify-content）を決める。

import type { FigmaPrimaryAlign } from "../../figma-plugin/src/figma-tree.ts";
import type { SnapshotBox } from "./html-snapshot-types.ts";
import { bounds, crossAlign, mainAlign } from "./html-geometry.ts";
import { border, innerWidth, px } from "./html-style.ts";

type Rect = Pick<SnapshotBox, "x" | "y" | "width" | "height">;

/** 丸めの許し（px）。 */
const EPSILON = 1.5;

/** grid の枠か。 */
export function isGrid(box: SnapshotBox): boolean {
  return box.style.display === "grid" || box.style.display === "inline-grid";
}

/**
 * 計算済みの grid-template-columns の列の幅（px）。線の名前（`[lead]`）は外す。px でない値（none・subgrid・masonry）があれば null。
 */
export function gridTracks(box: SnapshotBox): number[] | null {
  const value = box.style["grid-template-columns"];
  if (value === undefined) return null;
  const parts = value.replace(/\[[^\]]*\]/g, " ").trim().split(/\s+/).filter((p: string) => p !== "");
  if (parts.length === 0) return null;
  const widths = parts.map((p) => (/^-?[\d.]+(?:e[+-]?\d+)?px$/i.test(p) ? Number.parseFloat(p) : Number.NaN));
  return widths.every((w) => Number.isFinite(w) && w >= 0) ? widths : null;
}

/** justify-content の値（safe・unsafe を外し、既定は normal）。 */
function justifyOf(box: SnapshotBox): string {
  return (box.style["justify-content"] ?? "normal").replace(/^(?:un)?safe\s+/, "");
}

/** 列の組を右へ寄せる値か（Chromium は flex-end を flow-end と返すことがある）。 */
const END = /^(end|flex-end|flow-end|right)$/;

/** 列の間の空き（column-gap。normal は 0）。 */
function columnGap(box: SnapshotBox): number {
  return px(box.style["column-gap"]) ?? 0;
}

/** 列の組が占める幅（列の幅と間の空きの和）。 */
function tracksWidth(tracks: readonly number[], gap: number): number {
  return tracks.reduce((a, b) => a + b, 0) + gap * Math.max(0, tracks.length - 1);
}

/**
 * 列の組を中身の幅の中で寄せている grid か（justify-content が center・end で、列の組が中身の幅より狭い）。space-* は列の間が
 * 広がるので、セルを描いた幅に固めて右の端まで届くセルに残りを取らせる今の形のまま。
 * 列の組が幅いっぱいに届かないなら、伸びる列（fr・既定の stretch で伸びる auto）は無く、列の幅は中身なり（auto・max-content）か決めた幅。
 * 寄せる指定があるなら中身なりの列とみなし、セルは中身に合わせる（端末の字の幅が少し広いと、描いた幅に固めたセルの文字が折れる）。
 */
export function packedGrid(box: SnapshotBox): boolean {
  if (!isGrid(box)) return false;
  const tracks = gridTracks(box);
  if (tracks === null) return false;
  const justify = justifyOf(box);
  if (justify !== "center" && !END.test(justify)) return false;
  return innerWidth(box) - tracksWidth(tracks, columnGap(box)) > EPSILON;
}

/** 列の組の左の端（justify-content で寄せた分を足す。space-* は列の間が広がるので null）。 */
function tracksLeft(box: SnapshotBox, tracks: readonly number[]): number | null {
  const left = box.x + (px(box.style["padding-left"]) ?? 0) + border(box.style, "left");
  const free = innerWidth(box) - tracksWidth(tracks, columnGap(box));
  const justify = justifyOf(box);
  if (free <= EPSILON || /^(normal|stretch|start|flex-start|left)$/.test(justify)) return left;
  if (justify === "center") return left + free / 2;
  if (END.test(justify)) return left + free;
  return null;
}

/**
 * grid のセルの「列の領域」の幅。セルの左の端が入る列から、右の端が入る列までの幅（間の空きを含む）。読めなければ null。
 */
export function gridAreaWidth(cell: Rect, grid: SnapshotBox): number | null {
  const tracks = gridTracks(grid);
  if (tracks === null) return null;
  const left = tracksLeft(grid, tracks);
  if (left === null) return null;
  const gap = columnGap(grid);
  const starts: number[] = [];
  let x = left;
  for (const w of tracks) {
    starts.push(x);
    x += w + gap;
  }
  // 左の端は始まりが左の端から丸めの許しまでの列、右の端は始まりが右の端より許し以上左にある最後の列。
  const lastStart = (limit: number): number => starts.reduce((found, s, i) => (s <= limit ? i : found), -1);
  const first = lastStart(cell.x + EPSILON);
  const last = lastStart(cell.x + cell.width - EPSILON);
  if (first < 0 || last < first) return null;
  return starts[last]! + tracks[last]! - starts[first]!;
}

/**
 * grid のセルを中身に合わせる（描いた幅に固めない・残りを取らない）か。
 * - セルが列の領域より狭い（justify-self で寄せた札・ボタン）：列いっぱいに伸びない＝中身なり。
 * - 1 行の、列の組を寄せた grid（`packedGrid`）のセル：列は中身なり。何行もある（`oneRow` が偽）なら列をそろえるため除く。
 * - 寄せた grid の直の子（包みを挟まない）で、列の組がちょうど中身の幅に収まる grid のセル：その grid も中身なり。
 */
export function hugsInGrid(cell: Rect | SnapshotBox, grid: SnapshotBox, gridParent: SnapshotBox | null, oneRow = true): boolean {
  if (!isGrid(grid)) return false;
  // 何行もある寄せた grid は、行をまたいで列をそろえるため列の幅に固める（左の空きは packedInset）。
  if (oneRow && packedGrid(grid)) return true;
  if (gridParent !== null && packedGrid(gridParent) && tracksWidthFills(grid)) return true;
  const area = gridAreaWidth(cell, grid);
  // セルの左右の margin は列の領域の中の空き（margin のあるセルも列いっぱいに伸びる）。
  const margins = "style" in cell ? Math.max(0, px(cell.style["margin-left"]) ?? 0) + Math.max(0, px(cell.style["margin-right"]) ?? 0) : 0;
  return area !== null && cell.width + margins < area - EPSILON;
}

/**
 * 何行もある寄せた grid（`packedGrid`）の、列の組の左の端までの空き（中身の左の端から）。行ごとに揃えを決めると、最後の短い行だけが
 * 左や真ん中にずれて列がそろわないので、行は左から並べ、この空きを枠の左の余白に足す。寄せていなければ 0。
 */
export function packedInset(box: SnapshotBox): number {
  const tracks = gridTracks(box);
  if (!packedGrid(box) || tracks === null) return 0;
  const left = tracksLeft(box, tracks);
  return left === null ? 0 : Math.max(0, Math.round(left - (box.x + (px(box.style["padding-left"]) ?? 0) + border(box.style, "left"))));
}

/** 列の組がちょうど中身の幅に収まる（中身なりの大きさの grid）。 */
function tracksWidthFills(box: SnapshotBox): boolean {
  const tracks = gridTracks(box);
  return tracks !== null && Math.abs(innerWidth(box) - tracksWidth(tracks, columnGap(box))) <= EPSILON;
}

/**
 * grid の 1 行の主軸の揃え。justify-content が center・end で、行が実際にそこに描かれているときだけ CENTER・MAX、ほかは MIN。
 */
export function gridAlign(boxes: readonly Rect[], grid: SnapshotBox): FigmaPrimaryAlign {
  if (boxes.length === 0 || !isGrid(grid)) return "MIN";
  const wanted = mainAlign(grid.style["justify-content"]);
  if (wanted !== "CENTER" && wanted !== "MAX") return "MIN";
  return crossAlign([bounds(boxes)], grid, "x") === wanted ? wanted : "MIN";
}

/** 列の幅の合計が枠の中身より 8px を超えて広い grid（何行あっても、列は描いた幅のまま枠の右へはみ出す。横に並べるアイコンの棚など）。 */
export function overflowingGrid(box: SnapshotBox): boolean {
  if (!isGrid(box)) return false;
  const tracks = gridTracks(box);
  return tracks !== null && tracks.length > 1 && tracksWidth(tracks, columnGap(box)) > innerWidth(box) + 8;
}
