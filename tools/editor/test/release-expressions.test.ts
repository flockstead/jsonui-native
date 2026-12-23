// 公開の前の式の検査（src/release-expressions.ts、#1065）。読めない式・知らない関数・引数の数の違いを、能力表で見つける。
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import type { Json } from "../src/json.ts";
import { checkRelease, type CheckScreen } from "../src/release-check.ts";
import { BUILTIN_FUNCTIONS, checkExpression, checkExpressions } from "../src/release-expressions.ts";
import { evaluate, hasUnclosedExpression, MAX_LENGTH, previewFunctionNames, segments } from "../src/sample.ts";

/** 共有の式の表で両実装のテストが登録するアプリの関数（SharedTableTest の testFunctions）。 */
const APP_FUNCTIONS = new Set(["double", "append", "filter"]);

const screen = (name: string, document: unknown): CheckScreen => ({ name, document: document as Json });

test("読めない式を知らせる（構文の誤り・長さの上限は cap で通り cap+1 で落ちる）", () => {
  assert.deepEqual(checkExpression("state.a +").map((i) => i.kind), ["expression"]);
  assert.deepEqual(checkExpression("(1"), [{ kind: "expression", message: "式 ${(1} を読めない（構文が誤っている：式が途中で終わっている）。両 OS で null になる" }]);
  assert.deepEqual(checkExpression(""), [{ kind: "expression", message: "式 ${} を読めない（構文が誤っている：式が途中で終わっている）。両 OS で null になる" }]);
  const atCap = `'${"あ".repeat(MAX_LENGTH - 2)}'`;
  assert.equal(atCap.length, MAX_LENGTH);
  assert.deepEqual(checkExpression(atCap), []);
  const overCap = `'${"あ".repeat(MAX_LENGTH - 1)}'`;
  assert.match(checkExpression(overCap)[0]?.message ?? "", /長さが上限（2048）を超えている/);
  // 日本語・絵文字・結合文字の文字列は読める。
  assert.deepEqual(checkExpression("length('❤️が') + 1"), []);
});

