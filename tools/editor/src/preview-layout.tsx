// 画面の簡易表示（ScreenPreview.tsx）の並べ方の判定（column・row・stack の中の伸び・詰め、scroll の中の大きさ）。1 ファイル 1,000 行の決まりのために分けた。

import { cloneElement, type CSSProperties, type ReactElement } from "react";
import { isObject, type Json, type JsonObject } from "./json.ts";
import { MAX_SCAN_DEPTH } from "./board.ts";
import { px, ratioOf, ratioSizesHeight } from "./preview-style.ts";

/**
 * 外側の `scroll` がスクロールさせていて、大きさの上限が無い向き（13 節）。その向きでは `fill`・`spacer`・`scroll` が
 * 残りを分け合わず、中身の大きさを取る（縦の `scroll` の中の `column` に置いた横の `scroll` は中身の高さ）。
 * 固定の大きさを持つ部品の中では、その向きの上限が戻る。
 */
export type Unbounded = { vertical: boolean; horizontal: boolean };

export function propsOf(node: JsonObject): JsonObject {
  return isObject(node.props) ? node.props : {};
}

export function childrenOf(node: JsonObject): Json[] {
  return Array.isArray(node.children) ? node.children : [];
}

/**
 * 上限の無い向きでは、残りを分け合う指定（`flex: 1 1 0`）を中身の大きさに戻す（13 節の `spacer`・`scroll`）。
 * 親が並べる向き（`axis`）が、その向きのときだけ効く（ルート・`stack`・`scroll` の直下は null）。
 */
export function withinScroll(element: ReactElement, value: Json | undefined, axis: Axis, unbounded: Unbounded): ReactElement {
  const style = (element.props as { style?: CSSProperties }).style ?? {};
  const vertical = unbounded.vertical && axis !== "row";
  const horizontal = unbounded.horizontal && axis !== "column";
  if (!vertical && !horizontal) return element;
  // 中身より縮めない（並べた先は外側の scroll がはみ出させる）。親いっぱい（100%）も、上限の無い向きでは中身の大きさに戻す。
  const next: CSSProperties = { ...style, flexShrink: 0 };
  if (vertical && style.height === "100%") next.height = undefined;
  if (horizontal && style.width === "100%") next.width = undefined;
  if (style.flex === "1 1 0") {
    // spacer は minLength だけを取る（13 節）。fill に付いた minHeight・minWidth の 0 も外す（中身の大きさが下限になる）。
    const spacer = isObject(value) && value.type === "spacer";
    Object.assign(next, { flex: "0 0 auto" }, vertical ? { minHeight: spacer ? style.minHeight : undefined } : { minWidth: spacer ? style.minWidth : undefined });
  }
  return cloneElement(element as ReactElement<{ style?: CSSProperties }>, { style: next });
}

/**
 * 並べる向き（主軸）で、子を親の枠に合わせて縮めない（13 節。主軸では先頭から置き、末尾の側にはみ出す。固定の大きさも縮めない）。
 * CSS の flex は既定で子を縮め、`overflow: hidden`（角丸など）の子は中身より小さくまで潰れるので、縮まないようにする。
 * `column` の中は、残りを分け合う子（`fill` など）のほかは縮めない。`row` の中は、固定の幅の子だけ縮めない
 * （大きさの指定の無い文字などは、横の取り分に合わせて折り返す）。
 */
export function keepMainSize(element: ReactElement, value: Json | undefined, axis: Axis): ReactElement {
  if (axis === null || !isObject(value)) return element;
  const style = (element.props as { style?: CSSProperties }).style ?? {};
  if (style.flexShrink !== undefined || style.flex === "1 1 0") return element;
  const props = propsOf(value);
  const keep = axis === "column" ? props.height !== "fill" : px(props.width) !== undefined;
  return keep ? cloneElement(element as ReactElement<{ style?: CSSProperties }>, { style: { ...style, flexShrink: 0 } }) : element;
}

/**
 * 幅が親に従う子（`width: fill`・`list` など）を、`row` の直接の子の幅の無い `column` の中で、ほかの子の幅に合わせる（13 節の
 * 「交わる向きをほかの子に合わせる子」）。CSS の 100% は中身の幅で column を押し広げる（長い文字・画像）が、端末ではこの子は
 * column の幅を決めず、ほかの子の幅の最大（無ければ 0）になる。幅を 0 にして中身の幅に数えさせず、最小の幅 100% で column いっぱいに戻す
 * （割合の最小の幅は、column の中身の幅を測るときは 0 として扱われる）。
 */
