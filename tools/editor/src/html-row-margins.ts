// HTML の取り込み（#343）の、横並びの子の margin が作るすき間（純粋な関数）。
// 横並びの間隔はいちばん多いすき間 1 つ（gapOf）なので、1 つの子にだけ付いた大きな margin（`margin-right: 182px` で検索ボタンを左に、
// 残りのボタンを右に置くヘッダー）が消え、子がくっついて並んでいた。

import type { FigmaNode } from "../../figma-plugin/src/figma-tree.ts";
import type { SnapshotBox } from "./html-snapshot-types.ts";
import { px } from "./html-style.ts";

/** 丸めの許し（px）。 */
const EPSILON = 1.5;

/**
 * 横に並ぶ子（左から順）の、間隔 `spacing` を超える分のすき間のうち、前の子の margin-right と次の子の margin-left（正のものだけ）で
 * 説明できるもの。i 番目は子 i と子 i+1 の間に足す幅（無ければ 0）。子が SnapshotBox でない（まとめた列）所は 0。
 */
export function marginGaps(cells: ReadonlyArray<{ box: { x: number; width: number } | SnapshotBox }>, spacing: number): number[] {
  const out: number[] = [];
  for (let i = 1; i < cells.length; i++) {
    const prev = cells[i - 1]!.box;
    const next = cells[i]!.box;
    const extra = Math.round(next.x - (prev.x + prev.width)) - spacing;
    const margin = ("style" in prev ? Math.max(0, px(prev.style["margin-right"]) ?? 0) : 0) + ("style" in next ? Math.max(0, px(next.style["margin-left"]) ?? 0) : 0);
    out.push(extra > 2 && margin > 2 && Math.abs(extra - margin) <= EPSILON ? extra : 0);
  }
  return out;
}

/**
 * margin のすき間の枠のうち残りを取る空きは、同じ横並びにほかに残りを取る子があれば外す。auto の margin（読み取りでは使った px）で端へ押しやった
 * 矢印などは、残りを取る子が空きを埋めているので、すき間も残りを取ると空きを分け合って子が縮む。
 */
export function dropFilledGaps(node: FigmaNode, gaps: ReadonlySet<FigmaNode>): void {
  const children = node.children ?? [];
  if (node.layoutMode === "HORIZONTAL" && children.some((child) => gaps.has(child))) {
    const filled = children.some((child) => !gaps.has(child) && child.layoutSizingHorizontal === "FILL");
    node.children = filled ? children.filter((child) => !gaps.has(child) || child.layoutSizingHorizontal !== "FILL") : children;
  }
  for (const child of node.children ?? []) dropFilledGaps(child, gaps);
}
