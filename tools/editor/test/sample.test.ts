import assert from "node:assert/strict";
import test from "node:test";
import { readdirSync, readFileSync } from "node:fs";
import type { Json } from "../src/json.ts";
import { embedText, evaluate, readStatePath, resolve, resolveReporting, segments, type Scope } from "../src/sample.ts";

const scope = {
  state: { quantity: 2, adding: false, name: "さくら", items: [{ name: "ラテ", price: 520 }, { name: "スコーン", price: 360 }], 名前: "が", nothing: null },
  item: { name: "カフェラテ ❤️", tags: ["hot"] },
  index: 1,
};

test("式の演算（5.3 節）", () => {
  assert.equal(evaluate("state.quantity * 520", scope), 1040);
  assert.equal(evaluate("state.quantity + 1 * 3", scope), 5);
  assert.equal(evaluate("(state.quantity + 1) * 3", scope), 9);
  assert.equal(evaluate("-7 % 2", scope), -1);
  assert.equal(evaluate("1 / 0", scope), null);
  assert.equal(evaluate("'a' + 'b'", scope), "ab");
  assert.equal(evaluate("'a' + 1", scope), null);
  assert.equal(evaluate("'1' == 1", scope), false);
  assert.equal(evaluate("1 == 1.0", scope), true);
  assert.equal(evaluate("state.adding ? 'はい' : 'いいえ'", scope), "いいえ");
  assert.equal(evaluate("!state.adding && state.quantity > 1", scope), true);
  assert.equal(evaluate("0 || false", scope), true);
  assert.equal(evaluate("state.nothing ?? 'なし'", scope), "なし");
  assert.equal(evaluate("'a' < 'b'", scope), true);
  assert.equal(evaluate("'a' < 1", scope), false);
  assert.equal(evaluate("'it\\'s'", scope), "it's");
});

test("名前と添字", () => {
  assert.equal(evaluate("state.items.1.name", scope), "スコーン");
  assert.equal(evaluate("state.items[0].price", scope), 520);
  assert.equal(evaluate("state.items['0']", scope), null);
  assert.equal(evaluate("state.items.5", scope), null);
  assert.equal(evaluate("state['名前']", scope), "が");
  assert.equal(evaluate("item.name", scope), "カフェラテ ❤️");
  assert.equal(evaluate("index + 1", scope), 2);
  assert.equal(evaluate("data.cart", scope), null);
  assert.equal(evaluate("state.constructor", scope), null);
  assert.equal(evaluate("state.items.length", scope), null);
});

test("関数（見本で評価するものだけ）", () => {
  assert.equal(evaluate("length(item.name)", scope), 8); // ❤️ は 2
  assert.equal(evaluate("length('が')", scope), 2);
  assert.equal(evaluate("length(state.items)", scope), 2);
  assert.equal(evaluate("isEmpty('')", scope), true);
  assert.equal(evaluate("trim('　あ ')", scope), "あ");
  assert.equal(evaluate("contains(item.tags, 'hot')", scope), true);
  assert.equal(evaluate("toNumber(' 12.5 ')", scope), 12.5);
  assert.equal(evaluate("toNumber('１２')", scope), null);
  assert.equal(evaluate("uppercase('straße')", scope), "STRASSE");
  assert.equal(evaluate("lowercase('ΟΔΟΣ')", scope), "οδοσ");
  assert.equal(evaluate("uppercase('ｂ')", scope), "Ｂ");
  assert.equal(evaluate("t('hello')", scope), null);
  assert.equal(evaluate("appFunction(1)", scope), null);
});

test("読めない式は null", () => {
  for (const source of ["", "state.", "1 +", "(1", "'abc", "a b", "1e3", ".5", "@", "state.0a", "state.a0.0b"]) assert.equal(evaluate(source, scope), null, source);
});

