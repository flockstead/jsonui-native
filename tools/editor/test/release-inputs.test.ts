// 入力部品の範囲・選択肢・はじめの値の食い違い（src/release-inputs.ts）。スキーマは通るが、動かせない・何も選ばれない入力になる所。
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Json } from "../src/json.ts";
import { checkRelease } from "../src/release-check.ts";
import { checkInputs } from "../src/release-inputs.ts";

const input = (type: string, props: Record<string, unknown>, more: Record<string, unknown> = {}) => ({ type, props: { bind: "v", ...props }, ...more });
const paths = (state: unknown, ...children: unknown[]) => checkInputs({ state, body: { type: "column", children } } as Json).map((i) => i.path);
const range = (type: string, props: Record<string, unknown>) => paths({}, input(type, props));
const initial = (v: unknown, type: string, props: Record<string, unknown>) => paths({ v }, input(type, props)).length > 0;

test("動かせない slider（min だけ書いて既定の max に届かないものも）", () => {
  assert.deepEqual(range("slider", { min: 5, max: 4 }), ["/body/children/0/props/max"]);
  assert.deepEqual(range("slider", { min: 5, max: 5 }), ["/body/children/0/props/max"]);
  assert.deepEqual(range("slider", { min: 5, max: 6 }), []);
  assert.deepEqual(range("slider", { min: 1 }), ["/body/children/0/props/min"]);
  assert.deepEqual(range("slider", { max: 0 }), ["/body/children/0/props/max"]);
  assert.deepEqual(range("slider", {}), []);
  assert.deepEqual(range("slider", { min: 5, max: "${data.p.value.max}" }), []);
});

test("前後が逆の日付・行数、選択肢の無い picker", () => {
  for (const type of ["datePicker", "calendar"]) {
    assert.deepEqual(range(type, { min: "2026-12-02", max: "2026-12-01" }), ["/body/children/0/props/max"], type);
    assert.deepEqual(range(type, { min: "2026-12-01", max: "2026-12-01" }), [], type);
    assert.deepEqual(range(type, { min: "${env.today}", max: "2026-12-01" }), [], type);
  }
  assert.deepEqual(range("textField", { minRows: 3, maxRows: 2 }), ["/body/children/0/props/maxRows"]);
  assert.deepEqual(range("textField", { minRows: 3, maxRows: 3 }), []);
  assert.deepEqual(range("picker", { options: [] }), ["/body/children/0/props/options"]);
  assert.deepEqual(range("picker", { options: "${data.sizes.value}" }), []);
});

test("picker の選択肢に無い初めの値（文字と数は区別する。null と空文字は「まだ選んでいない」）", () => {
  const options = [{ value: "m", label: "M" }, { value: "が❤️", label: "が" }, { value: 1, label: "1" }];
  for (const v of ["M", "l", "1", 2, true, "か\u3099❤️", "が❤"]) assert.ok(initial(v, "picker", { options }), String(v));
  for (const v of ["m", "が❤️", 1, null, ""]) assert.ok(!initial(v, "picker", { options }), String(v));
  assert.ok(!initial("x", "picker", { options: [...options, { value: "${data.a.value}", label: "?" }] }));
  assert.deepEqual(paths({}, input("picker", { options })), []);
});

test("slider・日付・toggle に合わない初めの値", () => {
  const track = { min: 10, max: 20 };
  for (const v of [9, 21, "10", [10, 20]]) assert.ok(initial(v, "slider", track), JSON.stringify(v));
  for (const v of [10, 10.5, 20, null]) assert.ok(!initial(v, "slider", track), JSON.stringify(v));
  for (const v of [15, [9, 20], [10]]) assert.ok(initial(v, "slider", { ...track, range: true }), JSON.stringify(v));
  assert.ok(!initial([10, 20], "slider", { ...track, range: true }));
  for (const type of ["datePicker", "calendar"]) {
    for (const v of ["", "2026-02-29", "2026/12/01", 20261201]) assert.ok(initial(v, type, {}), `${type} ${v}`);
    for (const v of ["2028-02-29", null]) assert.ok(!initial(v, type, {}), `${type} ${v}`);
  }
  assert.ok(initial("2026-12-01", "calendar", { range: true }));
  assert.ok(!initial({ start: "2026-12-01", end: null }, "calendar", { range: true }));
  for (const v of ["true", 1, ""]) assert.ok(initial(v, "toggle", {}), String(v));
  assert.ok(!initial(false, "toggle", {}));
});

test("setState で書く決まった値も見る。式・同じ state を受けるほかの入力があれば見ない", () => {
  const options = [{ value: "m", label: "M" }];
  const reset = (value: unknown) => ({ type: "button", props: { title: "戻す" }, onTap: [{ type: "setState", path: "v", value }] });
  assert.deepEqual(paths({ v: null }, input("picker", { options }), reset("all")), ["/body/children/1/onTap/0/value"]);
  assert.deepEqual(paths({ v: null }, input("picker", { options }), reset("${env.size}")), []);
  assert.deepEqual(paths({ v: "s" }, input("picker", { options }), input("picker", { options: [{ value: "s", label: "S" }] })), []);
  assert.deepEqual(paths({ v: "s" }, input("picker", { options }), input("textField", {})), []);
  assert.deepEqual(paths({ f: { "a/b": 1, size: "x" } }, input("picker", { options, bind: "f.size" })), ["/state/f/size"]);
});

test("公開前の検査は、画面と部品の束の両方で出す", () => {
  const slider = input("slider", { min: 3, max: 2 });
  const issues = checkRelease([{ name: "a", document: { version: 1, state: { v: null }, body: slider } as unknown as Json }], null, {
    componentLibrary: { version: 1, components: { s: { body: slider } } } as unknown as Json,
  }).filter((i) => i.message.includes("いつも動かせない"));
  assert.deepEqual(issues.map((i) => [i.screen, i.kind, i.path]), [["a", "place", "/body/props/max"], [null, "place", "(束)/components/s/body/props/max"]]);
});
