// CSS の計算済みの色の読み方（html-color.ts）のテスト。期待値は CSS Color 4 の変換式から（sRGB の 0〜255 に丸めて比べる）。
// lab()・lch() は D50 の白色点（CSS の決まり）なので、赤は lab(54.29 80.81 69.89)。
import assert from "node:assert/strict";
import { test } from "node:test";
import { parseCssColor } from "../src/html-color.ts";
import { colorHex } from "../src/html-style.ts";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";

const hexOf = (v: string): string | undefined => {
  const c = parseCssColor(v);
  return c === undefined ? undefined : colorHex(c);
};

test("rgb()・rgba()・transparent は今までどおり", () => {
  assert.equal(hexOf("rgb(255, 0, 0)"), "#FF0000");
  assert.equal(hexOf("rgba(0, 0, 0, 0.5)"), "#00000080");
  assert.equal(hexOf("rgb(0 0 255 / 50%)"), "#0000FF80");
  assert.deepEqual(parseCssColor("transparent"), { r: 0, g: 0, b: 0, a: 0 });
});

test("color(srgb …)・color(srgb-linear …)・color(display-p3 …) を読む（広い色域は sRGB に切り詰める）", () => {
  assert.equal(hexOf("color(srgb 0.325882 0.4 0.548235)"), "#53668C");
  assert.equal(hexOf("color(srgb 0.960784 0.960784 0.960784 / 0.9)"), "#F5F5F5E6");
  assert.equal(hexOf("color(srgb 100% 0% 50%)"), "#FF0080");
  assert.equal(hexOf("color(srgb-linear 0.5 0.5 0.5)"), "#BCBCBC");
  assert.equal(hexOf("color(display-p3 1 0 0)"), "#FF0000");
  assert.equal(hexOf("color(display-p3 0.5 0.5 0.5)"), "#808080");
});

test("oklab()・oklch()・lab()・lch() を読む", () => {
  assert.equal(hexOf("oklab(0.627955 0.224863 0.125846)"), "#FF0000");
  assert.equal(hexOf("oklch(0.627955 0.257683 29.2339)"), "#FF0000");
  assert.equal(hexOf("oklch(1 0 0)"), "#FFFFFF");
  assert.equal(hexOf("oklch(0 0 0 / 0.25)"), "#00000040");
  assert.equal(hexOf("lab(54.2917 80.8125 69.8851)"), "#FF0000");
  assert.equal(hexOf("lch(54.2917 106.839 40.8526)"), "#FF0000");
  assert.equal(hexOf("lab(100 0 0)"), "#FFFFFF");
  assert.equal(hexOf("oklch(0.5 none none)"), hexOf("oklch(0.5 0 0)"));
});

test("読めない色は undefined（名前の色・数の足りない形・知らない色空間・数でない値）", () => {
  for (const v of ["red", "#fff", "hwb(0 0% 0%)", "color(rec2020 1 0 0)", "color(srgb 1 0)", "oklch(0.5 0.1)", "rgb(a, b, c)", "rgb(1, 2)", "", "oklch(0.5 0.1 0.1 0.1)"]) {
    assert.equal(parseCssColor(v), undefined, v);
  }
  assert.equal(parseCssColor(undefined), undefined);
});

test("取り込み：color(srgb …) の地の色の枠は、地の色を落とさない（白い文字が白い地に乗らない）", () => {
  const box = (partial: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 390, height: 100, style: {}, children: [], ...partial });
  const text = box({ tag: "p", name: "p", kind: "text", x: 16, y: 20, width: 200, height: 20, text: "参加する", style: { color: "rgb(255, 255, 255)" } } as Partial<SnapshotBox>);
  const section = box({ name: "div.section", style: { "background-color": "color(srgb 0.325882 0.4 0.548235)" }, children: [text] });
  const body = box({ tag: "body", name: "body", height: 800, viewportWidth: 390, viewportHeight: 800, children: [section] } as Partial<SnapshotBox>);
  const { document, warnings } = htmlToDocument(body);
  assert.ok(JSON.stringify(document).includes('"background":"#53668C"'), JSON.stringify(document));
  assert.ok(!warnings.some((w) => w.message.includes("color(srgb")));
  // グラデーションの色も読む。
  const grad = box({ name: "div.g", style: { "background-image": "linear-gradient(oklch(1 0 0), color(srgb 0 0 0))" }, children: [text] });
  const r2 = htmlToDocument(box({ tag: "body", name: "body", height: 800, viewportWidth: 390, viewportHeight: 800, children: [grad] } as Partial<SnapshotBox>));
  assert.ok(JSON.stringify(r2.document).includes('"#FFFFFF","#000000"'), JSON.stringify(r2.document));
});
