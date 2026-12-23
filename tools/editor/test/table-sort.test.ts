import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { Json } from "../src/json.ts";
import { nextTableSort, readTableSort, tableSortOrder } from "../src/table-sort.ts";

const table = JSON.parse(readFileSync(new URL("../../../schema/samples/table/sort.json", import.meta.url), "utf8")) as {
  order: Array<{ name: string; values: Json[]; descending: boolean; expect: number[] }>;
  read: Array<{ name: string; value?: Json; sortable: boolean[]; expect: Json; reported: boolean }>;
  next: Array<{ name: string; current: { column: number; descending: boolean } | null; column: number; expect: Json }>;
};

test("並べ替えの順・状態の読み方・次の状態が、端末と同じ表に合う", () => {
  for (const c of table.order) assert.deepEqual(tableSortOrder(c.values, c.descending), c.expect, c.name);
  for (const c of table.read) {
    const read = readTableSort(c.value, c.sortable);
    assert.deepEqual(read.sort, c.expect, c.name);
    assert.equal(read.reported, c.reported, c.name);
  }
  for (const c of table.next) assert.deepEqual(nextTableSort(c.current, c.column), c.expect, c.name);
  assert.ok(table.order.length > 0 && table.read.length > 0 && table.next.length > 0);
});
