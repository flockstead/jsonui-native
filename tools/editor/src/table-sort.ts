// 表（table）の並べ替え（仕様 13 節「表」の並べ替え）。端末の `JsonUITableSort` と同じ決め方で、同じ表
// `schema/samples/table/sort.json` で確かめる。エディタの見本の描画（TablePreview）が使う。React に触らない。
import { isObject, type Json } from "./json.ts";

/** 並べ替えの状態（`bind` の先の `{column, descending}`）。 */
export interface TableSort {
  column: number;
  descending: boolean;
}

/**
 * `bind` の先の値を読む。null・無い（まだ並べ替えていない）は sort が null で報告しない。`{column, descending}` で、
 * column が sortable の列の番号（整数）、descending が bool か null・無いなら並べ替える。ほかは sort が null で reported。
 */
export function readTableSort(value: Json | undefined, sortable: readonly boolean[]): { sort: TableSort | null; reported: boolean } {
  if (value === undefined || value === null) return { sort: null, reported: false };
  if (!isObject(value)) return { sort: null, reported: true };
  const column = value.column;
  if (typeof column !== "number" || !Number.isInteger(column) || column < 0 || column >= sortable.length || !sortable[column]) {
    return { sort: null, reported: true };
  }
  const descending = value.descending;
  if (descending === undefined || descending === null) return { sort: { column, descending: false }, reported: false };
  if (typeof descending !== "boolean") return { sort: null, reported: true };
  return { sort: { column, descending }, reported: false };
}

/** 見出しの column を押したあとに bind に書く値。同じ列なら向きを裏返し、ほかの列（並べ替えていないときを含む）なら小さい順。 */
export function nextTableSort(current: TableSort | null, column: number): TableSort {
  return { column, descending: current?.column === column ? !current.descending : false };
}

type SortKey = { number: number } | { text: number[] } | null;

/** 並べ替えのキー。数は数、文字と bool はコードポイントの並び、見た目付きのセルは text。空は null。 */
function sortKey(value: Json | undefined): SortKey {
  if (typeof value === "number") return { number: value };
  if (typeof value === "string") return value === "" ? null : { text: Array.from(value, (c) => c.codePointAt(0) ?? 0) };
  if (typeof value === "boolean") return { text: Array.from(value ? "true" : "false", (c) => c.codePointAt(0) ?? 0) };
  if (isObject(value)) return sortKey(value.text);
  return null;
}

function compareKeys(x: Exclude<SortKey, null>, y: Exclude<SortKey, null>): number {
  if ("number" in x && "number" in y) return x.number < y.number ? -1 : x.number > y.number ? 1 : 0;
  if ("number" in x) return -1;
  if ("number" in y) return 1;
  const a = x.text;
  const b = y.text;
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    if (a[i] !== b[i]) return (a[i] ?? 0) < (b[i] ?? 0) ? -1 : 1;
  }
  return a.length - b.length;
}

/**
 * 並べ替えた行の順（元の位置の並び）。values は行ごとの並べ替える列の値（JSON に書いたまま）。数は文字より前、空は向きによらず
 * 最後、同じ値は元の順のまま（安定）。大きい順は空でない値の順を逆にする。
 */
export function tableSortOrder(values: readonly (Json | undefined)[], descending: boolean): number[] {
  const keys = values.map(sortKey);
  return values
    .map((_, i) => i)
    .sort((a, b) => {
      const x = keys[a] ?? null;
      const y = keys[b] ?? null;
      if (x === null && y === null) return a - b;
      if (x === null) return 1;
      if (y === null) return -1;
      const c = descending ? compareKeys(y, x) : compareKeys(x, y);
      return c !== 0 ? c : a - b;
    });
}
