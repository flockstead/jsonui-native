// HTML の取り込み（#343）の、左右に margin を取った何行もの文字を、縦に積む枠の中で包む判定（純粋な関数）。
// 子を真ん中に置く縦の flex（align-items: center）の中の `p { margin: 0 4px }` は、ブラウザでは枠の幅から margin を引いた幅で折り返す。
// 読み取りは margin を描いた位置からしか持たないので、文字が真ん中に寄っているだけに見え、中身なりの文字になる。中身なりの文字は
// 端末・プレビューでは枠の幅いっぱいまで 1 行に伸びるので、ブラウザで 2 行に折れていた商品名（3 列の商品カード）が 1 行になる。

import type { FigmaNode } from "../../figma-plugin/src/figma-tree.ts";
import type { SnapshotBox } from "./html-snapshot-types.ts";
import { leadingGutter } from "./html-geometry.ts";
import { innerWidth, px } from "./html-style.ts";

/** 丸めの許し（px）。 */
const EPSILON = 1.5;

/**
 * 縦に積む枠 `parent` の子 `box`（変換した `node`）が、左右に同じ margin を取って枠の幅いっぱいに描いた何行もの文字なら、
 * 左右に margin の余白を持つ幅いっぱいの枠で包んだ節を返す（文字も幅いっぱい）。違えば `node` のまま。
 * - 文字（TEXT）で、描いた高さが字の大きさの 2 倍以上（何行も。1 行の文字は中身なりでも折れない）
 * - margin-left・margin-right がそろって正で、描いた幅が「枠の中身の幅 − 左右の margin」
 * - ブラウザで折り返していた（描いた行の数が改行で分けた行の数より多い）。改行（br）だけで何行もの文字は、margin の幅に届かず折れていないので、
 *   包むと端末・プレビューの字幅の広い書体で margin の幅に押し込まれて余計に折れる（中身なりのまま真ん中に置く）
 */
export function insetMarginText(box: SnapshotBox, node: FigmaNode, parent: SnapshotBox): FigmaNode {
  if (node.type !== "TEXT" || typeof node.fontSize !== "number" || node.height < node.fontSize * 2) return node;
  const left = px(box.style["margin-left"]) ?? 0;
  const right = px(box.style["margin-right"]) ?? 0;
  if (left <= 0 || Math.abs(left - right) > EPSILON || Math.abs(box.width + left + right - innerWidth(parent)) > EPSILON) return node;
  if (!softWrapped(box, node.characters ?? box.text ?? "", node.fontSize)) return node;
  node.layoutSizingHorizontal = "FILL";
  return {
    type: "FRAME",
    name: `${box.name} の左右の余白`,
    width: box.width + left + right,
    height: box.height,
    layoutMode: "VERTICAL",
    paddingLeft: left,
    paddingRight: right,
    layoutSizingHorizontal: "FILL",
    layoutSizingVertical: "HUG",
    children: [node],
  };
}

/** ブラウザで描いた行の数が、改行で分けた行の数より多いか（幅で折り返していたか）。 */
function softWrapped(box: SnapshotBox, characters: string, fontSize: number): boolean {
  const lineHeight = px(box.style["line-height"]) ?? fontSize * 1.2;
  if (lineHeight <= 0) return true;
  const lines = Math.round(box.height / lineHeight);
  return lines > characters.split("\n").length;
}

/**
 * flex・grid でない枠 `parent` の子 `box`（変換した `node`）が左の余白を付けた block（`leadingGutter`）なら、
 * 左に margin の余白を持つ幅いっぱいの枠で包んだ節を返す（文字は幅いっぱいにして text-align を活かす）。違えば `node` のまま。
 * 包まないと margin が消えて子が枠の左端に付く（揃えを末尾にすると右へ寄りすぎる）。`shared` は枠の余白にする分（子みなに共通の margin）で、包む余白から引く。
 */
export function insetGutter(box: SnapshotBox, node: FigmaNode, parent: SnapshotBox, shared = 0): FigmaNode {
  if (node.type === "FRAME" && (node.name.endsWith(" の左右の余白") || node.name.endsWith(" の左の余白"))) return node;
  const left = leadingGutter(box, parent) - shared;
  if (left < 1) return node;
  if (node.type === "TEXT") node.layoutSizingHorizontal = "FILL";
  return {
    type: "FRAME",
    name: `${box.name} の左の余白`,
    width: box.width + left,
    height: box.height,
    layoutMode: "VERTICAL",
    paddingLeft: left,
    layoutSizingHorizontal: "FILL",
    layoutSizingVertical: "HUG",
    children: [node],
  };
}

/**
 * flex・grid でない枠 `parent` の子 `box`（変換した `node`）が、左右に正の margin を取り、margin を含めると枠の中身の幅いっぱいの
 * 文字だけでない block（幅を決めた一覧・カードの入れ物）なら、左右に margin の余白を持つ幅いっぱいの枠で包んだ節を返す。違えば `node` のまま。
 * 包まないと margin が消え、幅を決めた子が枠の左端に付く（左右の margin で真ん中に置いた一覧が左へずれる）。`shared` は枠の余白にする分。
 * 文字は `insetMarginText`、左だけの margin は `insetGutter` が受け持つ。
 */
export function insetSides(box: SnapshotBox, node: FigmaNode, parent: SnapshotBox, shared: { left: number; right: number }): FigmaNode {
  // 中身が文字だけの箱（文字のボタン）は中身なりのまま置く（描いた幅に決めると、字幅の違う書体で折れる）。
  if (node.type === "TEXT" || box.kind !== "element" || node.name.endsWith(" の左右の余白") || node.name.endsWith(" の左の余白")) return node;
  if (/flex|grid/.test(parent.style.display ?? "block")) return node;
  const before = px(box.style["margin-left"]) ?? 0;
  const after = px(box.style["margin-right"]) ?? 0;
  if (!(before > 0 && after > 0) || Math.abs(box.width + before + after - innerWidth(parent)) > EPSILON) return node;
  const left = Math.max(0, before - shared.left);
  const right = Math.max(0, after - shared.right);
  if (left < 1 && right < 1) return node;
  // 左右が同じ margin の、幅を決めた子は真ん中に置く（margin: auto の寄せ。ページの幅に広げたスライドの中でも真ん中に残る）。
  if (Math.abs(left - right) <= EPSILON && node.layoutSizingHorizontal !== "FILL") {
    // 包んだ枠の中で中身なりに縮まないよう、描いた幅に決める。
    node.layoutSizingHorizontal = "FIXED";
    node.width = box.width;
    return { type: "FRAME", name: `${box.name} の左右の余白`, width: box.width + left + right, height: box.height, layoutMode: "VERTICAL", counterAxisAlignItems: "CENTER", layoutSizingHorizontal: "FILL", layoutSizingVertical: "HUG", children: [node] };
  }
  return {
    type: "FRAME",
    name: `${box.name} の左右の余白`,
    width: box.width + left + right,
    height: box.height,
    layoutMode: "VERTICAL",
    paddingLeft: left,
    paddingRight: right,
    layoutSizingHorizontal: "FILL",
    layoutSizingVertical: "HUG",
    children: [node],
  };
}
