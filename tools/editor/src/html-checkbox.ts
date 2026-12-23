// HTML 取り込み：チェックボックス（input type="checkbox"）を toggle の checkbox にする（html-import.ts の field から呼ぶ）。
// 前は「取り込めない」と知らせて飛ばし、ニュースレターの同意の箱が消えて、横の文字が箱の分だけ左へずれていた。
// 両 OS の toggle の checkbox は箱を自分で描き、残りの幅を取って箱の後ろに見出しを置く（仕様 13.1 節・13 節）。なので、
// 箱のすぐ右の文字（包む label の文字・隣の label）を toggle の label に移し、文字の見た目（色・大きさ・太さ・書体）を toggle に写す
// （文字を横に残すと、toggle が残りの幅を取って箱と文字が離れ、押せるのも箱だけで、読み上げに名前も付かない）。
// ページが描いた箱の地・枠線・大きさは写さない。React にも DOM にも触れない。

import type { FigmaNode } from "../../figma-plugin/src/figma-tree.ts";
import { becomeField, fieldLook } from "./html-field.ts";
import type { SnapshotBox } from "./html-snapshot-types.ts";
import { opacityOf } from "./html-style.ts";
import type { JsonObject } from "./json.ts";

/** これより小さい箱は見せる箱でない（自前の箱を疑似要素で描き、本物の input を 1px に縮めたもの）。 */
const MIN_SIDE = 4;
/** 木をたどる深さの上限。 */
const MAX_DEPTH = 512;

/**
 * 画面に見えている箱か。opacity 0・小さすぎる箱・窓の左の外へ出した箱は、ページが自前の箱を別に描いている
 * （本物の input を隠して label の疑似要素で描く）ので、取り込むと箱が 2 つになる。visibility hidden は呼ぶ側が先に落とす。
 */
export function shownCheckbox(box: SnapshotBox): boolean {
  if (box.width < MIN_SIDE || box.height < MIN_SIDE) return false;
  if (box.x + box.width <= 0) return false;
  return opacityOf(box.style) !== 0;
}

/** 見出しにする文字の葉（`#text`・リンクの無い `text`）。要素は子が 1 つだけの間たどる。入力欄・画像・リンクを含むものは見出しにしない（押すと開くリンクが消える）。 */
function labelLeaf(box: SnapshotBox, depth = 0): SnapshotBox | undefined {
  if (depth > MAX_DEPTH || box.field !== undefined || box.src !== undefined || box.href !== undefined) return undefined;
  if (box.kind === "#text" || box.kind === "text") {
    if ((box.text ?? "").trim() === "" || (box.runs ?? []).some((run) => run.href !== undefined)) return undefined;
    return box;
  }
  return box.children.length === 1 ? labelLeaf(box.children[0]!, depth + 1) : undefined;
}

/** チェックボックスのすぐ後ろの子が、箱の右にあって箱と縦に重なる文字なら、その葉。 */
function labelAfter(input: SnapshotBox, next: SnapshotBox | undefined): SnapshotBox | undefined {
  if (next === undefined || next.x < input.x + input.width - 1) return undefined;
  const middle = input.y + input.height / 2;
  if (middle < next.y - 1 || middle > next.y + next.height + 1) return undefined;
  return labelLeaf(next);
}

/**
 * 前処理：見えているチェックボックスのすぐ後ろの見出し（包む label の中の文字・隣の label）を、チェックボックスの `checkboxLabel` に移し、
 * 兄弟から外す。純粋な関数（変えた所だけ写す）。
 */
export function labelCheckboxes(box: SnapshotBox, depth = 0): SnapshotBox {
  if (depth > MAX_DEPTH || box.children.length === 0) return box;
  let changed = false;
  const children: SnapshotBox[] = [];
  for (let i = 0; i < box.children.length; i++) {
    const child = box.children[i]!;
    const label = child.field?.type === "checkbox" && shownCheckbox(child) ? labelAfter(child, box.children[i + 1]) : undefined;
    if (label !== undefined) {
      children.push({ ...child, checkboxLabel: label });
      i++;
      changed = true;
      continue;
    }
    const next = labelCheckboxes(child, depth + 1);
    if (next !== child) changed = true;
    children.push(next);
  }
  return changed ? { ...box, children } : box;
}

/** 取り込みの側から渡すもの（html-import.ts の Mapper）。 */
export interface CheckboxContext {
  state: JsonObject;
  fonts: Set<string>;
  registered: ReadonlySet<string>;
  later: (node: FigmaNode, change: (out: Record<string, unknown>) => void) => void;
  warn: (path: string[], message: string) => void;
}

/**
 * チェックボックスを toggle（variant: checkbox）にする。値は画面の state の `bind`（form.<名前>）に置き、初めの値は
 * HTML の checked の属性（読み取りが field.checked に入れる。取り込みはページの JS を動かさないので、ふつうは今の状態と同じ）。disabled は写す。
 */
export function checkboxNode(box: SnapshotBox, path: string[], bind: string, context: CheckboxContext): FigmaNode {
  const field = box.field ?? {};
  const form = (context.state.form ??= {}) as JsonObject;
  form[bind.slice("form.".length)] = field.checked !== undefined;
  const props: JsonObject = { bind, variant: "checkbox" };
  if (field.disabled !== undefined) props.disabled = true;
  const label = box.checkboxLabel;
  if (label !== undefined) Object.assign(props, { label: (label.text ?? "").replace(/\s+/g, " ").trim() }, fieldLook(label.style, context.fonts, context.registered));
  else context.warn(path, "チェックボックスの見出しが読めなかったので、箱だけにした（読み上げの名前が無い。toggle の label に書く）");
  // 送る値（value）を持つ箱は、HTML では選んだ値の並びになる。toggle は真偽なので知らせる。
  if (field.value !== undefined && field.value !== "on") context.warn(path, `チェックボックスの値（value="${field.value}"）は真偽にした（値の並びで受けるなら toggle() と setState で組み直す）`);
  // 大きさは決めない（両 OS の toggle が箱を描き、row の中では残りの幅を取る）。this.size を通すと箱の幅に固まる。
  const node: FigmaNode = { type: "FRAME", name: box.name, width: box.width, height: box.height, layoutSizingHorizontal: "HUG", layoutSizingVertical: "HUG", fills: [] };
  const opacity = opacityOf(box.style);
  if (opacity !== undefined) node.opacity = opacity;
  becomeField(node, "toggle", props, context.later);
  return node;
}
