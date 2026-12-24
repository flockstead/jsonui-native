import assert from "node:assert/strict";
import { test } from "node:test";
import type { Json } from "../src/json.ts";
import { hiddenOf } from "../src/hidden-visible.ts";
import { resolve } from "../src/sample.ts";
import { withDataSources } from "../src/sample-data.ts";
import { neverTogether, turnsWith, waitingTurn } from "../src/take-turns.ts";

const when = (condition: string): string => `\${${condition}}`;
const part = (condition: string | undefined): Json => ({ type: "text", ...(condition === undefined ? {} : { visible: when(condition) }) });
const scope = { state: null, data: withDataSources(undefined, { a: { source: "x" } }) ?? null };

test("一緒に真にならない条件だけを、入れ替わりとみなす", () => {
  for (const [a, b] of [
    ["data.a.value.x == null", "data.a.value.x != null"],
    ["isEmpty(data.a.value.items)", "length(data.a.value.items) > 0"],
    ["length(data.a.value.items) == 0", "!isEmpty(data.a.value.items)"],
    ["item.kind == 'video'", "item.kind == 'photo'"],
    ["item.sale && item.stock != false", "item.stock == false"],
    ["(item.a ? item.b : item.c) && !item.d", "item.d"],
    ["!(item.a || item.b)", "item.b"],
    ["item.x == null", "item.x == 'a'"],
  ] as const) assert.equal(neverTogether(when(a), when(b)), true, `${a} / ${b}`);
  for (const [a, b] of [
    ["item.a", "item.b"],
    ["item.a", "item.a"],
    ["item.a == 'x'", "item.b == 'y'"],
    ["item.a || item.b", "!item.a"],
    ["length(item.a) > 1", "isEmpty(item.b)"],
    ["length(item.a) > 0", "length(item.a) > 1"],
  ] as const) assert.equal(neverTogether(when(a), when(b)), false, `${a} / ${b}`);
  // 部分が多すぎる・読めない・式でないものは、一緒に出ることもあるとみなす。
  const started = performance.now();
  const pairs = Array.from({ length: 14 }, (_, i) => `(item.a${i} != item.b${i} || item.c${i})`).join(" && ");
  assert.equal(neverTogether(when(pairs), when(`!(${pairs})`)), false);
  let nested = "item.a0";
  for (let i = 1; i < 40; i++) nested = `(${nested} ? item.b${i} : item.c${i})`;
  neverTogether(when(nested), when("item.z"));
  assert.ok(performance.now() - started < 500);
  for (const bad of [undefined, null, true, "あ", "${", when("(("), "a${item.a}"] as (Json | undefined)[]) assert.equal(neverTogether(bad, when("!item.a")), false);
});

test("一緒に真にならないと言った 2 つは、どんな値でも一緒に真にならない（端末と同じ評価で総当たり）", () => {
  const values: Json[] = [null, true, false, 0, 1, "", "a", "1", [], [0], [0, 1], {}, { k: 1 }];
  const conditions = ["item.x", "!item.x", "item.x == null", "item.x != null", "item.x == 0", "item.x == '1'", "item.x == true", "item.x != true", "item.x == false", "isEmpty(item.x)", "!isEmpty(item.x)", ...["==", "!=", "<", "<=", ">", ">="].flatMap((op) => [0, 1].flatMap((n) => [`length(item.x) ${op} ${n}`, `!(length(item.x) ${op} ${n})`])), "(item.x ? item.y : !item.y)", "(item.x == null ? item.y : item.x)", "item.x && item.y", "!item.y"];
  const holds = (condition: string, x: Json, y: Json) => {
    const value = resolve(when(condition), { item: { x, y } });
    return value !== null && value !== undefined && value !== false;
  };
  let exclusive = 0;
  for (const a of conditions) {
    for (const b of conditions) {
      if (!neverTogether(when(a), when(b))) continue;
      exclusive++;
      for (const x of values) for (const y of [null, true, false]) assert.ok(!(holds(a, x, y) && holds(b, x, y)), `${a} / ${b} / ${JSON.stringify([x, y])}`);
    }
  }
  assert.ok(exclusive > 40, String(exclusive));
});

test("売り切れ・失敗の表示より、ふつうの表示を描く", () => {
  for (const name of ["soldOut", "isError", "disabled"]) {
    assert.deepEqual([...waitingTurn([part(`data.a.value.${name}`), part(`!data.a.value.${name}`)], scope)], [0], name);
    assert.deepEqual([...waitingTurn([part(`data.a.value.${name} == true`), part(`data.a.value.${name} != true`)], scope)], [0], name);
  }
  assert.deepEqual([...waitingTurn([part("data.a.value.state == 'error'"), part("data.a.value.state == 'ok'")], scope)], [0]);
});

test("隠している部品・何があっても出ない部品は、入れ替わる相手にしない", () => {
  const list = [{ type: "text", visible: hiddenOf(when("item.a")) }, part("item.b"), part("!item.b"), part("item.c && !item.c")];
  assert.deepEqual(list.map((_, i) => turnsWith(list, i)), [[], [2], [1], []]);
});

test("描くのは、ふつうのデータで出るもの。選んだ部品があればそれ", () => {
  // 選ぶ前・カートに入れる・売り切れ（見本の店の商品の画面と同じ形）。
  const unpicked = `(${[0, 1, 2].map((i) => `(length(data.a.value.options) > ${i} && state.o${i} == null && length(data.a.value.options[${i}].values) > 1)`).join(" || ")})`;
  const buttons = [part(unpicked), part(`data.a.value.available == true && !${unpicked}`), part(`!(data.a.value.available == true) && !${unpicked}`)];
  assert.deepEqual([...waitingTurn(buttons, scope)].sort(), [0, 2]);
  assert.deepEqual([...waitingTurn(buttons, scope, 2)].sort(), [0, 1]);
  assert.deepEqual(turnsWith(buttons, 1), [0, 2]);
  const list = [part("isEmpty(data.a.value.items)"), part("!isEmpty(data.a.value.items)"), part(undefined)];
  assert.deepEqual([...waitingTurn(list, scope)], [0]);
});

test("いつも出る部品・別々に決まる部品・データを待たない条件は隠さない", () => {
  assert.equal(waitingTurn([part(undefined), part("data.a.value.x")], scope).size, 0);
  assert.equal(waitingTurn([part("data.a.value.x"), part("data.a.value.y")], scope).size, 0);
  assert.equal(waitingTurn([part("state.tab == 'a'"), part("state.tab == 'b'")], scope).size, 0);
  assert.equal(waitingTurn([], scope).size, 0);
});
