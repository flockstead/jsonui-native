// キャンバスの見本の描画で、式で書いた見た目の props を見本の値で評価する（preview-props.ts）。
import assert from "node:assert/strict";
import { test } from "node:test";
import { sampledProps, withSampledShape } from "../src/preview-props.ts";

const colors = new Map([["ink", "#161616"]]);

test("式で書いた色・太さ・角丸を見本の state・args で評価し、評価した @color/ もテーマの色にする", () => {
  const props = { background: "${state.on ? '@color/ink' : '#FFFFFF'}", fontWeight: "${state.on ? 'bold' : 'regular'}", cornerRadius: "${args.r}", width: 120 };
  assert.deepEqual(sampledProps(props, { state: { on: true }, args: { r: 8 } }, colors), { background: "#161616", fontWeight: "bold", cornerRadius: 8, width: 120 });
  assert.deepEqual(sampledProps(props, { state: { on: false }, args: { r: 8 } }, colors), { background: "#FFFFFF", fontWeight: "regular", cornerRadius: 8, width: 120 });
});

test("文字の props・式の無い props は同じ値のまま（同じオブジェクトを返す）", () => {
  const props = { text: "${state.name}", title: "${state.name}", color: "#FF0000" };
  assert.equal(sampledProps(props, { state: { name: "あ" } }, colors), props);
});

test("取得したデータで決まる値は取得の前は決められないのでそのまま", () => {
  const props = { background: "${data.items.value.hex}" };
  const scope = { data: { items: { status: "idle", value: null, error: null } } };
  assert.equal(sampledProps(props, scope, colors), props);
});

test("入れ子の値の式も見本の値で評価する（border.color・配列の中。#1424）", () => {
  const colors = new Map([["sale", "#C8302B"], ["line", "#E4E2DE"]]);
  const props = { border: { width: 2, color: "${state.bad ? '@color/sale' : '@color/line'}" }, shadow: [{ radius: "${args.r}" }], text: "${state.bad}" };
  assert.deepEqual(sampledProps(props, { state: { bad: true }, args: { r: 4 } }, colors), { border: { width: 2, color: "#C8302B" }, shadow: [{ radius: 4 }], text: "${state.bad}" });
  const plain = { border: { width: 1, color: "#000" } };
  assert.equal(sampledProps(plain, { state: {} }, colors), plain);
});

test("template を繰り返す row は、項目ごとに評価した子の形に開く", () => {
  const row = { type: "row", props: { items: "${state.ws}" }, template: { type: "text", props: { text: "x", width: "${item}" } } };
  const shape = withSampledShape({ type: "row", children: [row] }, { state: { ws: ["fill", 40] } }) as { children: { children: { props: { width: unknown } }[] }[] };
  assert.deepEqual(shape.children[0]?.children.map((child) => child.props.width), ["fill", 40]);
});