test("読めない式は、誤りの見つかった所と、よくある書き違いの手がかりを出す（#1482）", () => {
  const why = (source: string) => /を読めない（(.*)）。両 OS/.exec(checkExpression(source)[0]?.message ?? "")?.[1];
  // 配列のリテラル：添字の [ ではなく、?? の後の [ を指す。
  assert.equal(why("state.xs ?? []"), "13 文字目の「[」で構文が誤っている。式に配列のリテラル `[…]` は書けない（`[` は添字 `a[i]` だけ）。空の既定値は書かず null のままにする（list の items は null なら項目なし）");
  assert.match(why("state.slots[state.date] ?? []") ?? "", /^28 文字目の「\[」/);
  assert.match(why("state.a ?? {}") ?? "", /^12 文字目の「\{」で構文が誤っている。式にオブジェクトのリテラル/);
  assert.match(why('state.a == "x"') ?? "", /^12 文字目の「"」.*`'` で囲む/);
  assert.match(why("state.a = 1") ?? "", /^9 文字目の「=」.*`==`/);
  assert.match(why("state.a & state.b") ?? "", /^9 文字目の「&」.*`&&`/);
  // 手がかりの無い誤りは位置だけ。位置はコードポイントで数える（絵文字・結合文字を 1 つずつ）。
  assert.equal(why("'😀' 1"), "5 文字目の「1」で構文が誤っている");
  assert.equal(why("'か\u3099' ]"), "6 文字目の「]」で構文が誤っている");
  assert.equal(why("'abc"), "1 文字目の「'」で構文が誤っている");
  assert.equal(why("state.0a"), "7 文字目の「0」で構文が誤っている");
  // 入れ子の上限は位置を出さない。
  assert.equal(why(`${"(".repeat(300)}1${")".repeat(300)}`), "入れ子が深すぎる");
});

test("知らない関数を知らせる（アプリの関数を渡したら通す。同じ名前は 1 式に 1 回）", () => {
  assert.deepEqual(checkExpression("formatPrice(1) + formatPrice(2)"), [{ kind: "function", message: "formatPrice は組み込みの関数に無い（アプリが登録していなければ null）" }]);
  assert.deepEqual(checkExpression("formatPrice(1)", new Set(["formatPrice"])), []);
  assert.deepEqual(checkExpression("formatPrce(1)", new Set(["formatPrice"])), [{ kind: "function", message: "formatPrce は組み込みの関数にもアプリの関数にも無い（いつも null）" }]);
  // Object の組み込みの名前を関数の表と取り違えない。
  assert.deepEqual(checkExpression("toString(1)").map((i) => i.kind), ["function"]);
  // 評価しない枝の中も見る。
  assert.deepEqual(checkExpression("true ? 1 : lenght(state.a)").map((i) => i.message), ["lenght は組み込みの関数に無い（アプリが登録していなければ null）"]);
});

test("組み込みの関数の引数の数の違いを知らせる（下限-1・下限・上限・上限+1）", () => {
  assert.deepEqual(checkExpression("slice(state.a)").map((i) => i.message), ["slice を引数 1 個で呼んでいるが、引数は 2〜3 個（いつも null）"]);
  assert.deepEqual(checkExpression("slice(state.a, 1)"), []);
  assert.deepEqual(checkExpression("slice(state.a, 1, 2)"), []);
  assert.deepEqual(checkExpression("slice(state.a, 1, 2, 3)").map((i) => i.message), ["slice を引数 4 個で呼んでいるが、引数は 2〜3 個（いつも null）"]);
  assert.deepEqual(checkExpression("length()").map((i) => i.message), ["length を引数 0 個で呼んでいるが、引数は 1 個（いつも null）"]);
  // t は上限なし。
  assert.deepEqual(checkExpression("t('k', 1, 2, 3, 4)"), []);
  assert.deepEqual(checkExpression("t()").map((i) => i.message), ["t を引数 0 個で呼んでいるが、引数は 1 個以上（いつも null）"]);
});

test("関数の引数・添字の中の括弧も入れ子の段に数える（254 段は読め、255 段は深すぎる。5.5 節）", () => {
  const nested = (n: number, head: string, tail: string, inner: string) => `${head}${"(".repeat(n)}${inner}${")".repeat(n)}${tail}`;
  assert.deepEqual(checkExpression(nested(254, "length(", ")", "'a'")), []);
  assert.deepEqual(checkExpression(nested(255, "length(", ")", "'a'")).map((i) => i.kind), ["expression"]);
  assert.deepEqual(checkExpression(nested(254, "state[", "]", "'name'")), []);
  assert.deepEqual(checkExpression(nested(255, "state[", "]", "'name'")).map((i) => i.kind), ["expression"]);
});

test("両実装が式として読まない所（state の初めの値・部品の args の既定値・target・style）は見ない", () => {
  const doc = {
    state: { a: "${", b: "${foo(1)}" },
    components: { card: { args: { label: "${" }, body: { type: "text", props: { text: "${args.label}" } } } },
    body: { type: "button", props: { label: "${lenght(state.a)}" }, onTap: [
      { type: "scrollTo", target: "${" },
      { type: "alert", title: "t", style: "${" },
      { type: "haptic", style: "${" },
      { type: "swipeCard", target: "${", direction: "right" },
    ] },
  };
  assert.deepEqual(checkExpressions(doc as unknown as Json).map((i) => i.path), ["/body/props/label"]);
});

test("画面の中の式を場所付きで集め、公開の前の検査に出す（骨格も見る）", () => {
  const doc = {
    state: { a: [] },
    body: { type: "column", children: [
      { type: "text", props: { text: "合計 ${formatNumber(state.a, 1, 2)} 円 / ${state.a +}" } },
      { type: "button", props: { label: "OK" }, onTap: [{ type: "setState", path: "a", value: "${append(state.a)}" }] },
      { type: "text", props: { text: "閉じていない ${ は文字のまま" } },
      { type: "text", props: { text: "$${ は文字" } },
    ] },
  };
  assert.deepEqual(checkExpressions(doc as unknown as Json).map((i) => `${i.kind} ${i.path}`), [
    "function /body/children/0/props/text",
    "expression /body/children/0/props/text",
    "function /body/children/1/onTap/0/value",
    "expression /body/children/2/props/text",
  ]);
  const issues = checkRelease([screen("home", doc)], { tabs: [{ id: "h", route: "home", title: "${t()}" }] }, { checkRoutes: false });
  assert.deepEqual(issues.filter((i) => i.kind === "function" || i.kind === "expression").map((i) => `${i.kind} ${i.screen ?? "(app)"} ${i.path}`), [
    "function home /body/children/0/props/text",
    "expression home /body/children/0/props/text",
    "function home /body/children/1/onTap/0/value",
    "expression home /body/children/2/props/text",
    "function (app) /tabs/0/title",
  ]);
});

// 共有の表（両実装が読む schema/samples/expressions）と突き合わせる：両実装が構文・上限で報告する式だけを「読めない」とし、
// unknownFunction を報告する式は「知らない関数」として知らせる。検査が実装より厳しすぎ・甘すぎないことを確かめる。
test("共有の式の表と食い違わない（読めない式・知らない関数）", () => {
  const dir = new URL("../../../schema/samples/expressions/", import.meta.url);
  const parseCodes = new Set(["expressionSyntax", "expressionTooLong", "expressionTooDeep"]);
  let checked = 0;
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".json"))) {
    const table = JSON.parse(readFileSync(new URL(file, dir), "utf8")) as { cases: Array<{ template?: string; issues?: Array<string | { code: string }> }> };
    for (const row of table.cases) {
      if (typeof row.template !== "string") continue;
      const codes = new Set((row.issues ?? []).map((i) => (typeof i === "string" ? i : i.code)));
      // 表の scope が登録するアプリの関数（SharedTableTest の testFunctions）。
      const found = segments(row.template).flatMap((part) => (part.kind === "expression" ? checkExpression(part.source, APP_FUNCTIONS) : []));
      const unreadable = found.some((i) => i.kind === "expression") || hasUnclosedExpression(row.template);
      assert.equal(unreadable, [...codes].some((c) => parseCodes.has(c)), `${file}: ${row.template.slice(0, 80)}`);
      const unknown = found.some((i) => i.kind === "function" && i.message.includes("無い"));
      if (!unreadable) assert.equal(unknown, codes.has("unknownFunction"), `${file}: ${row.template.slice(0, 80)}`);
      // 引数の数は、両実装のテスト（CapabilitiesTest）が能力表の見本で確かめる。
      checked++;
    }
  }
  assert.ok(checked > 5000, `表の行が少ない: ${checked}`);
});

