// 選択欄（select）を picker にする。前は「取り込めない」と知らせて飛ばし、暗いフッターの国を選ぶ欄（「US」と出ている欄）が消えていた。
// test/html/select.html を Chromium で描いた結果（select.snapshot.json。描き直しは scripts/html-snapshots.ts）で確かめる。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";
import type { Json, JsonObject } from "../src/json.ts";
import { createValidator } from "../src/validate.ts";

const repo = join(import.meta.dirname, "..", "..", "..");
const validate = createValidator(JSON.parse(readFileSync(join(repo, "schema", "jsonui.schema.json"), "utf8")) as Json);
const snapshot = JSON.parse(readFileSync(join(import.meta.dirname, "html", "select.snapshot.json"), "utf8")) as SnapshotBox;

const pickers = (node: unknown, out: JsonObject[] = []): JsonObject[] => {
  if (Array.isArray(node)) node.forEach((n) => pickers(n, out));
  else if (node !== null && typeof node === "object") {
    const n = node as JsonObject;
    if (n.type === "picker") out.push(n.props as JsonObject);
    Object.values(n).forEach((v) => pickers(v, out));
  }
  return out;
};

test("読み取りは、選んでいる値と選択肢（value と見えている文字）を読む", () => {
  const selects: SnapshotBox[] = [];
  const walk = (b: SnapshotBox): void => {
    if (b.tag === "select") selects.push(b);
    b.children.forEach(walk);
  };
  walk(snapshot);
  assert.equal(selects.length, 3);
  assert.deepEqual(selects[0]!.field, { type: "select", value: "US", name: "country" });
  assert.deepEqual(selects[0]!.choices, [{ value: "JP", label: "日本" }, { value: "US", label: "US" }, { value: "FR", label: "France" }]);
  assert.equal(selects[2]!.field?.type, "select-multiple");
});

test("取り込みでは picker にし、選んでいる値を state の初めの値に、ページが描いた枠線・角丸・地を写す", () => {
  const { document, warnings } = htmlToDocument(snapshot);
  assert.deepEqual(validate(document as Json), []);
  const [country, size, ...rest] = pickers(document);
  assert.equal(rest.length, 0, "いくつも選べる欄は飛ばす");
  assert.equal(country!.bind, "form.country");
  assert.deepEqual(country!.options, [{ value: "JP", label: "日本" }, { value: "US" }, { value: "FR", label: "France" }]);
  assert.deepEqual(country!.border, { color: "#FFFFFF" });
  assert.equal(country!.cornerRadius, 4);
  assert.equal(size!.bind, "form.choice");
  assert.deepEqual((document as JsonObject).state, { form: { country: "US", choice: "サイズを選ぶ" } });
  assert.ok(warnings.some((w) => w.message.includes("いくつも選べる選択欄")));
  assert.ok(!warnings.some((w) => w.message.includes("フォームの選択欄は取り込めない")));
});
