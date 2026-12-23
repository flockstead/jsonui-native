import assert from "node:assert/strict";
import { test } from "node:test";
import type { Json, JsonObject } from "../src/json.ts";
import { canMergeSides, contentFields, isColor, isLength, keepAlpha, paddingFrom, paddingParts, sectionsFor, sizeModeOf, sizeValue, swatchOf, switchFrame, withProp } from "../src/panel.ts";

test("見出しは部品の種類ごとに、使うものだけ", () => {
  assert.deepEqual(sectionsFor("text"), ["content", "size", "text", "fill", "corner", "border"]);
  assert.deepEqual(sectionsFor("row"), ["layout", "size", "fill", "corner", "border"]);
  assert.deepEqual(sectionsFor("divider"), ["content", "size"]);
  // panel は bind・edge の欄と、中身の枠に掛かるスタイルの見出しを出す。
  assert.deepEqual(contentFields("panel").map((field) => [field.key, field.required === true]), [["bind", true], ["edge", false]]);
  assert.equal(sectionsFor("panel")[0], "content");
  // カスタムコンポーネントは内容の欄なし（詳細の JSON で書く）。
  assert.deepEqual(sectionsFor("myCard"), ["size", "fill", "corner", "border"]);
  assert.deepEqual(contentFields("constructor"), []);
  assert.equal(contentFields("button")[0]?.key, "title");
});

test("props の 1 キーを差し替える（順を保ち、新しいキーは後ろ、undefined は消す）", () => {
  const props: JsonObject = { text: "見出し ❤️", fontSize: 24 };
  assert.deepEqual(Object.keys(withProp(props, "text", "が")), ["text", "fontSize"]);
  assert.deepEqual(withProp(props, "color", "#000"), { text: "見出し ❤️", fontSize: 24, color: "#000" });
  assert.deepEqual(withProp(props, "fontSize", undefined), { text: "見出し ❤️" });
  assert.deepEqual(withProp({}, "x", undefined), {});
  assert.deepEqual(props, { text: "見出し ❤️", fontSize: 24 });
});

test("幅・高さの決め方", () => {
  assert.equal(sizeModeOf(undefined), "hug");
  assert.equal(sizeModeOf(null), "hug");
  assert.equal(sizeModeOf("fill"), "fill");
  assert.equal(sizeModeOf(0), "fixed");
  assert.equal(sizeModeOf("@space/m"), "other");
  assert.equal(sizeValue("hug", 40, 120), undefined);
  assert.equal(sizeValue("fill", 40, 120), "fill");
  assert.equal(sizeValue("fixed", 40, 120), 40);
  assert.equal(sizeValue("fixed", "fill", 120.4), 120);
  assert.equal(sizeValue("other", "${w}", 120), "${w}");
});

test("余白は左右・上下か 4 辺の欄に分け、戻すときは短い形にする", () => {
  assert.deepEqual(paddingParts(undefined), { mode: "axes", horizontal: undefined, vertical: undefined });
  assert.deepEqual(paddingParts(8), { mode: "axes", horizontal: 8, vertical: 8 });
  assert.deepEqual(paddingParts({ horizontal: 16, vertical: 10 }), { mode: "axes", horizontal: 16, vertical: 10 });
  // 辺の指定が勝ち、書いていない辺は軸の指定から埋める（仕様の 12 節。無ければ 0 = 書かない）。
  assert.deepEqual(paddingParts({ horizontal: 16, start: 4, top: 2 }), { mode: "sides", top: 2, bottom: undefined, start: 4, end: 16 });
  assert.deepEqual(paddingParts("${pad}"), { mode: "other" });
  assert.deepEqual(paddingParts({ left: 3 }), { mode: "other" });
  assert.equal(paddingFrom({ mode: "axes", horizontal: 8, vertical: 8 }, undefined), 8);
  assert.deepEqual(paddingFrom({ mode: "axes", horizontal: 16, vertical: undefined }, undefined), { horizontal: 16 });
  assert.equal(paddingFrom({ mode: "axes", horizontal: undefined, vertical: undefined }, 8), undefined);
  assert.deepEqual(paddingFrom({ mode: "sides", top: 2, bottom: 2, start: 4, end: 4 }, undefined), { horizontal: 4, vertical: 2 });
  assert.deepEqual(paddingFrom({ mode: "sides", top: 2, bottom: undefined, start: 4, end: 16 }, undefined), { top: 2, start: 4, end: 16 });
  assert.equal(paddingFrom({ mode: "other" }, "${pad}"), "${pad}");
  // 往復で値が変わらない。
  const values: Json[] = [8, { horizontal: 16, vertical: 10 }, { top: 1, bottom: 2, start: 3, end: 4 }];
  for (const value of values) assert.deepEqual(paddingFrom(paddingParts(value), value), value);
});

