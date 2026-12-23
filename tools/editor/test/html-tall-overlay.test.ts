// 長さの上限（スキーマの 10000）より高い枠に重ねた absolute の層（html-overlay-mapper.ts）と、可変の書体の太さ（html-field.ts）のテスト。
// 実在のページの一括の取り込みで、ページ全体の包み（高さ 1 万を超える）に重ねた層の高さと、入力欄の太さ 450 がスキーマに通らなかった（#1204）。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fieldLook } from "../src/html-field.ts";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";
import type { Json, JsonObject } from "../src/json.ts";
import { createValidator } from "../src/validate.ts";

const validate = createValidator(JSON.parse(readFileSync(join(import.meta.dirname, "..", "..", "..", "schema", "jsonui.schema.json"), "utf8")) as Json);

const box = (partial: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 390, height: 100, style: {}, children: [], ...partial });

/** 高さ height の relative の包みに、上から top の所へ absolute の札を置いたページ。 */
function page(height: number, top: number): SnapshotBox {
  const badge = box({ name: "div.badge", x: 300, y: top, width: 60, height: 20, style: { position: "absolute", "background-color": "rgb(255, 0, 0)" } });
  const tall = box({ name: "div.tall", x: 0, y: 0, width: 390, height, style: { "background-color": "rgb(240, 240, 240)" } });
  const wrap = box({ name: "div.page", height, style: { position: "relative" }, children: [tall, badge] });
  return box({ tag: "body", name: "body", height, viewportWidth: 390, viewportHeight: 800, children: [wrap] } as Partial<SnapshotBox>);
}

function layers(node: JsonObject, out: JsonObject[] = []): JsonObject[] {
  const children = (node.children ?? []) as JsonObject[];
  if (node.type === "stack") for (const c of children) if (c.type === "stack" && (c.props as JsonObject | undefined)?.width === "fill" && (c.props as JsonObject).alignment !== undefined) out.push(c);
  for (const c of children) layers(c, out);
  return out;
}

test("上限ちょうどの高さの枠は、今までどおり描いた高さの層にして近い辺に寄せる", () => {
  const { document } = htmlToDocument(page(10000, 9900));
  assert.deepEqual(validate(document), []);
  const [layer] = layers(document.body as unknown as JsonObject);
  assert.deepEqual(layer?.props, { width: "fill", height: 10000, alignment: "bottomEnd", padding: { end: 30, bottom: 80 } });
});

test("上限を超える高さの枠は、層の高さを書かずに上の辺からの距離で置き、スキーマに通す", () => {
  const { document, warnings } = htmlToDocument(page(10001, 9900));
  assert.deepEqual(validate(document), []);
  const [layer] = layers(document.body as unknown as JsonObject);
  assert.deepEqual(layer?.props, { width: "fill", alignment: "topEnd", padding: { end: 30, top: 9900 } });
  assert.ok(warnings.some((w) => /上限（10000）より高いので、上の辺からの距離で（topEnd）重ねた/.test(w.message)), JSON.stringify(warnings));
});

test("上限を超える高さの枠で、上の辺から上限より下にある要素は、置けないので警告して取り込まない", () => {
  for (const [top, kept] of [[10000, true], [10001, false]] as const) {
    const { document, warnings } = htmlToDocument(page(15000, top));
    assert.deepEqual(validate(document), [], String(top));
    assert.equal(layers(document.body as unknown as JsonObject).length, kept ? 1 : 0, String(top));
    assert.equal(warnings.some((w) => /長さの上限（10000）を超えるので取り込まなかった/.test(w.message)), !kept, String(top));
  }
});

test("入力欄の太さは 100 刻みに丸める（可変の書体の 450 は 500、丸めて 400 なら書かない）", () => {
  const weight = (w: string): unknown => fieldLook({ "font-weight": w }, new Set(), new Set()).fontWeight;
  assert.equal(weight("450"), 500);
  assert.equal(weight("449"), undefined);
  assert.equal(weight("350"), undefined);
  assert.equal(weight("349"), 300);
  assert.equal(weight("950"), 900);
  assert.equal(weight("1"), 100);
  assert.equal(weight("abc"), undefined);
});
