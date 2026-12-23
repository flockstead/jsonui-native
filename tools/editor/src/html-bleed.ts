// 余白を負の margin で打ち消した箱（にじみの余白）を、余白の無い箱に直す前処理。純粋な関数（DOM に触らない）。
// background-clip: text のグラデーションの文字は、字の張り出し（大きな数字の肩・% の端）が切れないよう
// 「padding: p; margin: -p」で絵を描く範囲だけを広げることが多い。CSS では差し引き 0 で、並びの中の場所は中身の大きさのまま。
// 取り込みは描いた箱（余白込み）の大きさで置くので、狭い列の中の「%」が列より広い箱になって切れ、縦にも余白の分だけ空いていた。
// 余白が見えない箱（地の色・枠線・影が無い。背景の画像は文字で切り抜くときだけ）に限り、margin で打ち消された分の余白を外し、箱を中身の大きさにする。
import type { SnapshotBox, SnapshotStyle } from "./html-snapshot-types.ts";
import { border, px } from "./html-style.ts";

const SIDES = ["top", "right", "bottom", "left"] as const;
type Side = (typeof SIDES)[number];

/** これより小さい打ち消しは無視する（px）。 */
const MIN_TRIM = 0.5;
const MAX_DEPTH = 512;

/** 余白に何も描かない箱か（地の色・影が無く、背景の画像は文字で切り抜くときだけ）。枠線は辺ごとに見る。 */
function blankPadding(style: SnapshotStyle): boolean {
  const color = style["background-color"];
  if (color !== undefined && color !== "transparent" && !/^rgba\([^)]*,\s*0\)$/.test(color)) return false;
  const image = style["background-image"];
  if (image !== undefined && image !== "none" && style["background-clip"] !== "text") return false;
  const shadow = style["box-shadow"];
  return shadow === undefined || shadow === "none";
}

/** `side` の余白のうち、負の margin で打ち消された分（余白と margin の小さい方。打ち消していなければ 0）。 */
function cancelled(style: SnapshotStyle, side: Side): number {
  const margin = px(style[`margin-${side}`]) ?? 0;
  const padding = px(style[`padding-${side}`]) ?? 0;
  if (margin >= 0 || padding <= 0 || border(style, side) > 0) return 0;
  const amount = Math.min(padding, -margin);
  return amount >= MIN_TRIM ? amount : 0;
}

/** `box` の余白のうち margin で打ち消された分を外した箱（外すものが無ければ同じ箱）。 */
function trimmed(box: SnapshotBox): SnapshotBox {
  if (box.kind === "#text" || box.style.position === "absolute" || box.style.position === "fixed" || !blankPadding(box.style)) return box;
  // 入れ物の上下の打ち消し（前の節に重ねて引き上げる margin-top: -60px など）は、重なりを描く側に任せて触らない。
  const amounts = SIDES.map((side) => (box.kind === "text" || side === "left" || side === "right" ? cancelled(box.style, side) : 0));
  const [top = 0, right = 0, bottom = 0, left = 0] = amounts;
  if (amounts.every((amount) => amount === 0) || left + right > box.width || top + bottom > box.height) return box;
  const style: SnapshotStyle = { ...box.style };
  SIDES.forEach((side, i) => {
    const amount = amounts[i] ?? 0;
    if (amount === 0) return;
    style[`padding-${side}`] = `${(px(box.style[`padding-${side}`]) ?? 0) - amount}px`;
    style[`margin-${side}`] = `${(px(box.style[`margin-${side}`]) ?? 0) + amount}px`;
  });
  return { ...box, style, x: box.x + left, y: box.y + top, width: box.width - left - right, height: box.height - top - bottom };
}

function visit(box: SnapshotBox, depth: number): SnapshotBox {
  const self = trimmed(box);
  if (depth > MAX_DEPTH || box.children.length === 0) return self;
  let changed = self !== box;
  const children = box.children.map((child) => {
    const next = visit(child, depth + 1);
    if (next !== child) changed = true;
    return next;
  });
  return changed ? { ...self, children } : box;
}

/** 余白を負の margin で打ち消した箱を、余白の無い（中身の大きさの）箱にする。入力は変えず、変わった所だけ作り直した木を返す。 */
export function trimBleedPadding(root: SnapshotBox): SnapshotBox {
  return visit(root, 0);
}
