// 部品を画面の上で放したとき、どこに入れるか（Figma のように、画面のどこに落としてもいちばん近い所へ入れる）。
// 指している所を含むいちばん内側の並べる枠を選び、その中の並びで、指している所の前後で位置を決める。
// 部品の上かどうか・真ん中かどうかは問わない（決まった枠の中にしか落とせない、を無くす）。
// 画面の表示から測った四角（画面の座標）を受け取るだけで、DOM・React に触れない（Node のテストで確かめる）。

import { isObject, type Json } from "./json.ts";
import { isMarginBox } from "./margin-box.ts";
import { canInsert, hasChildren, isInside, nodeAt, type Drop, type Path } from "./tree.ts";

export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** 表示の上の部品 1 つ（パスと四角）。 */
export interface PartBox {
  path: Path;
  rect: Rect;
}

/** 置く場所の印（指す部品と辺。inside は空の枠の中）。dnd.ts の DropHint と同じ形。 */
export interface NearestHint {
  path: Path;
  edge: "top" | "bottom" | "left" | "right" | "inside";
}

/**
 * 入れ子の枠の縁から内側へこの幅（px）までは、その枠でなく外の枠に入れる（枠のすぐ前後に置けるように。Figma と同じ）。
 * 枠が小さくて縁しか無いときは、半分まで。
 */
export const EDGE = 8;

function contains(rect: Rect, x: number, y: number, inset: number): boolean {
  const dx = Math.min(inset, (rect.right - rect.left) / 2);
  const dy = Math.min(inset, (rect.bottom - rect.top) / 2);
  return x > rect.left + dx && x < rect.right - dx && y > rect.top + dy && y < rect.bottom - dy;
}

/** 子を並べる向き（row・marquee・横の scroll は横、stack は重ねるので向きなし、ほかは縦）。 */
function axisOf(node: { type: string; props?: Json }): "x" | "y" | null {
  if (node.type === "row" || node.type === "marquee") return "x";
  if (node.type === "stack") return null;
  if (node.type === "scroll" && typeof node.props === "object" && node.props !== null && !Array.isArray(node.props) && node.props.axis === "horizontal") return "x";
  return "y";
}

/** 見た目も動きも付いていない、並べるだけの縦の枠に付く設定。 */
const PLAIN_PROPS: ReadonlySet<string> = new Set(["spacing", "padding", "width", "alignment"]);

/**
 * 縦のスクロール [path] の中身が、並べるだけの縦の枠 1 つなら、その枠（新しい画面の形）。違えば null。
 * 枠の下の空いた所に落とした部品を枠の外に置くと、枠の中の部品とあいだの幅がそろわず、押して足したときとも違う形になる。
 */
function onlyColumn(root: Json, path: Path): Path | null {
  const node = nodeAt(root, path);
  if (node?.type !== "scroll" || axisOf(node) !== "y" || !Array.isArray(node.children) || node.children.length !== 1) return null;
  const inner = [...path, { slot: "children", index: 0 } as const];
  const column = nodeAt(root, inner);
  if (column?.type !== "column" || !Object.keys(column).every((key) => key === "type" || key === "id" || key === "props" || key === "children")) return null;
  return Object.keys(isObject(column.props) ? column.props : {}).every((key) => PLAIN_PROPS.has(key)) ? inner : null;
}

/**
 * 画面の座標 (x, y) で放したときの置き場所。moving は動かしている部品（自分の中には入れない）。
 * 入れられる枠が 1 つも無ければ null。
 */
export function nearestDrop(root: Json, boxes: readonly PartBox[], x: number, y: number, moving: Path | null = null): { target: Exclude<Drop, null>; hint: NearestHint } | null {
  const usable = (path: Path) => canInsert(root, path, "children") && !(path.length > 0 && isMarginBox(nodeAt(root, path))) && (moving === null || !isInside(path, moving));
  // 余白だけの箱（margin-box.ts）には入れない。ボタンの上で放したら、その前か後ろに置く。
  // 指している所を含む、いちばん内側の並べる枠。無ければ根（画面の余白に落としたとき）。
  let parent: Path | null = null;
  for (const box of boxes) {
    if (!contains(box.rect, x, y, box.path.length === 0 ? 0 : EDGE) || !usable(box.path)) continue;
    if (parent === null || box.path.length > parent.length) parent = box.path;
  }
  if (parent === null) {
    if (!usable([])) return null;
    parent = [];
  }
  const column = onlyColumn(root, parent);
  if (column !== null && usable(column)) parent = column;
  const node = nodeAt(root, parent);
  if (node === null || !hasChildren(node.type)) return null;
  const depth = parent.length;
  const owner = parent;
  const children = boxes
    .filter((box) => box.path.length === depth + 1 && owner.every((step, i) => step.slot === box.path[i]?.slot && step.index === box.path[i]?.index))
    .filter((box) => box.path[depth]?.slot === "children" && box.path[depth]?.index !== undefined)
    .sort((a, b) => (a.path[depth]?.index ?? 0) - (b.path[depth]?.index ?? 0));
  const length = Array.isArray(node.children) ? node.children.length : 0;
  const axis = axisOf(node);
  const last = children[children.length - 1];
  if (children.length === 0 || axis === null || last === undefined) {
    return { target: { parent, slot: "children", index: length }, hint: { path: parent, edge: "inside" } };
  }
  const at = axis === "x" ? x : y;
  const center = (rect: Rect) => (axis === "x" ? (rect.left + rect.right) / 2 : (rect.top + rect.bottom) / 2);
  const next = children.find((box) => at < center(box.rect));
  if (next === undefined) {
    const index = (last.path[depth]?.index ?? length - 1) + 1;
    return { target: { parent, slot: "children", index }, hint: { path: last.path, edge: axis === "x" ? "right" : "bottom" } };
  }
  return { target: { parent, slot: "children", index: next.path[depth]?.index ?? 0 }, hint: { path: next.path, edge: axis === "x" ? "left" : "top" } };
}
