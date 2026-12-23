import assert from "node:assert/strict";
import { test } from "node:test";
import type { Json } from "../src/json.ts";
import { routeKeys } from "../src/release-routes.ts";
import { otherStepWords, plainKind, routeFields, screenChoices, stepLabel, STEP_CHOICES } from "../src/tap-choices.ts";
import { withTapSteps } from "../src/steps.ts";
import { createValidator } from "../src/validate.ts";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const validate = createValidator(JSON.parse(readFileSync(join(repo, "schema", "jsonui.schema.json"), "utf8")) as Json);

const screen = (title: string | null, body: Json = { type: "column", children: [] }): Json => ({
  version: 1,
  ...(title === null ? {} : { navigation: { title } }),
  body,
});

test("足した手順はどれもスキーマに通る（空の欄で足しても画面が壊れない）", () => {
  for (const choice of STEP_CHOICES) {
    const action = choice.make(["home"], []);
    const node = withTapSteps({ type: "button", props: { title: "押す" } }, [action]);
    const issues = validate({ version: 1, body: node as Json });
    assert.deepEqual(issues, [], `${choice.kind}: ${JSON.stringify(issues)}`);
    assert.equal(plainKind(action), choice.kind);
  }
});

test("手順の種類と見出し（ここで変えないものは平易な一文）", () => {
  assert.equal(stepLabel({ type: "navigate", route: "home" }), "画面を開く");
  assert.equal(stepLabel({ type: "copy", text: "WINTER" }), "文字をコピーする");
  assert.equal(stepLabel({ type: "custom", name: "logout" }), "アプリの処理");
  assert.equal(plainKind({ type: "back" }), "back");
  // 結果を返す戻るは、前の画面が読むので開発する人のもの。
  assert.equal(plainKind({ type: "back", result: { ok: true } }), null);
  assert.equal(stepLabel({ type: "back", result: { ok: true } }), "前の画面に戻る（結果を渡す）");
  assert.equal(plainKind({ type: "request", request: { endpoint: "x" } }), null);
  assert.equal(stepLabel({ type: "request", request: { endpoint: "x" } }), "お店のサーバに頼む（カートに入れる・クーポンを使うなど）");
  assert.equal(otherStepWords({ type: "setState", path: "tab", value: 1 }), "画面の中の表示を切り替える");
  assert.equal(otherStepWords({ type: "まだ無い" }), "アプリの決まった処理");
  assert.equal(otherStepWords(3), "読めない手順");
  assert.equal(plainKind(null), null);
});

test("行き先の候補は日本語の題で並べ、題の無い画面は名前のまま", () => {
  const docs = new Map<string, Json | null>([
    ["product", screen("商品")],
    ["winter-sale", screen("冬のセール 🎿")],
    ["launch", screen(null)],
    ["broken", null],
    ["cart", screen("${'カート'}")],
  ]);
  assert.deepEqual(
    screenChoices(docs).map((c) => c.label),
    ["broken", "cart", "launch", "商品（product）", "冬のセール 🎿（winter-sale）"],
  );
  assert.deepEqual(screenChoices(new Map()), []);
});

test("開く画面が受け取る値の欄（商品・コレクションの画面の handle は選び手で選ぶ）", () => {
  const reads = (...exprs: string[]): Json => screen("x", { type: "column", children: exprs.map((e) => ({ type: "text", props: { text: e } })) });
  assert.deepEqual(routeFields("product", reads("${env.route.handle}", "${env.route.handle ?? ''}")), [{ key: "handle", label: "どの商品", pick: "product" }]);
  assert.deepEqual(routeFields("collection", reads("${env.route.handle}", "${env.route.sort ?? 'new'}", "${env.route.q}")), [
    { key: "handle", label: "どのコレクション", pick: "collection" },
    { key: "sort", label: "並べる順", pick: undefined },
    { key: "q", label: "検索の言葉", pick: undefined },
  ]);
  // 画面の名前から種類が分からない handle は名前のまま。キーそのものが分かるもの（productHandle）はその選び手。
  assert.deepEqual(routeFields("lp", reads("${env.route.handle}", "${env.route.productHandle}")), [
    { key: "handle", label: "handle", pick: undefined },
    { key: "productHandle", label: "どの商品", pick: "product" },
  ]);
  // 丸ごと・式の添字で読む分は欄にしない。読まない・画面が無いなら空。
  assert.deepEqual(routeFields("x", reads("${env.route}", "${env.route[state.k]}")), []);
  assert.deepEqual(routeFields("x", screen("x")), []);
  assert.deepEqual(routeFields("x", undefined), []);
  assert.deepEqual(routeFields("x", null), []);
  assert.deepEqual(routeKeys(reads("${env.route.a + env.route.b}", "${env.route.a}")), ["a", "b"]);
});