test("枠の種類を変える: 縦 ⇄ 横は揃え・間隔を残し、重ねるとの間は外す", () => {
  const row = { type: "row", id: "r", props: { spacing: 8, alignment: "end", padding: 4 }, children: [] };
  assert.deepEqual(switchFrame(row, "column"), { type: "column", id: "r", props: { spacing: 8, alignment: "end", padding: 4 }, children: [] });
  assert.deepEqual(switchFrame(row, "stack"), { type: "stack", id: "r", props: { padding: 4 }, children: [] });
  assert.deepEqual(switchFrame({ type: "stack", props: { alignment: "bottomEnd" } }, "row"), { type: "row", props: {} });
});

test("枠の種類を変える: 折り返し（wrap・lineSpacing）は横に並べるときだけ残す", () => {
  const row = { type: "row", props: { spacing: 8, wrap: true, lineSpacing: 6, padding: 4 }, children: [] };
  assert.deepEqual(switchFrame(row, "column"), { type: "column", props: { spacing: 8, padding: 4 }, children: [] });
  assert.deepEqual(switchFrame(row, "stack"), { type: "stack", props: { padding: 4 }, children: [] });
  assert.deepEqual(switchFrame(row, "row"), row);
});

test("色の見本は 16 進だけ（3・4 桁は伸ばし、8 桁は透明度を落とす）", () => {
  assert.equal(swatchOf("#fff"), "#FFFFFF");
  assert.equal(swatchOf("#f00a"), "#FF0000");
  assert.equal(swatchOf("#007aff80"), "#007AFF");
  for (const bad of ["@color/primary", "red", "#12345", "#ＦＦＦ", undefined, null, 1]) assert.equal(swatchOf(bad as never), null);
});

test("長さの欄に書けるのは 0〜10000 の数・トークン・式だけ", () => {
  for (const ok of [0, 10000, 8.5, "@space/m", "${pad}"]) assert.equal(isLength(ok), true, String(ok));
  for (const bad of [-1, 10001, "08", "33.", "fill", true, null]) assert.equal(isLength(bad as never), false, String(bad));
});

test("色の欄に書けるのはスキーマの色・トークン・式だけ（打ちかけは書かない）", () => {
  for (const ok of ["#2E5E4E", "#abc", "#abcd", "#11223344", "@color/primary", "@color/緑", "${state.c}"]) assert.equal(isColor(ok), true, ok);
  for (const bad of ["#", "#2", "#2E", "#2E5E4", "#2E5E4E1", "#ＦＦＦ", "#ggg", "@color/", "@space/m", "red", "", 1, null, undefined]) assert.equal(isColor(bad as never), false, String(bad));
});

test("4 辺がばらばらなら左右・上下にまとめない", () => {
  assert.equal(canMergeSides(paddingParts({ top: 10, bottom: 20 })), false);
  assert.equal(canMergeSides(paddingParts({ top: 10, bottom: 10, start: 4, end: 4 })), true);
  assert.equal(canMergeSides(paddingParts(8)), true);
});

test("色の選び器は元の透明度を残す", () => {
  assert.equal(keepAlpha("#ff0000", "#007AFF80"), "#FF000080");
  assert.equal(keepAlpha("#ff0000", "#fff8"), "#FF000088");
  assert.equal(keepAlpha("#ff0000", "#fff"), "#FF0000");
  assert.equal(keepAlpha("#ff0000", "@color/primary"), "#FF0000");
});

test("重ねるとの切り替えでも、式の揃えは残す", () => {
  assert.deepEqual(switchFrame({ type: "row", props: { alignment: "${a}", spacing: 4 } }, "stack"), { type: "stack", props: { alignment: "${a}" } });
  assert.deepEqual(contentFields("list").map((f) => f.key), ["items", "key", "axis", "spacing", "endThreshold", "startThreshold", "anchor", "section", "scrollState", "scrollThreshold"]);
  assert.equal(contentFields("image")[0]?.required, true);
});
