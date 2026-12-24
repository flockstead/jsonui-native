import assert from "node:assert/strict";
import { test } from "node:test";
import type { Json, JsonObject } from "../src/json.ts";
import { stateToShow } from "../src/state-to-show.ts";
import { placedNode } from "../src/tree.ts";

const at = (...indexes: number[]) => indexes.map((index) => ({ slot: "children", index }));
const shown = (visible: Json, state: Json = null, more: JsonObject = {}) => stateToShow({ type: "column", children: [{ type: "text", visible } as JsonObject] }, at(0), { state, ...more });

test("タブの 2 つ目の中身や、タブのボタンを選ぶと、そのタブの様子になる", () => {
  const tabs = placedNode("template:segmentTabs");
  assert.deepEqual(stateToShow(tabs, at(2, 0), { state: null }), { tab: "new" });
  assert.deepEqual(stateToShow(tabs, at(1, 0), { state: null }), null);
  assert.deepEqual(stateToShow(tabs, at(0, 2), { state: { other: 1 } }), { other: 1, tab: "popular" });
  assert.deepEqual(stateToShow(tabs, null, { state: { tab: "all" } }), { tab: "all" });
});

test("押すと開く質問は、答えか質問の行（中の文字も）を選ぶと、開いた様子になる", () => {
  const faq = placedNode("template:faq");
  assert.deepEqual(stateToShow(faq, at(1, 1), { state: null }), { faq2: true });
  assert.deepEqual(stateToShow(faq, at(1, 0), { state: null }), { faq2: true });
  assert.deepEqual(stateToShow(faq, at(1, 0), { state: { faq2: true } }), { faq2: true });
  assert.deepEqual(stateToShow(faq, at(1, 0, 0), { state: null }), { faq2: true });
  // 初めから開いている（閉じたことを覚える）形では、見えている答えを隠さない。
  const closing: Json = { type: "column", children: [{ type: "row", onTap: { type: "setState", path: "closed", value: "${state.closed != true}" }, children: [{ type: "text" }] }, { type: "text", visible: "${state.closed != true}" }] };
  assert.deepEqual(stateToShow(closing, at(0, 0), { state: null }), null);
  assert.deepEqual(stateToShow(closing, at(0), { state: { closed: true } }), { closed: false });
  // 押す行の中の＋・−の印は、答えではないので数えない。
  const marks: Json = { type: "column", children: [{ type: "row", onTap: { type: "setState", path: "faq", value: "${state.faq != true}" }, children: [{ type: "text", visible: "${state.faq != true}" }, { type: "text", visible: "${state.faq == true}" }] }, { type: "text", visible: "${state.faq == true}" }] };
  assert.deepEqual(stateToShow(marks, at(0), { state: { faq: true } }), { faq: true });
  assert.deepEqual(stateToShow(marks, at(0), { state: null }), { faq: true });
  // 値をためるだけの手順では変えない。
  const count: Json = { type: "column", children: [{ type: "button", onTap: { type: "setState", path: "n", value: "${(state.n ?? 0) + 1}" } }, { type: "text", props: { text: "${state.n}" } }] };
  assert.deepEqual(stateToShow(count, at(0), { state: null }), null);
});

test("条件の組み合わせから、出る state を見つける", () => {
  assert.deepEqual(shown("${state.open}"), { open: true });
  assert.deepEqual(shown("${!state.a.closed}", { a: { closed: true, b: 1 } }), { a: { closed: false, b: 1 } });
  assert.deepEqual(shown("${state.tab == '新着 🎍' && !(state.hide || state.off)}", { hide: true }), { hide: false, tab: "新着 🎍" });
  assert.deepEqual(shown("${false || 'x' == state.k}"), { k: "x" });
  assert.deepEqual(shown("${state.on != true}", { on: true }), { on: false });
});

test("もう出ている・state で決まらない・読めない条件では、変えない", () => {
  const state = { a: 1 };
  for (const visible of ["${state.a == 1}", "${data.x.value}", "${length(state.items) > 3}", "${state.a.b}", "${", "x ${state.b}", false, 3]) assert.equal(shown(visible, state), state);
  assert.equal(stateToShow({ type: "text" }, at(5), { state }), state);
});

test("公開期間・取得したデータと組み合わせた条件は、state で決まる方だけを合わせる", () => {
  assert.deepEqual(shown("${env.now >= 5 && ((state.tab ?? 'all') == 'new')}"), { tab: "new" });
  assert.deepEqual(shown("${env.now >= 5 && ((state.tab ?? 'all') == 'new')}", null, { env: { now: 9 } }), { tab: "new" });
  assert.deepEqual(shown("${state.tab == 'new' && data.x.value}"), { tab: "new" });
  assert.deepEqual(shown("${args.on && state.sel != null}", null, { args: { on: true } }), { sel: true });
});

test("食い違う条件・選ぶと自分が隠れるボタン・出し分けに使わない書き込みでは、変えない", () => {
  assert.equal(shown("${state.a == 'x' && state.a == 'y'}"), null);
  assert.equal(shown("${(state.a ?? 'x') == null}"), null);
  const next: JsonObject = { type: "button", visible: "${(state.step ?? 'a') == 'a'}", onTap: { type: "setState", path: "step", value: "b" } };
  assert.equal(stateToShow({ type: "column", children: [next] }, at(0), { state: null }), null);
  const write: JsonObject = { type: "button", onTap: { type: "setState", path: "form.name", value: "山田" } };
  assert.equal(stateToShow({ type: "column", children: [write] }, at(0), { state: null }), null);
  const inner = { type: "column", visible: "${state.t == 'a'}", children: [{ type: "text", visible: "${state.t == 'b'}" }] };
  assert.equal(stateToShow({ type: "column", children: [inner] }, at(0, 0), { state: null }), null);
});
