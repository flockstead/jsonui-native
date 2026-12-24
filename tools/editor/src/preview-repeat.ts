// 見本の描画で、`row`・`column` に並べるもの（`children` か、`template` を項目の数だけ繰り返したもの。仕様 13 節「並びの繰り返し」）を決める。React に触らない。

import { type Json, type JsonObject } from "./json.ts";
import { resolve, type Scope } from "./sample.ts";
import { pendingValue, SAMPLE_ITEM } from "./sample-data.ts";
import { repeatsTemplate, type Path } from "./tree.ts";

/** 繰り返す項目の数の上限（コアの `SduiComponent.Row.MAX_ITEMS`）。 */
export const MAX_ITEMS = 100;

/** 並べる 1 つ。[locals] は項目の `item`・`index`（子なら null）、[copy] は 2 つ目からの項目（パスが同じなので、押せない写しにする）。 */
export type Arranged = { child: Json; step: Path[number]; locals: JsonObject | null; copy: boolean };

/** `template` を繰り返す `row`・`column` の項目の `item`・`index`。取得したデータの項目（まだ無い）は、見本の項目 3 つにする。 */
export function repeatedLocals(props: JsonObject, scope: Scope): JsonObject[] {
  const pending = pendingValue(props.items, scope) !== null;
  const items = pending ? [null, null, null] : resolve(props.items, scope);
  if (!Array.isArray(items)) return [];
  return items.slice(0, MAX_ITEMS).map((item, index) => ({ item, index, [SAMPLE_ITEM]: pending }) as JsonObject);
}

/** [node]（`row`・`column`）に並べるもの。 */
export function arrangedOf(node: JsonObject, props: JsonObject, scope: Scope): Arranged[] {
  if (!repeatsTemplate(node)) return (Array.isArray(node.children) ? node.children : []).map((child, index) => ({ child, step: { slot: "children", index }, locals: null, copy: false }));
  const shown = repeatedLocals(props, scope);
  // 選べる本物は、見えている最初の項目（無ければ先頭）。
  const template = node.template as JsonObject;
  const visible = (locals: JsonObject): boolean => {
    if (template.visible === undefined || locals[SAMPLE_ITEM] === true) return true;
    const value = resolve(template.visible, { ...scope, ...locals });
    return value !== null && value !== false;
  };
  const real = Math.max(0, shown.findIndex(visible));
  return shown.map((locals, index) => ({ child: template, step: { slot: "template" }, locals, copy: index !== real }));
}