export function followWidth(element: ReactElement): ReactElement {
  const style = (element.props as { style?: CSSProperties }).style ?? {};
  return cloneElement(element as ReactElement<{ style?: CSSProperties }>, { style: { ...style, width: 0, minWidth: "100%", maxWidth: undefined } });
}

/** `row` の直接の子の幅の無い `column` の中で、幅を決めずにほかの子に合わせる子か（13 節）。 */
export function followsWidth(child: Json): boolean {
  if (!isObject(child) || typeof child.type !== "string") return false;
  const props = propsOf(child);
  if (props.aspectRatio !== undefined && props.aspectRatio !== null) return false;
  if (px(props.maxWidth) !== undefined) return false;
  if (props.width === "fill") return true;
  if (props.width !== undefined && props.width !== null) return false;
  return ["scroll", "list", "grid", "pager", "swipeCards"].includes(child.type);
}

/**
 * 子から見た上限の無い向き。`scroll` はその向きを足し、固定の長さを持つ部品はその向きの上限を戻す。
 * `row` の直接の子で `height` が `fill` のもの（13 節の「交わる向きをほかの子に合わせる子」）は、高さがほかの子の高さの最大ちょうどに
 * 決まるので、縦の `scroll` の中でも縦の上限を戻す（中の `fill` が残りを取る）。`aspectRatio` の枠は両方の向きの上限を戻す。
 */
export function childUnbounded(value: Json | undefined, unbounded: Unbounded, axis: Axis = null): Unbounded {
  if (!isObject(value)) return unbounded;
  const props = propsOf(value);
  const scroll = value.type === "scroll" ? (props.axis === "horizontal" ? "horizontal" : "vertical") : null;
  const follows = axis === "row" && props.height === "fill" && px(props.maxHeight) === undefined;
  const ratio = ratioOf(props) !== undefined;
  const vertical = (unbounded.vertical && px(props.height) === undefined && px(props.maxHeight) === undefined && !follows && !ratio) || scroll === "vertical";
  const horizontal = (unbounded.horizontal && px(props.width) === undefined && px(props.maxWidth) === undefined && !ratio) || scroll === "horizontal";
  return vertical === unbounded.vertical && horizontal === unbounded.horizontal ? unbounded : { vertical, horizontal };
}

/** 親が並べる向き（`column` は縦、`row` は横、それ以外は null）。広がる部品の大きさの取り方を決める。 */
export type Axis = "column" | "row" | null;

/** 親の残りを分け合う（主軸）・交わる向きに広がる部品の CSS。 */
export function grow(axis: Axis, props: JsonObject): CSSProperties {
  // 主軸に固定の大きさがあれば、残りを分け合わずにその大きさを取る（13 節）。
  const fixed = axis === "row" ? px(props.width) : axis === "column" ? px(props.height) : undefined;
  return axis === null || fixed !== undefined ? { width: props.width === undefined ? "100%" : undefined } : axis === "row" ? { flex: "1 1 0", minWidth: 0 } : { alignSelf: "stretch" };
}

/**
 * `fill`（親いっぱい）を、親の並べる向きに合わせて CSS にする。交わる向きに上限があれば `stretch` にせず、上限より広い親の中での
 * 置き場所を親の揃えに任せる（`stretch` は大きさが上限で止まると先頭に寄る）。
 */
export function fill(axis: Axis, props: JsonObject): CSSProperties {
  const out: CSSProperties = {};
  if (props.width === "fill") Object.assign(out, axis === "row" ? { flex: "1 1 0", minWidth: 0, width: undefined } : { ...(px(props.maxWidth) === undefined ? { alignSelf: "stretch" } : {}), width: "100%" });
  if (props.height === "fill") Object.assign(out, axis === "column" ? { flex: "1 1 0", minHeight: 0, height: undefined } : { ...(px(props.maxHeight) === undefined ? { alignSelf: "stretch" } : {}), height: "100%" });
  return out;
}

/**
 * 並べる向き `axis` の残りを分け合う子か（13 節。主軸に固定の大きさがあれば分け合わない）。
 * 同じ向きの `column`・`row` で、中に残りを分け合う子があるものも数える（外側も広がらないと、内側が 0 に潰れる）。
 */
