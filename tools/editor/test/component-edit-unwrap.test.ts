// 部品の中身のルートは、部品の使い方にできず、visible・sticky・swipeActions も書けない（仕様 1.6 節。スキーマにも通らない。
// アプリは、ルートが部品の使い方なら中身を無いものとし、visible・sticky・swipeActions は報告して読まない）。
// 部品の中身を直している間（component-edit.ts の写し）に根の枠を「外す」と、中の 1 つがそのままルートになる。
// その 1 つがルートに置けないものなら、外さない（null）か、書き戻した画面がスキーマに通る形にする。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { realDocs, viewDocs, type EditingComponent } from "../src/component-edit.ts";
import { componentsOf, expandForPreview } from "../src/components.ts";
import { unwrapNode } from "../src/group.ts";
import type { Json, JsonObject } from "../src/json.ts";
import { rootOf, withRoot } from "../src/tree.ts";
import { createValidator } from "../src/validate.ts";
import { withDoc, type Docs } from "../src/workspace.ts";

const repo = join(import.meta.dirname, "..", "..", "..");
const validate = createValidator(JSON.parse(readFileSync(join(repo, "schema", "jsonui.schema.json"), "utf8")) as Json);
const t = (text: string): JsonObject => ({ type: "text", props: { text } });
const editing: EditingComponent = { screen: "home", name: "card" };

/** 部品 card の中身が「枠 1 つ + その中に child 1 つ」の画面。 */
const screen = (child: JsonObject): JsonObject => ({
  version: 1,
  state: { open: true },
  components: { label: { body: t("ラベル ☕") }, card: { body: { type: "column", children: [child] } } },
  body: { type: "scroll", children: [{ type: "@component/card" }] },
});

/** ルートに置けない子。 */
const cases: ReadonlyArray<readonly [string, JsonObject]> = [
  ["部品の使い方", { type: "@component/label" }],
  ["visible を持つ子", { ...t("が❤️"), visible: "${state.open}" }],
  ["sticky を持つ子", { ...t("見出し"), sticky: true }],
  ["swipeActions を持つ子", { type: "row", children: [t("行")], swipeActions: { trailing: [{ label: "削除", onTap: [] }] } }],
];

/** App の「外す」（group(null)）と同じ手順: 写しの根で外し、本物に書き戻す。外せなければ null。 */
function unwrapBodyRoot(real: JsonObject): JsonObject | null {
  const docs: Docs = new Map([["home", real]]);
  const view = viewDocs(docs, editing);
  const document = view.get("home") ?? null;
  const found = rootOf(document);
  assert.ok(found !== null, "写しが読める");
  const result = unwrapNode(found.node, []);
  if (result === null) return null;
  const written = realDocs(docs, withDoc(view, "home", withRoot(document, found.form, result.root)), editing).get("home");
  return written as JsonObject;
}

test("部品の中身の根の枠を外しても、書き戻した画面はスキーマに通る（外せないなら null）", () => {
  // どの子で崩れるかをまとめて見せる（子の名前 → スキーマの問題）。
  const broken: Record<string, string[]> = {};
  for (const [name, child] of cases) {
    const real = screen(child);
    assert.deepEqual(validate(real), [], `${name}: 元の画面はスキーマに通る`);
    const written = unwrapBodyRoot(real);
    const problems = written === null ? [] : validate(written);
    if (problems.length > 0) broken[name] = problems.map((problem) => `${problem.path} ${problem.message}`);
  }
  assert.deepEqual(broken, {});
});

test("中が部品の使い方 1 つの根の枠を外そうとしても、部品 card は描けるまま", () => {
  const real = screen({ type: "@component/label" });
  const written = unwrapBodyRoot(real) ?? real;
  const use = ((written.body as JsonObject).children as JsonObject[])[0] as JsonObject;
  // ルートが部品の使い方の部品は、アプリでは中身が無いものになり、見本でも描けない（expandForPreview が null）。
  assert.ok(expandForPreview(componentsOf(written), use, { state: {} }, []) !== null, JSON.stringify((written.components as JsonObject).card));
});

test("ふつうの子が 1 つなら、根の枠を外せる（対照）", () => {
  const real = screen(t("子"));
  const written = unwrapBodyRoot(real);
  assert.ok(written !== null);
  assert.deepEqual((written.components as JsonObject).card, { body: t("子") });
  assert.deepEqual(validate(written), []);
});

test("元から部品の中身のルートに置けない中身でも、写しでのほかの直しは書き戻す", () => {
  const real = screen(t("子"));
  ((real.components as JsonObject).card as JsonObject).body = { ...t("元から"), visible: true };
  const docs: Docs = new Map([["home", real]]);
  const view = viewDocs(docs, editing);
  const document = view.get("home") as JsonObject;
  const written = realDocs(docs, withDoc(view, "home", { ...document, body: { ...t("直した"), visible: true } }), editing).get("home") as JsonObject;
  assert.deepEqual(((written.components as JsonObject).card as JsonObject).body, { ...t("直した"), visible: true });
});
