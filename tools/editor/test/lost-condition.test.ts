import assert from "node:assert/strict";
import { test } from "node:test";
import type { Json } from "../src/json.ts";
import { dataNames, hiddenByLostData, onlyPeriod, readsLostData } from "../src/lost-condition.ts";

test("画面と部品に書いた data の名前を集め、無いものを読む条件だけを見つける", () => {
  const names = dataNames({ data: { screen: {} }, state: { data: { fake: 1 } }, body: { type: "column", children: [{ type: "async", data: { "商品": {} }, children: [] }] } });
  assert.deepEqual([...names].sort(), ["screen", "商品"].sort());
  assert.equal(readsLostData("${data.screen.value.on == true}", names), false);
  assert.equal(readsLostData("${data.sale.value.on == true}", names), true);
  assert.equal(readsLostData("${env.customer == null}", names), false);
  assert.equal(readsLostData("data.sale", names), false);
  assert.equal(readsLostData(undefined, names), false);
  assert.deepEqual([...dataNames(null)], []);
});

test("条件を外すと、公開期間だけが残る", () => {
  const period = "env.now >= timestamp('2027-01-10T00:00:00+09:00')";
  assert.equal(onlyPeriod(`\${${period} && (data.sale.value.on == true)}`), `\${${period}}`);
  assert.equal(onlyPeriod("${data.sale.value.on == true}"), undefined);
  assert.equal(onlyPeriod(false), undefined);
});

test("無いデータの条件でずっと出ない部品の中だけを、隠れているとみなす", () => {
  const box = (visible: string): Json => ({ body: { type: "column", children: [{ type: "column", visible, children: [{ type: "button" }] }, { type: "button" }] } });
  const lost = box("${data.sale.value.on == true}");
  assert.equal(hiddenByLostData(lost, "body.children.0.children.0"), true);
  assert.equal(hiddenByLostData(lost, "body.children.0"), true);
  assert.equal(hiddenByLostData(lost, "body.children.1"), false);
  // データが無くても真になる条件なら、出ている。
  assert.equal(hiddenByLostData(box("${data.sale.value.on != true}"), "body.children.0.children.0"), false);
  assert.equal(hiddenByLostData(box("${state.on == true}"), "body.children.0.children.0"), false);
  // コンポーネントの中（元の JSON に無い場所）でも、置いたコンポーネントの条件で決まる。
  assert.equal(hiddenByLostData({ body: { type: "column", children: [{ type: "@component/a", visible: "${data.sale.value.on == true}" }] } }, "body.children.0.children.3"), true);
});