function sharesRemainder(child: Json, axis: "column" | "row", depth = 0): boolean {
  if (!isObject(child) || typeof child.type !== "string" || depth > MAX_SCAN_DEPTH) return false;
  const through = sizedBySlot(child);
  if (through !== null) return sharesRemainder(through, axis, depth + 1);
  const props = propsOf(child);
  const main = axis === "row" ? props.width : props.height;
  if (px(main) !== undefined) return false;
  if (main === "fill") return true;
  // aspectRatio のある pager は、column の中では幅と比で高さが決まる（14.3 節）。
  if (child.type === "pager" && axis === "column" && ratioSizesHeight(props)) return false;
  if (["spacer", "list", "grid", "pager", "swipeCards"].includes(child.type)) return true;
  // 交わる向きの scroll（column の中の横・row の中の縦）は、中身の大きさを取る（13 節）。
  if (child.type === "scroll") return (props.axis === "horizontal") === (axis === "row");
  // firstFit は、どれを出すかが測るまで決まらないので、広がる候補があれば広がるものとみなす。
  if ((child.type === axis || child.type === "firstFit") && main === undefined) return childrenOf(child).some((grandchild) => sharesRemainder(grandchild, axis, depth + 1));
  return axis === "row" && widensAlong(child);
}

/** 自分の枠を持たせる `async` のスタイル（14.2 節。どれかがあれば中身は `async` の枠の中で大きさを決める）。 */
const ASYNC_FRAME_PROPS = ["width", "height", "minWidth", "maxWidth", "minHeight", "maxHeight", "aspectRatio", "padding", "ignoresSafeArea"] as const;

/**
 * 自分の枠を持たない `async`（14.2 節。大きさのスタイルが無い）なら、大きさを決めるスロットの中身（`content`。見本の描画は
 * 取得した後の見た目を描くので content で決める）。中身は `async` の親の並びに直接置いたものとして大きさを決める。それ以外は null。
 */
export function sizedBySlot(node: Json, slot: "content" | "loading" | "error" = "content"): Json | null {
  if (!isObject(node) || node.type !== "async") return null;
  const props = propsOf(node);
  if (ASYNC_FRAME_PROPS.some((key) => props[key] !== undefined && props[key] !== null)) return null;
  const inner = node[slot];
  return inner === undefined || inner === null ? null : inner;
}

/**
 * 枠を持たない `async` の外の箱に、中身（スロット）の大きさの決まりを写す。親の並びの向き `axis` で、中身が残りを分け合うなら
 * 箱も分け合い、交わる向きに広がるなら箱も広がる（箱が中身の大きさで縮むと、中の `fill` が 0 につぶれる）。並べる向きに上限が
 * 無い（`unbounded`）なら分け合わない。
 */
export function slotFrame(slotNode: Json, axis: Axis, unbounded: Unbounded = { vertical: false, horizontal: false }): CSSProperties {
  // 並びの外（画面の body・部品の根など）。中身が縦の残りを取るなら（scroll・height: fill）、箱も置き場の高さいっぱいにする
  // （箱が中身の大きさで縮むと、中の scroll の高さが 0 につぶれて何も描かれない）。
  if (axis === null) return sharesRemainder(slotNode, "column") ? { alignSelf: "stretch", height: "100%" } : {};
  const out: CSSProperties = {};
  // 上限の無い向き（縦の scroll の中の column など）では、残りを分け合わずに中身の大きさを取る（withinScroll と同じ）。
  const free = axis === "column" ? unbounded.vertical : unbounded.horizontal;
  if (!free && sharesRemainder(slotNode, axis)) Object.assign(out, axis === "column" ? { flex: "1 1 0", minHeight: 0 } : { flex: "1 1 0", minWidth: 0 });
  if (wantsCross(slotNode, axis, 0)) Object.assign(out, axis === "column" ? { alignSelf: "stretch", width: "100%" } : { alignSelf: "stretch" });
  return out;
}

/** `row` の中で残りを分け合い、`column` の中で横いっぱいに広がる部品（区切り線・流れる帯・バーの進み具合・入力系）。 */
function widensAlong(child: JsonObject): boolean {
  if (child.type === "progress") return propsOf(child).shape !== "circle";
  if (child.type === "skeleton") return propsOf(child).shape !== "circle";
  return typeof child.type === "string" && ["divider", "marquee", "textField", "toggle", "picker", "datePicker", "calendar", "slider"].includes(child.type);
}

/**
 * 残りを分け合う子を持つ `column`・`row` は、主軸で親が渡せる大きさまで広がる（SwiftUI の Spacer・Compose の weight と同じ）。
 * 主軸に大きさの指定があれば、その指定に従う。
 */