// 両実装と同じ共有の表（schema/samples/expressions）を、見本の評価器で回す（式の長さ・木の高さ・再帰の上限の境界を含む）。
// 値は報告なしの resolve と、報告を出す resolveReporting の両方で比べ、
// 報告（issues）は resolveReporting で両実装と同じ code・場所になることを確かめる（画面のテストの実行器が使う。#1067）。
const TABLE_DIR = new URL("../../../schema/samples/expressions/", import.meta.url);
const TABLES = readdirSync(TABLE_DIR)
  .filter((f) => f.endsWith(".json"))
  .map((f) => f.slice(0, -".json".length))
  .sort();
/** 表のアプリの関数（両実装のテストの testFunctions と同じ。append・filter は組み込みが先に引かれることを確かめる）。 */
const APP_FUNCTIONS: Record<string, (args: Json[]) => Json> = {
  double: (args) => (args.length === 1 && typeof args[0] === "number" ? args[0] * 2 : null),
  append: () => "app",
  filter: () => "app",
};

test("共有の表（5 節・3 節・16 節）を見本の評価器で回す", () => {
  let checked = 0;
  let issuesChecked = 0;
  for (const name of TABLES) {
    const before = checked;
    const table = JSON.parse(readFileSync(new URL(`../../../schema/samples/expressions/${name}.json`, import.meta.url), "utf8")) as {
      scope: Scope;
      strings?: Record<string, string>;
      cases: { template: string; expect: Json; issues?: string[] }[];
    };
    const strings = table.strings ?? {};
    for (const row of table.cases) {
      const label = `${name}: ${row.template.length > 80 ? `${row.template.slice(0, 40)}…（${row.template.length} 文字）` : row.template}`;
      const reported: string[] = [];
      const value = resolveReporting(row.template, table.scope, { functions: APP_FUNCTIONS, strings: (k) => (Object.hasOwn(strings, k) ? (strings[k] as string) : null) }, "x", (code) => reported.push(code));
      assert.deepEqual(value, row.expect, label);
      // 報告は順のまま比べる（画面のテストの issues は順まで比べる）。書いていない行は報告なし。
      assert.deepEqual(reported, row.issues ?? [], `${label} の報告`);
      if (row.issues !== undefined) issuesChecked++;
      // 描画の見本（報告なし・アプリの関数と t() は null）も、それらを使わない行は同じ値。
      if (!/\b(double|t)\(/.test(row.template)) assert.deepEqual(resolve(row.template, table.scope), row.expect, `${label}（見本）`);
      checked++;
    }
    assert.ok(checked > before, `${name}: 回した行が 0`);
  }
  assert.ok(checked > 250, `回した行 ${checked}`);
  assert.ok(issuesChecked > 0, "報告を比べた行が 0");
});

test("resolve: 全体が 1 つの式なら値、混ざれば文字列", () => {
  assert.deepEqual(resolve("${state.items}", scope), scope.state.items);
  assert.equal(resolve("${state.adding}", scope), false);
  assert.equal(resolve("カートに入れる ¥${state.quantity * 520}", scope), "カートに入れる ¥1040");
  assert.equal(resolve("${state.nothing}さん", scope), "さん");
  assert.equal(resolve("そのまま", scope), "そのまま");
  assert.equal(resolve(3, scope), 3);
  assert.equal(resolve(undefined, scope), undefined);
});

test("embedText: 3 節の埋め込みの形", () => {
  assert.equal(embedText(null), "");
  assert.equal(embedText(true), "true");
  assert.equal(embedText(1.5), "1.5");
  assert.equal(embedText({ b: 1, a: [2, { d: 1, c: 2 }] }), '{"a":[2,{"c":2,"d":1}],"b":1}');
  assert.equal(embedText({ b: 1, "10": 2, "9": 3 }), '{"10":2,"9":3,"b":1}');
});

test("segments: $${ は文字、文字列の中の } は式の続き、閉じていなければ文字のまま", () => {
  assert.deepEqual(segments("$${a}"), [{ kind: "text", text: "${a}" }]);
  assert.deepEqual(segments("a${'x}y'}b"), [{ kind: "text", text: "a" }, { kind: "expression", source: "'x}y'" }, { kind: "text", text: "b" }]);
  assert.deepEqual(segments("abc ${state.x"), [{ kind: "text", text: "abc ${state.x" }]);
  assert.deepEqual(segments("が${1}❤️"), [{ kind: "text", text: "が" }, { kind: "expression", source: "1" }, { kind: "text", text: "❤️" }]);
});

test("readStatePath: bind のパスを式を組まずにたどる", () => {
  const state = { a: { b: [10, { c: "が" }] }, "x ?? 2": 1 };
  assert.equal(readStatePath(state, "a.b.0"), 10);
  assert.equal(readStatePath(state, "a.b.1.c"), "が");
  assert.equal(readStatePath(state, "a.b.2"), null);
  assert.equal(readStatePath(state, "a.constructor"), null);
  assert.equal(readStatePath(state, "x ?? 2"), null);
  assert.equal(readStatePath(state, "a..b"), null);
  assert.equal(readStatePath(state, ""), null);
  assert.equal(readStatePath(state, 3), null);
  assert.equal(readStatePath(undefined, "a"), null);
});

test("知らない関数・Object の組み込みの名前は null（関数の表を引き違えない）", () => {
  assert.equal(evaluate("toString(1)", {}), null);
  assert.equal(evaluate("constructor('が')", {}), null);
  assert.equal(evaluate("hasOwnProperty('a')", {}), null);
  assert.equal(evaluate("nope(1)", {}), null);
  assert.equal(evaluate("uppercase('aé❤️')", {}), "AÉ❤️");
  assert.equal(evaluate("uppercase('a', 'b')", {}), null);
});

test("resolveReporting: 構文の報告を先に、評価の報告を後に出し、__proto__ のキーも残す（両実装の JsonUIBinding と同じ）", () => {
  const reported: string[] = [];
  const report = (code: string, at: string) => reported.push(`${code}@${at}`);
  assert.equal(resolveReporting("${foo()} ${(}", {}, {}, "v", report), " ");
  assert.deepEqual(reported, ["expressionSyntax@v", "unknownFunction@v"]);
  reported.length = 0;
  const value = resolveReporting(JSON.parse('{"__proto__": {"x": "${1}"}, "b": "${state.n}"}') as Json, { state: { n: 2 } }, {}, "p", report);
  assert.deepEqual(Object.keys(value as object), ["__proto__", "b"]);
  assert.deepEqual((value as Record<string, Json>)["__proto__"], { x: 1 });
  assert.deepEqual(reported, []);
});

test("resolveReporting: 誤ったパターンの matches() は invalidPattern、文言の表が無い t() は missingString", () => {
  const reported: string[] = [];
  assert.equal(resolveReporting("${matches('abc', 'a')}", {}, {}, "m", (code) => reported.push(code)), false);
  assert.equal(resolveReporting("${matches('abc', '[')}", {}, {}, "m", (code) => reported.push(code)), null);
  assert.equal(resolveReporting("${t('k')}", {}, {}, "m", (code) => reported.push(code)), null);
  assert.deepEqual(reported, ["invalidPattern", "missingString"]);
});

test("matches() の照合の仕事量は 1 回の評価の中で合計し、埋め込みごとに数え直す（5.6 節）", () => {
  const text = "a".repeat(99_999);
  // 'a*' は 4 命令（split・a・jump・match）なので 1 回は (99,999 + 1) × 4 = 400,000。2,000,000 を超えるのは 6 回目。
  const many = Array.from({ length: 6 }, () => "matches(state.t, 'a*')").join(" && ");
  const reported: string[] = [];
  assert.equal(resolveReporting(`\${${many}}`, { state: { t: text } }, {}, "m", (code) => reported.push(code)), false);
  assert.deepEqual(reported, ["evaluationStepLimit"]);
  reported.length = 0;
  const few = Array.from({ length: 5 }, () => "matches(state.t, 'a*')").join(" && ");
  assert.equal(resolveReporting(`\${${few}} \${${few}}`, { state: { t: text } }, {}, "m", (code) => reported.push(code)), "true true");
  assert.deepEqual(reported, []);
});
