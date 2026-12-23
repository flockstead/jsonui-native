// 余白だけの箱：地や枠のある部品（ボタン・入力欄）を画面の端から離すために、外側に置く column（placing.ts が作る）。
// 運営の人にはボタン 1 つに見えるので、消す・動かす・複製する・後ろに足すときは、箱と中の部品をひとまとまりで扱う。React に触れない。

import { isObject, type Json, type JsonObject } from "./json.ts";
import { duplicateAt, nodeAt, nudge, removeAt, type Path } from "./tree.ts";

/** 余白を自分の内側に取る部品（地や枠があるもの・決まった大きさで描くもの。padding では端から離れないか、絵が縮む）。外側に余白だけの箱を置く。 */
export const BOXED: ReadonlySet<string> = new Set(["button", "textField", "toggle", "picker", "datePicker", "slider", "qrCode", "barcode"]);

const BOX_PROPS: ReadonlySet<string> = new Set(["padding", "width", "height", "alignment"]);

/** 余白だけの箱か（ボタン・入力欄・コードが 1 つだけ入り、余白と寄せ方のほかに何も決めていない column）。 */
export function isMarginBox(node: Json | null): boolean {
  if (!isObject(node) || node.type !== "column" || !isObject(node.props) || !isObject(node.props.padding)) return false;
  if (!Array.isArray(node.children) || node.children.length !== 1) return false;
  const child = node.children[0];
  return isObject(child) && typeof child.type === "string" && BOXED.has(child.type) && Object.keys(node.props).every((key) => BOX_PROPS.has(key));
}

/** ひとまとまりで扱うときのパス。余白だけの箱の中の部品なら箱、ほかはそのまま。 */
export function unitPath(root: Json, path: Path): Path {
  // 根が箱のときは、箱ごと動かせないのでそのまま。
  if (path.length < 2) return path;
  const parent = path.slice(0, -1);
  return isMarginBox(nodeAt(root, parent)) ? parent : path;
}

/** `unitPath` の逆。余白だけの箱なら中の部品、ほかはそのまま（動かした後に選ぶもの）。 */
export function innerPath(root: Json, path: Path): Path {
  return isMarginBox(nodeAt(root, path)) ? [...path, { slot: "children", index: 0 }] : path;
}

type Edited = { root: JsonObject; path: Path } | null;

/** 動かした・複製したもののうち、もとと同じ深さのもの（箱の中を選んでいたなら中）を選ぶ。 */
function selected(edited: Edited, path: Path, unit: Path): Edited {
  return edited === null || unit === path ? edited : { root: edited.root, path: innerPath(edited.root, edited.path) };
}

/** 1 つ前・後ろへ動かす（tree.ts の nudge を、余白だけの箱ごとにする）。 */
export function nudgeUnit(root: Json, path: Path, delta: -1 | 1): Edited {
  const unit = unitPath(root, path);
  return selected(nudge(root, unit, delta), path, unit);
}

/** 複製してすぐ後ろに置く（余白だけの箱ごと）。 */
export function duplicateUnit(root: Json, path: Path, components: readonly Json[] = []): Edited {
  const unit = unitPath(root, path);
  return selected(duplicateAt(root, unit, components), path, unit);
}

/**
 * 消す（余白だけの箱ごと）。path は、消した後に選ぶ所: 同じ並びの次の部品（最後を消したら前の部品）、無ければ親。
 * 並びが残っているのに親を選ぶと、続けて消したときに、画面の中身を包む枠ごと全部消えてしまう。
 */
export function removeUnit(root: Json, path: Path): Edited {
  const unit = unitPath(root, path);
  const removed = removeAt(root, unit);
  if (removed === null) return null;
  const parent = unit.slice(0, -1);
  const step = unit[unit.length - 1];
  const siblings = nodeAt(removed.root, parent)?.children;
  if (step?.slot !== "children" || step.index === undefined || !Array.isArray(siblings) || siblings.length === 0) return { root: removed.root, path: parent };
  return { root: removed.root, path: [...parent, { slot: "children", index: Math.min(step.index, siblings.length - 1) }] };
}
