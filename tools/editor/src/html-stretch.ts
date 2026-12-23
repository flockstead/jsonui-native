// HTML の取り込み（#343）の、重ねた横並びを左右いっぱいに張る判定（純粋な関数）。
// `left: 10px; right: 10px` で枠の左右に張った absolute の行（写真の下に並べた 2 つのボタンなど）は、計算済みの left・right が
// 使った値（auto でも px）になるので、指定からは見分けられない。描いた形から見分ける：左右の空きがそろい、中の子が行の端から端まで
// 並んでいる横並びは、中身なりでなく左右に張った行。中身なりにすると、子が文字の幅まで縮んで真ん中に寄る。

import type { FigmaNode } from "../../figma-plugin/src/figma-tree.ts";
import type { SnapshotBox } from "./html-snapshot-types.ts";
import { bounds, fillsInside } from "./html-geometry.ts";
import { border, clipsText, innerWidth, parseColor, present, px } from "./html-style.ts";

type Rect = Pick<SnapshotBox, "x" | "y" | "width" | "height">;

/** 丸めの許し（px）。 */
const EPSILON = 1.5;

/**
 * 重ねた子 `box`（変換した `node`）が、枠 `area` の左右に張った横並びなら、左右の空き（px）。違えば null。
 * - 横並び（node が HORIZONTAL）で、中身なりの幅（HUG）
 * - 枠の中で左右の空きがそろい（真ん中に置いた形）、幅が枠の半分以上
 * - 描かれた子が 2〜3 個で、そろった幅のボタン（地の色か枠線がある）が中身の左の端から右の端まで並ぶ
 * 幅のそろわない子・塗りの無い子（真ん中に置いた幅の決まったカード・札の組）は、広い端末で伸ばすと崩れるので張らない。
 */
export function stretchedRow(box: SnapshotBox, node: FigmaNode, area: Rect): number | null {
  if (node.layoutMode !== "HORIZONTAL" || node.layoutSizingHorizontal !== "HUG" || node.overflowDirection === "HORIZONTAL") return null;
  const left = box.x - area.x;
  const right = area.x + area.width - (box.x + box.width);
  if (left < 0 || Math.abs(left - right) > EPSILON || box.width < area.width / 2) return null;
  const kids = box.children.filter((c) => c.width > 0 && c.height > 0);
  if (kids.length < 2 || kids.length > 3 || !kids.every((k) => Math.abs(k.width - kids[0]!.width) < EPSILON && button(k))) return null;
  const span = bounds(kids);
  const start = box.x + (px(box.style["padding-left"]) ?? 0) + border(box.style, "left");
  if (Math.abs(span.x - start) > EPSILON || Math.abs(span.width - innerWidth(box)) > EPSILON) return null;
  return Math.round(left);
}

/** 左右に張った行の子（そろった幅のボタン）を、残りを分け合う幅にする。 */
export function shareRow(node: FigmaNode): void {
  for (const child of node.children ?? []) child.layoutSizingHorizontal = "FILL";
}

/** 地の色・背景の画像・枠線のどれかを描く箱（ボタンの形）。余白だけの箱は含めない。 */
function button(box: SnapshotBox): boolean {
  const style = box.style;
  const filled = (!clipsText(style) && (parseColor(style["background-color"])?.a ?? 0) > 0) || present(style["background-image"]);
  return filled || (["top", "right", "bottom", "left"] as const).some((side) => border(style, side) > 0);
}

/**
 * 重ねた子 `box`（変換した `node`）が、枠 `area` の左右に張った板（写真の上に浮かせたヘッダーの帯など）なら、左右の空き（px）。違えば null。
 * - 中身なりの幅（HUG）で、枠の中で左右の空きがそろい、幅が枠の半分以上
 * - 中に両端揃え（justify-content: space-between）で幅いっぱいの横並びを持つ（左のメニューと右のカートのように端へ配る中身）か、
 *   幅いっぱいの左（右）揃えの文字を持つ（写真の上に左右 16px 空けて重ねた見出しと「→ SHOP NOW」）
 * 中身なりのまま置くと、中の幅いっぱいの横並び・文字が中身の幅まで縮み、両端の部品・左揃えの文字が真ん中に寄る。
 */
export function stretchedPanel(box: SnapshotBox, node: FigmaNode, area: Rect): number | null {
  if (node.layoutSizingHorizontal !== "HUG" || node.overflowDirection === "HORIZONTAL") return null;
  const left = box.x - area.x;
  const right = area.x + area.width - (box.x + box.width);
  if (left < 0 || Math.abs(left - right) > EPSILON || box.width < area.width / 2) return null;
  const spreads = (n: FigmaNode): boolean =>
    (n.layoutMode === "HORIZONTAL" && n.primaryAxisAlignItems === "SPACE_BETWEEN" && (n.children ?? []).length >= 2) ||
    (n.type === "TEXT" && n.textAlignHorizontal !== "CENTER");
  return fillsInside(node).some(function deep(n: FigmaNode): boolean {
    return spreads(n) || fillsInside(n).some(deep);
  })
    ? Math.round(left)
    : null;
}

/**
 * 重ねた文字 `box`（変換した `node`）が、文字より広い箱に左（右）揃えで描かれていれば、寄せる辺（"start" / "end"）。違えば null。
 * 枠の左に 15px・右に 2px で張った absolute の札（写真の下の名前）は、近い辺が右になる。文字は中身なりの幅で変換されるので、右へ寄せると
 * 左揃えの文字が札の右の端まで動く。文字の揃えの側の辺に寄せる（右揃えなら右）。真ん中揃え・中身なりの札（箱と文字の幅がほぼ同じ）は見ない。
 */
export function textSide(box: SnapshotBox, node: FigmaNode): "start" | "end" | null {
  if (node.type !== "TEXT" || node.layoutSizingHorizontal !== "HUG" || box.textWidth === undefined || box.textWidth <= 0) return null;
  if (innerWidth(box) - box.textWidth <= 4) return null;
  const align = node.textAlignHorizontal ?? "LEFT";
  return align === "RIGHT" ? "end" : align === "CENTER" ? null : "start";
}
