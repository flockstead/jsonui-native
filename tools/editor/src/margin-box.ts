// 余白だけの箱：地や枠のある部品（ボタン・入力欄）を画面の端から離すために、外側に置く column（placing.ts が作る）。
// 運営の人にはボタン 1 つに見えるので、消す・動かす・複製する・後ろに足すときは、箱と中の部品をひとまとまりで扱う。React に触れない。

import { componentName } from "./components.ts";
import { outermost } from "./group.ts";
import { withoutHeader } from "./hiding-header.ts";
import { withOwnBinds } from "./input-bind.ts";
import { isObject, type Json, type JsonObject } from "./json.ts";
import { duplicateAt, insertAt, nodeAt, nudge, removeAt, samePath, updateAt, type Drop, type Path } from "./tree.ts";

/** 余白を自分の内側に取る部品（地や枠があるもの・決まった大きさで描くもの。padding では端から離れないか、絵が縮む）。外側に余白だけの箱を置く。 */
export const BOXED: ReadonlySet<string> = new Set(["button", "textField", "toggle", "picker", "datePicker", "slider", "qrCode", "barcode"]);

/** 枠か塗りのある、角の丸いまとまり（テンプレのカードなど）。ボタンと同じく、余白は外側に取る。 */
export function isCard(node: Json | undefined): boolean {
  if (!isObject(node) || node.type !== "column" || !isObject(node.props)) return false;
  const { border, background, cornerRadius } = node.props;
  const set = (value: Json | undefined): boolean => value !== undefined && value !== null;
  return set(cornerRadius) && (set(border) || set(background));
}

/** 画面の端との間（左右）と、前後の部品との間（上下）。余白だけの箱に付ける。 */
export const EDGE: JsonObject = { horizontal: 16, vertical: 8 };

const BOX_PROPS: ReadonlySet<string> = new Set(["padding", "width", "height", "alignment"]);

/**
 * 余白だけの箱か（ボタン・入力欄・コードが 1 つだけ入り、余白と寄せ方のほかに何も決めていない column）。
 * 店のコンポーネント・カードは、人が作った枠に 1 つだけ入っていることも多いので、エディタが置いたままの形のときだけ箱とみなす。
 */
export function isMarginBox(node: Json | null): boolean {
  if (!isObject(node) || node.type !== "column" || !isObject(node.props) || !isObject(node.props.padding)) return false;
  if (!Array.isArray(node.children) || node.children.length !== 1) return false;
  const child = node.children[0];
  if (!isObject(child) || typeof child.type !== "string" || !Object.keys(node.props).every((key) => BOX_PROPS.has(key))) return false;
  if (BOXED.has(child.type)) return true;
  const { width, padding } = node.props;
  const placed = width === "fill" && isObject(padding) && Object.keys(padding).length === 2 && padding.horizontal === EDGE.horizontal && padding.vertical === EDGE.vertical;
  return placed && (componentName(child.type) !== null || isCard(child));
}

/** ひとまとまりで扱うときのパス。余白だけの箱の中の部品なら箱、ほかはそのまま。 */
export function unitPath(root: Json, path: Path): Path {
  // 根が箱のときは、箱ごと動かせないのでそのまま。
  if (path.length < 2) return path;
  const parent = path.slice(0, -1);
  // 一覧の 1 件の形（template）・読み込みの中身（content）など、部品が 1 つしか入らない所の箱は、消すと枠ごと無くなるので箱で扱わない。
  if (parent[parent.length - 1]?.index === undefined) return path;
  return isMarginBox(nodeAt(root, parent)) ? parent : path;
}

/** `unitPath` の逆。余白だけの箱なら中の部品、ほかはそのまま（動かした後に選ぶもの）。 */
export function innerPath(root: Json, path: Path): Path {
  return isMarginBox(nodeAt(root, path)) ? [...path, { slot: "children", index: 0 }] : path;
}

