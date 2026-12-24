import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { columnWidths, keepsOneLine } from "../src/table-widths.ts";

const table = (name: string): unknown => JSON.parse(readFileSync(new URL(`../../../schema/samples/table/${name}.json`, import.meta.url), "utf8"));

test("列の幅は、両 OS と同じ共有の表のとおり", () => {
  const { cases } = table("columns") as { cases: Array<{ name: string; natural: number[]; words?: Array<number | null>; fixed: Array<number | null>; available: number | null; expect: number[] }> };
  assert.ok(cases.some(({ words }) => words !== undefined));
  for (const { name, natural, words = [], fixed, available, expect } of cases) {
    const got = columnWidths(natural, words, fixed, available);
    assert.equal(got.length, expect.length, name);
    got.forEach((width, i) => assert.ok(Math.abs(width - (expect[i] ?? NaN)) < 0.001, `${name}: ${got.join()} ≠ ${expect.join()}`));
  }
});

test("途中で折り返さない語も、共有の表のとおり", () => {
  const { cases } = table("words") as { cases: Array<{ text: string; expect: boolean }> };
  assert.ok(cases.length > 0);
  for (const { text, expect } of cases) assert.equal(keepsOneLine(text), expect, JSON.stringify(text));
});
