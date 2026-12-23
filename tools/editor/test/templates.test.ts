import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { Json, JsonObject } from "../src/json.ts";
import { searchTemplates, templateOf, TEMPLATE_PREFIX, TEMPLATES } from "../src/templates.ts";
import { newNode } from "../src/tree.ts";
import { createValidator } from "../src/validate.ts";
import { lintDocument } from "../src/lint.ts";

const repo = join(import.meta.dirname, "..", "..", "..");
const validate = createValidator(JSON.parse(readFileSync(join(repo, "schema", "jsonui.schema.json"), "utf8")) as Json);

test("どのテンプレもスキーマに合い、見た目の注意も出ない", () => {
  assert.equal(TEMPLATES.length, 9);
  assert.equal(new Set(TEMPLATES.map((t) => t.id)).size, TEMPLATES.length);
  for (const template of TEMPLATES) {
    const document = { version: 1, body: template.node };
    assert.deepEqual(validate(document), [], template.id);
    assert.deepEqual(lintDocument(document), [], template.id);
    // テーマのトークンを使わない（どのアプリにもあるとは限らない）。
    assert.doesNotMatch(JSON.stringify(template.node), /@color\/|@space\//, template.id);
  }
});

test("置くと写しができる（置いた先で変えても元は変わらない）", () => {
  const type = `${TEMPLATE_PREFIX}listRow`;
  const placed = newNode(type);
  assert.deepEqual(placed, templateOf(type)?.node);
  (placed.children as JsonObject[]).pop();
  assert.equal((newNode(type).children as Json[]).length, 3);
  assert.equal(templateOf("template:nope"), null);
  assert.equal(templateOf("listRow"), null, "頭が無ければテンプレではない");
  assert.deepEqual(newNode("template:nope"), { type: "template:nope", children: [] }, "知らないテンプレはアプリのコンポーネントと同じ扱い");
});

test("テンプレを探す（日本語・全角・大文字小文字）", () => {
  assert.equal(searchTemplates("").length, 9);
  assert.deepEqual(searchTemplates("カード").map((t) => t.id), ["card"]);
  assert.deepEqual(searchTemplates("ｶｰﾄﾞ").map((t) => t.id), ["card"]);
  assert.deepEqual(searchTemplates("スイッチ").map((t) => t.id), ["settingRow"]);
  assert.deepEqual(searchTemplates("タブ 選択中").map((t) => t.id), ["segmentTabs"]);
  assert.equal(searchTemplates("TEMPLATE").length, 9);
  assert.deepEqual(searchTemplates("🍵"), []);
});

test("部品カタログの catalog-templates が、どのテンプレも同じ JSON で並べる（画像の URL だけは見本のもの）", () => {
  const catalog = JSON.parse(readFileSync(join(import.meta.dirname, "..", "samples", "catalog", "catalog-templates.json"), "utf8")) as Json;
  const shown = JSON.stringify(withoutUrls(catalog));
  for (const template of TEMPLATES) assert.ok(shown.includes(JSON.stringify(withoutUrls(template.node))), template.id);
});

function withoutUrls(value: Json): Json {
  if (Array.isArray(value)) return value.map(withoutUrls);
  if (value === null || typeof value !== "object") return value;
  const out: JsonObject = {};
  for (const [key, child] of Object.entries(value)) out[key] = key === "url" ? "" : withoutUrls(child);
  return out;
}