/** ボタンだけが入った余白の箱で、まだ動きが付いていないもの。タップはボタンが受けるので、箱に動きを付けても働かない。 */
export function isButtonMargin(node: Json | null): boolean {
  if (!isMarginBox(node)) return false;
  const { children, onTap } = node as JsonObject;
  const plain = onTap === undefined || onTap === null || (Array.isArray(onTap) && onTap.length === 0);
  return plain && isObject((children as Json[])[0]) && ((children as JsonObject[])[0] as JsonObject).type === "button";
}

/** タップしたときの動きを付ける部品。ボタンのまわりの余白の箱なら中のボタン、ほかはそのまま（箱にもう動きがあれば、直せるように箱）。 */
export function tapPath(root: Json, path: Path): Path {
  return isButtonMargin(nodeAt(root, path)) ? innerPath(root, path) : path;
}

/** 枠でまとめるときのパス。いくつも選んでいれば、余白だけの箱ごとまとめる（ボタンと文字は、箱の分だけ深さが違う）。 */
export function groupPaths(root: Json, paths: readonly Path[]): Path[] {
  return paths.length > 1 ? paths.map((path) => unitPath(root, path)) : [...paths];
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
 * いくつも複製して、いちばん後ろのもののすぐ後ろに、同じ順で並べる（余白だけの箱ごと）。
 * 別々の枠の中にあれば null（どこに並べるかが決まらない）。
 */
export function duplicateUnits(root: JsonObject, paths: readonly Path[], components: readonly Json[] = []): { root: JsonObject; paths: Path[] } | null {
  const units = outermost(root, paths.map((path) => unitPath(root, path)));
  const last = units[units.length - 1];
  const step = last?.[last.length - 1];
  if (last === undefined || step?.index === undefined) return null;
  const parent = last.slice(0, -1);
  if (!units.every((unit) => samePath(unit.slice(0, -1), parent) && unit[unit.length - 1]?.slot === step.slot)) return null;
  let next = root;
  const copies: Path[] = [];
  for (const [i, unit] of units.entries()) {
    const placed = insertAt(next, parent, step.slot, step.index + 1 + i, withOwnBinds(next, structuredClone(nodeAt(next, unit) as JsonObject), { inputsOnly: true, components }));
    if (placed === null) return null;
    next = placed.root;
    copies.push(innerPath(next, placed.path));
  }
  return { root: next, paths: copies };
}

/**
 * 消す（余白だけの箱ごと）。path は、消した後に選ぶ所: 同じ並びの次の部品（最後を消したら前の部品）、無ければ親。
 * 並びが残っているのに親を選ぶと、続けて消したときに、画面の中身を包む枠ごと全部消えてしまう。
 */
export function removeUnit(root: Json, path: Path): Edited {
  const unit = unitPath(root, path);
  // 隠れるヘッダーを消したら、本文のスクロールだけの画面に戻す。
  const outer = unit.slice(0, -1);
  const stack = unit.length > 0 && unit[unit.length - 1]?.index === 1 ? nodeAt(root, outer) : null;
  const plain = stack === null ? null : withoutHeader(stack as Json);
  if (plain !== null) {
    const unwrapped = updateAt(root, outer, () => plain);
    if (unwrapped !== null) return { root: unwrapped, path: outer };
  }
  const removed = removeAt(root, unit);
  if (removed === null) return null;
  const parent = unit.slice(0, -1);
  const step = unit[unit.length - 1];
  const siblings = nodeAt(removed.root, parent)?.children;
  if (step?.slot !== "children" || step.index === undefined || !Array.isArray(siblings) || siblings.length === 0) return { root: removed.root, path: parent };
  return { root: removed.root, path: [...parent, { slot: "children", index: Math.min(step.index, siblings.length - 1) }] };
}

/**
 * 消した部品のあった所。消した後は隣の部品が選ばれるので、代わりに置く部品を「選んでいる部品の中」に足すと、隣のまとまり（カウントダウンなど）の
 * 中に入ってしまう。並びが残っていないとき（親が選ばれる）は null。
 */
export function gapOf(before: Json, path: Path, removed: NonNullable<Edited>): NonNullable<Drop> | null {
  const unit = unitPath(before, path);
  const step = unit[unit.length - 1];
  if (step?.index === undefined || removed.path.length !== unit.length) return null;
  return { parent: unit.slice(0, -1), slot: step.slot, index: step.index };
}
