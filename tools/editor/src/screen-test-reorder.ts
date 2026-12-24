// 画面のテストの reorder の手順で、縦の list の行を指で動かしたときの結果（docs/spec/screen-tests.md）。
// 両実装の ScreenTestReorder（コアの SduiListReorder）と同じ。状態をたどる検査も同じものを使う。React に触れない。
import { valueAt } from "./array-functions.ts";
import { isObject, type Json, type JsonObject } from "./json.ts";
import { parseStatePath } from "./screen-doc.ts";
import { isSilentEvent } from "./screen-test-events.ts";

/** 描く項目の数の上限（コアの List.MAX_ITEMS）。 */
const MAX_ITEMS = 10_000;

/** 描画の判定と同じ厳密な比べ（0 と -0、正規等価な文字も区別する）。 */
function identical(a: Json, b: Json): boolean {
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => identical(v, b[i] as Json));
  if (isObject(a) && isObject(b)) {
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every((k) => Object.hasOwn(b, k) && identical(a[k] as Json, b[k] as Json));
  }
  return Object.is(a, b);
}

/** 行が動く（bind に value を書いてから、locals を足して onReorder を実行する）・元の場所で離した・動かせない（refused は文言用の訳）。 */
export type ScreenTestReorder = { readonly bind: string[]; readonly value: Json[]; readonly locals: JsonObject } | "unchanged" | { readonly refused: string };

/** type の部品（評価した props）の from 番の行を to 番へ動かしたときの結果。 */
export function screenTestReorder(type: string, props: JsonObject, from: number, to: number, state: Json): ScreenTestReorder {
  const raw = isObject(props.reorder) ? props.reorder.bind : undefined;
  const bind = typeof raw === "string" ? parseStatePath(raw) : null;
  if (type !== "list" || bind === null || isSilentEvent("onReorder", type, props)) return { refused: "行を並べ替えられる縦の list でない" };
  const items = Array.isArray(props.items) ? props.items.slice(0, MAX_ITEMS) : [];
  if (from >= items.length || to >= items.length) return { refused: `${items.length} 行で、${from} 番目か ${to} 番目が無い` };
  if (!identical(valueAt(state, bind) ?? null, items)) return { refused: "reorder の bind が items と同じ配列でない" };
  if (from === to) return "unchanged";
  const value = [...items];
  const [item] = value.splice(from, 1) as [Json];
  value.splice(to, 0, item);
  return { bind, value, locals: { item, index: to } };
}
