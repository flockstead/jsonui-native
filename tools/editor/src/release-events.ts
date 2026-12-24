// 公開の前の検査のうち、その部品では走らないイベントを見つける純粋な関数。
//
// スキーマはイベントを ^on[A-Z] で受けるだけなので、名前が正しければ検査を通り、両 OS で黙って何もしない（報告もしない）。
// 綴り違いの名前は release-keys.ts が見る。ここで見るのは、名前は正しいが走らないもの。
// - 部品が違う: 枠を押せない部品（scroll・list・入力など。仕様 13 節）の `onTap`、textField でない部品の `onSubmit` など。
// - `submitLabel` の無い複数行の textField の `onSubmit`: 確定キーは改行を入れる（13.1 節）。
// - `bind` の無い pager・table と、`sortable` の列の無い table の `onChange`（14.3 節・13 節の表）、`bind` の無い table の `sortable`（見出しを押せない）。
//
// 空の列・null は書いていないのと同じ。式で書いた値は決められないので見ない。登録部品は自分で fire できるので見ない。React に触れない。

import capabilities from "../../../schema/capabilities.json" with { type: "json" };
import { isObject, type Json } from "./json.ts";
import { walkDocument } from "./release-types.ts";

export interface EventIssue {
  path: string;
  message: string;
}

/** 組み込みの部品の名前。ほかはアプリの登録部品。 */
export const BUILT_IN: ReadonlySet<string> = new Set(capabilities.components.map((c) => c.type));

/** 押せる部品（両実装の tapsByFrame と button）。 */
const PRESSABLE = ["button", "text", "image", "icon", "column", "row", "stack"] as const;
/** 触る操作を自分で受ける部品（囲む枠に書いても押せないので、そうは案内しない）。 */
const OWN_TOUCH: ReadonlySet<string> = new Set(["textField", "toggle", "picker", "datePicker", "calendar", "slider", "video", "map"]);
/** イベント → 走る部品。どの部品でも走るもの（onAppear・onDisappear・onExpire）は載せない。 */
export const EVENT_TYPES: ReadonlyMap<string, readonly string[]> = new Map<string, readonly string[]>([
  ["onTap", PRESSABLE],
  ["onLongPress", PRESSABLE],
  ["onChange", ["textField", "toggle", "picker", "datePicker", "calendar", "slider", "pager", "table", "panel"]],
  ["onSubmit", ["textField"]],
  ["onBlur", ["textField"]],
  ["onRefresh", ["list", "grid", "scroll"]],
  ["onEndReached", ["list", "grid"]],
  ["onStartReached", ["list", "grid"]],
  ["onReorder", ["list"]],
  ["onDismiss", ["panel"]],
  ["onLink", ["text", "markdown", "html"]],
  ["onPinTap", ["map"]],
  ["onRowTap", ["table"]],
  ["onSwipeLeft", ["swipeCards"]],
  ["onSwipeRight", ["swipeCards"]],
]);

/** アクションが 1 つでも書いてあるか（空の列・null は書いていないのと同じ）。 */
function written(value: Json | undefined): boolean {
  if (value === undefined || value === null) return false;
  if (isObject(value) && value.type === undefined && (value.do !== undefined || value.finally !== undefined)) return written(value.do) || written(value.finally);
  return !Array.isArray(value) || value.length > 0;
}

const missing = (value: Json | undefined): boolean => value === undefined || value === null;

/** 2 以上の行数を書いているか（式は決められないので false）。 */
const severalRows = (value: Json | undefined): boolean => typeof value === "number" && value >= 2;

/** リンクの部分が無いと決まっている text か（spans の link も format も無い。式で書いたものは決められないので false）。 */
function neverLinks(props: Readonly<Record<string, Json>>): boolean {
  if (!missing(props.format)) return false;
  if (missing(props.spans)) return true;
  return Array.isArray(props.spans) && props.spans.every((span) => isObject(span) && missing(span.link));
}

/** 見出しを押せないと決まっている列か（式で書いた列・sortable は決められないので false。文字の列は見出しだけ）。 */
const neverSorts = (column: Json): boolean => typeof column === "string" ? !column.includes("${") : !isObject(column) || missing(column.sortable) || column.sortable === false;

/** 画面ドキュメント（か骨格・部品の束）の中の、走らないイベントを返す。 */
export function checkEvents(document: Json): EventIssue[] {
  const issues: EventIssue[] = [];
  walkDocument(document, {
    node: (node, path) => {
      const type = node.type as string;
      if (!BUILT_IN.has(type)) return;
      for (const [event, types] of EVENT_TYPES) {
        if (!written(node[event]) || types.includes(type)) continue;
        const pressing = event === "onTap" || event === "onLongPress";
        const hint = pressing ? (OWN_TOUCH.has(type) ? `${type} は自分で触る操作を受ける` : "押せるのは button・text・image・icon・column・row・stack。中の部品か、囲む stack に書く") : `走るのは ${types.join("・")} だけ`;
        issues.push({ path: `${path}/${event}`, message: `${type} の ${event} は走らない（${hint}）` });
      }
      const props = isObject(node.props) ? node.props : {};
      if (type === "text" && written(node.onLink) && neverLinks(props)) {
        issues.push({ path: `${path}/onLink`, message: "リンクの無い text の onLink は走らない（spans の link か format: markdown で書く。文字全体を押すなら onTap）" });
      }
      if (type === "textField" && written(node.onSubmit) && (missing(props.secure) || props.secure === false) && missing(props.submitLabel) && (severalRows(props.minRows) || severalRows(props.maxRows))) {
        issues.push({ path: `${path}/onSubmit`, message: "複数行の textField の onSubmit は、submitLabel を書かないと走らない（確定キーは改行を入れる。send などを書く）" });
      }
      if ((type === "pager" || type === "table") && written(node.onChange) && missing(props.bind)) {
        issues.push({ path: `${path}/onChange`, message: `bind の無い ${type} の onChange は走らない（props.bind に書き込む先の state を書く）` });
      }
      if (type === "list" && written(node.onReorder) && missing(props.reorder)) {
        issues.push({ path: `${path}/onReorder`, message: "reorder の無い list の onReorder は走らない（props.reorder.bind に items と同じ配列の state を書く）" });
      }
      if (type === "table" && written(node.onChange) && !missing(props.bind) && Array.isArray(props.columns) && props.columns.every(neverSorts)) {
        issues.push({ path: `${path}/onChange`, message: "sortable の列が無い table の onChange は走らない（並べ替えたときに走る。押せるようにする列に sortable: true を書く）" });
      }
      if (type === "table" && missing(props.bind) && Array.isArray(props.columns)) {
        props.columns.forEach((column, index) => {
          if (!isObject(column) || column.sortable !== true) return;
          issues.push({ path: `${path}/props/columns/${index}/sortable`, message: "bind の無い table の sortable は効かない（見出しを押せない。props.bind に並べ替えを持つ state を書く）" });
        });
      }
    },
  });
  return issues;
}