export function expands(type: "column" | "row", props: JsonObject, children: Json[], axis: Axis): CSSProperties {
  return { ...expandsCross(type, props, children, axis), ...expandsMain(type, props, children, axis) };
}

/**
 * firstFit が `child` を出したときの、箱の広がり方（13 節）。`child` は、測る向きと交わる向きに並べる `line` に 1 つだけ置いたのと同じ
 * なので、その `line` と同じに広がる。`child` が、並べる子に合わせて広がる `column`・`row` なら、箱もその向きに広がる。
 */
export function fitFrame(line: "column" | "row", props: JsonObject, child: Json, axis: Axis): CSSProperties {
  const out = expands(line, props, [child], axis);
  if (!isObject(child) || (child.type !== "row" && child.type !== "column") || child.type === line) return out;
  const wide = expands(child.type, propsOf(child), childrenOf(child), line).alignSelf === "stretch";
  const size = line === "column" ? props.width : props.height;
  if (!wide || (size !== undefined && size !== null)) return out;
  return { ...out, ...(axis === null || axis === line ? { alignSelf: "stretch" } : { flex: "1 1 0", ...(line === "column" ? { minWidth: 0 } : { minHeight: 0 }) }) };
}

/** 交わる向き（`column` の横・`row` の縦）いっぱいに広がる子か（`fill`・スクロールする部品・`column` の中の入力系と区切り線）。 */
function wantsCross(child: Json, type: "column" | "row", depth: number): boolean {
  if (!isObject(child) || typeof child.type !== "string" || depth > MAX_SCAN_DEPTH) return false;
  const through = sizedBySlot(child);
  if (through !== null) return wantsCross(through, type, depth + 1);
  const props = propsOf(child);
  const cross = type === "column" ? props.width : props.height;
  if (cross === "fill") return true;
  if (cross !== undefined && cross !== null) return false;
  if (["scroll", "list", "grid", "pager", "swipeCards"].includes(child.type)) return true;
  if (type === "column" && widensAlong(child)) return true;
  return (child.type === type || child.type === "firstFit") && childrenOf(child).some((grandchild) => wantsCross(grandchild, type, depth + 1));
}

/**
 * 交わる向きいっぱいに広がる子を持つ `column`（親が column・ルート）・`row`（親が row）は、その向きに親いっぱいまで広がる
 * （SwiftUI の ScrollView・Divider は渡された幅を取るので、外側の VStack も広がる）。
 */
function expandsCross(type: "column" | "row", props: JsonObject, children: Json[], axis: Axis): CSSProperties {
  const cross = type === "column" ? props.width : props.height;
  if (cross !== undefined && cross !== null) return {};
  if ((type === "column" && axis === "row") || (type === "row" && axis !== "row")) return {};
  return children.some((child) => wantsCross(child, type, 1)) ? { alignSelf: "stretch" } : {};
}

function expandsMain(type: "column" | "row", props: JsonObject, children: Json[], axis: Axis): CSSProperties {
  const main = type === "row" ? props.width : props.height;
  if (main !== undefined && main !== null) return {};
  if (!children.some((child) => sharesRemainder(child, type, 1))) return {};
  // 親が row なら残りを取る。親が column・ルートなら横に伸ばす。
  if (type === "row") return axis === "row" ? { flex: "1 1 0", minWidth: 0 } : { alignSelf: "stretch" };
  // 親が row なら縦に伸ばす。親が column・ルート（縦に並べる安全な領域）なら残りを取る。
  return axis === "row" ? { alignSelf: "stretch" } : { flex: "1 1 0", minHeight: 0 };
}

/** `stack` の升目の中で、`fill`・横に広がる部品の升目を枠いっぱいに伸ばす（升目が中身の大きさに縮まないように）。 */
export function stackCell(child: Json): CSSProperties {
  if (!isObject(child) || typeof child.type !== "string") return {};
  const props = propsOf(child);
  const wide = props.width === "fill" || (props.width === undefined && (widensAlong(child) || ["scroll", "list", "grid", "pager", "swipeCards"].includes(child.type)));
  const tall = props.height === "fill" || (props.height === undefined && ["scroll", "list", "grid", "pager", "swipeCards"].includes(child.type));
  return { ...(wide && px(props.maxWidth) === undefined ? { justifySelf: "stretch" } : {}), ...(tall && px(props.maxHeight) === undefined ? { alignSelf: "stretch" } : {}) };
}