test("能力表の組み込み関数は仕様のとおりで、見本の評価器の関数はすべて能力表にある", () => {
  for (const name of previewFunctionNames()) assert.ok(BUILTIN_FUNCTIONS.has(name), `${name} が schema/capabilities.json に無い`);
  // 5.4 節の表に書いた関数（`name(` の形）と能力表の名前が一致する。
  const spec = readFileSync(new URL("../../../docs/spec/schema-v1.md", import.meta.url), "utf8");
  const section = spec.slice(spec.indexOf("### 5.4 関数"), spec.indexOf("### 5.5 上限"));
  const inSpec = new Set([...section.matchAll(/^\| `([a-zA-Z]+)\(/gm), ...section.matchAll(/ \/ `([a-zA-Z]+)\(/g), ...section.matchAll(/・`([a-zA-Z]+)\(/g)].map((m) => m[1] as string));
  assert.deepEqual([...inSpec].sort(), [...BUILTIN_FUNCTIONS.keys()].sort());
  for (const f of BUILTIN_FUNCTIONS.values()) {
    assert.ok(Number.isInteger(f.minArgs) && f.minArgs >= 0, f.name);
    assert.ok(f.maxArgs === null || (Number.isInteger(f.maxArgs) && f.maxArgs >= f.minArgs), f.name);
    assert.match(f.since, /^\d+\.\d+\.\d+$/, f.name);
  }
});

test("見本の評価器も能力表の見本で、範囲の中は null でなく、範囲の外は null（両実装と同じ判定）", () => {
  const table = JSON.parse(readFileSync(new URL("../../../schema/capabilities.json", import.meta.url), "utf8")) as {
    exampleScope: { state: Json };
    functions: Array<{ name: string; minArgs: number; maxArgs: number | null; example: string[] }>;
  };
  const scope = { state: table.exampleScope.state };
  const preview = new Set(previewFunctionNames());
  let checked = 0;
  for (const f of table.functions) {
    assert.ok(f.example.length >= f.minArgs && (f.maxArgs === null || f.example.length === f.maxArgs), `${f.name} の example の数`);
    if (!preview.has(f.name)) continue;
    const call = (n: number) => evaluate(`${f.name}(${Array.from({ length: n }, (_, i) => f.example[Math.min(i, f.example.length - 1)]).join(", ")})`, scope);
    for (let n = f.minArgs; n <= f.example.length; n++) assert.notEqual(call(n), null, `${f.name}/${n}`);
    for (const n of [f.minArgs - 1, f.maxArgs === null ? -1 : f.maxArgs + 1]) if (n >= 0) assert.equal(call(n), null, `${f.name}/${n}`);
    checked++;
  }
  assert.ok(checked >= 10);
});

test("日本語の画面で、月の名前・曜日・午前午後の書式を言語なしで formatDate に渡したら知らせる（#1544）", () => {
  const screen = (expr: string, text = "お届け日"): Json => ({ version: 1, body: { type: "column", children: [{ type: "text", props: { text } }, { type: "text", props: { text: `\${${expr}}` } }] } });
  const found = (expr: string, text?: string) => checkExpressions(screen(expr, text)).filter((i) => i.message.startsWith("formatDate の書式"));
  assert.equal(found("formatDate(state.d, 'yMMMdEEE')").length, 1);
  assert.equal(found("formatDate(state.d, 'M/d(E)', null)").length, 1);
  assert.equal(found("formatDate(state.d, 'h:mm a')").length, 1);
  assert.match(found("formatDate(state.d, 'yMMMdEEE')")[0]!.message, /'ja' か env\.locale/);
  // 言語を渡した・数字だけの書式・'…' の中の字・英語だけの画面は知らせない。
  assert.equal(found("formatDate(state.d, 'yMMMdEEE', 'ja')").length, 0);
  assert.equal(found("formatDate(state.d, 'M/d(E)', env.locale)").length, 0);
  assert.equal(found("formatDate(state.d, 'yyyy/MM/dd HH:mm')").length, 0);
  assert.equal(found("formatDate(state.d, 'yyyy年M月d日')").length, 0);
  assert.equal(found("formatDate(state.d, 'yMMMdEEE')", "Delivery date").length, 0);
  // 入れ子の中も見る。
  assert.equal(found("state.d == null ? '' : 'x' + formatDate(state.d, 'E')").length, 1);
});
