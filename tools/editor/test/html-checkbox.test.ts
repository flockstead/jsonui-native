// チェックボックス（input type="checkbox"）を toggle の checkbox にする。前は「取り込めない」と知らせて飛ばし、
// ニュースレターの同意の箱が消えて、横の文字が箱の分だけ左へずれていた。
// test/html/checkbox.html を Chromium で描いた結果（checkbox.snapshot.json。描き直しは scripts/html-snapshots.ts）で確かめる。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { shownCheckbox } from "../src/html-checkbox.ts";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";
import type { Json, JsonObject } from "../src/json.ts";
import { createValidator } from "../src/validate.ts";

const repo = join(import.meta.dirname, "..", "..", "..");
const validate = createValidator(JSON.parse(readFileSync(join(repo, "schema", "jsonui.schema.json"), "utf8")) as Json);
const snapshot = JSON.parse(readFileSync(join(import.meta.dirname, "html", "checkbox.snapshot.json"), "utf8")) as SnapshotBox;

const all = (node: unknown, out: JsonObject[] = []): JsonObject[] => {
  if (Array.isArray(node)) node.forEach((n) => all(n, out));
  else if (node !== null && typeof node === "object") {
    const n = node as JsonObject;
    if (typeof n.type === "string") out.push(n);
    Object.values(n).forEach((v) => all(v, out));
  }
  return out;
};

const box = (style: Record<string, string>, width = 12, height = 12, x = 0): SnapshotBox =>
  ({ tag: "input", name: "input", kind: "element", x, y: 0, width, height, style, children: [], field: { type: "checkbox" } }) as SnapshotBox;

test("読み取りは checked の属性を field.checked に入れる", () => {
  const fields: Record<string, string>[] = [];
  const walk = (b: SnapshotBox): void => {
    if (b.field !== undefined) fields.push(b.field);
    b.children.forEach(walk);
  };
  walk(snapshot);
  assert.deepEqual(fields[0], { type: "checkbox", name: "opt-in", checked: "" });
  assert.deepEqual(fields[1], { type: "checkbox", disabled: "", checked: "" });
});

test("見えている箱は toggle の checkbox にし、すぐ後ろの文字を見出しに、checked を state の初めの値に、disabled を写す", () => {
  const { document, warnings } = htmlToDocument(snapshot);
  assert.deepEqual(validate(document as Json), []);
  const nodes = all(document);
  // 箱の地・枠線・大きさは写さない（toggle が箱を描く）。見出しの文字の見た目（色・大きさ）は toggle に写す。
  assert.deepEqual(nodes.filter((n) => n.type === "toggle").map((n) => n.props), [
    { bind: "form.opt_in", variant: "checkbox", label: "ニュースレターを受け取ることに同意します 📮", color: "#919191", fontSize: 13 },
    { bind: "form.check", variant: "checkbox", disabled: true, label: "受け取らない", color: "#919191", fontSize: 13 },
    { bind: "form.topics", variant: "checkbox", label: "セール", color: "#000000", fontSize: 14 },
    { bind: "form.topics2", variant: "checkbox", label: "新作", color: "#000000", fontSize: 14 },
    // すぐ後ろがリンクなら見出しにしない（押すと開くリンクを消さない）。
    { bind: "form.terms", variant: "checkbox" },
  ]);
  assert.deepEqual((document as JsonObject).state, { form: { opt_in: true, check: true, topics: false, topics2: false, terms: false } });
  // 見出しに移した文字は横に残さない（toggle が残りの幅を取るので、残すと箱と文字が離れる）。リンクの文字は残る。
  const texts = nodes.filter((n) => n.type === "text").map((n) => String((n.props as JsonObject).text ?? ""));
  assert.ok(!texts.some((t) => t.includes("受け取らない") || t.includes("セール")));
  assert.ok(nodes.some((n) => JSON.stringify(n).includes("利用規約")));
  const messages = warnings.map((w) => w.message);
  assert.equal(messages.filter((m) => m.includes('value="sale"') || m.includes('value="new"')).length, 2);
  assert.equal(messages.filter((m) => m.includes("見出しが読めなかった")).length, 1);
  // 隠した input（opacity 0・1px。自前の箱を疑似要素で描く）は、これまでどおり知らせて飛ばす（箱が 2 つにならない）。
  // 窓の外へ出した input は、画面の外の箱として先に落ちる（知らせも出ない）。
  assert.equal(messages.filter((m) => m.includes('type="checkbox"')).length, 2);
  assert.equal(nodes.filter((n) => n.type === "toggle").length, 5);
});

test("見えている箱かの境目（大きさ 4 未満・opacity 0・窓の左の外は見えない）", () => {
  assert.equal(shownCheckbox(box({})), true);
  assert.equal(shownCheckbox(box({}, 4, 4)), true);
  assert.equal(shownCheckbox(box({}, 3.9, 12)), false);
  assert.equal(shownCheckbox(box({}, 12, 3.9)), false);
  assert.equal(shownCheckbox(box({ opacity: "0" })), false);
  assert.equal(shownCheckbox(box({ opacity: "0.5" })), true);
  assert.equal(shownCheckbox(box({}, 12, 12, -12)), false);
  assert.equal(shownCheckbox(box({}, 12, 12, -11)), true);
});
