// 公開の前の検査：式の値の型の食い違い（src/release-values.ts、#1064）。式言語は暗黙の変換をしないので、型の合わない演算は
// 両 OS で黙って null か false になる。
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { test } from "node:test";
import capabilities from "../../../schema/capabilities.json" with { type: "json" };
import type { Json } from "../src/json.ts";
import { checkRelease } from "../src/release-check.ts";
import { checkValues, inferTypes, stateTypes, T_ANY, T_NULL, T_NUMBER, T_STRING, typeOfValue, VALUE_PARAMS, VALUE_RESULTS } from "../src/release-values.ts";
import { parseExpression, segments } from "../src/sample.ts";

const text = (value: string): Json => ({ type: "text", props: { text: value } });
const screen = (state: Json, ...nodes: Json[]): Json => ({ state, body: { type: "column", children: nodes } });
const found = (doc: Json): string[] => checkValues(doc).map((i) => `${i.path} ${i.message}`);
const count = (doc: Json): number => checkValues(doc).length;

test("数と文字を + でつなぐ式を知らせる（いつも null）。数どうし・文字どうし・埋め込みは通す", () => {
  const state = { price: 1200, name: "シャツ" };
  const issues = found(screen(state, text("${'¥' + state.price}")));
  assert.equal(issues.length, 1);
  assert.match(issues[0] ?? "", /^\/body\/children\/0\/props\/text '¥'（文字）と state\.price（数）を \+ でつないでいる.*埋め込む/);
  assert.equal(count(screen(state, text("${state.price + '円'}"))), 1);
  assert.equal(count(screen(state, text("${state.price + 100}"), text("${state.name + 'さん'}"), text("¥${state.price}"), text("${'¥' + formatNumber(state.price)}"))), 0);
});

test("比べられない組を < で比べる式・型の違う値を == で比べる式を知らせる", () => {
  const state = { qty: 1, size: "M", open: false };
  assert.match(found(screen(state, text("${state.qty > '3' ? 'many' : 'few'}")))[0] ?? "", /state\.qty（数）と '3'（文字）を > で比べている.*いつも false/);
  assert.match(found(screen(state, text("${state.qty == '1'}")))[0] ?? "", /を == で比べているが、型が違うので いつも false/);
  assert.match(found(screen(state, text("${state.open != 'true'}")))[0] ?? "", /いつも true/);
  assert.equal(count(screen(state, text("${state.qty >= 3}"), text("${state.size == 'M'}"), text("${state.size < 'S'}"), text("${state.qty == null}"), text("${formatDate(state.missing, 'y') ?? '-'}"))), 0);
});

test("文字の数を計算する式・数でない値の - を知らせる。toNumber を通せば通す", () => {
  const state = { qtyText: "2", qty: 2 };
  assert.match(found(screen(state, text("${state.qtyText * 2}")))[0] ?? "", /を \* で計算しているが.*toNumber/);
  assert.equal(count(screen(state, text("${-state.qtyText}"))), 1);
  assert.equal(count(screen(state, text("${toNumber(state.qtyText) * 2}"), text("${-state.qty}"), text("${state.qty % 2}"))), 0);
});

test("組み込みの関数に取れない型しか来ない引数を知らせる", () => {
  const state = { name: "a", price: 1, tags: ["x"] };
  assert.match(found(screen(state, text("${formatNumber(state.name)}")))[0] ?? "", /formatNumber の 1 つ目の引数 state\.name は文字だが、数しか取らない/);
  assert.equal(count(screen(state, text("${uppercase(state.price)}"))), 1);
  assert.equal(count(screen(state, text("${append(state.name, 1)}"))), 1);
  assert.equal(count(screen(state, text("${formatNumber(state.price, 2)}"), text("${append(state.tags, 'y')}"), text("${append(state.none, 'y')}"), text("${length(state.tags)}"), text("${myFunction(state.name) + 1}"))), 0);
});

test("1 つの誤りは外側の演算で重ねて知らせない", () => {
  assert.equal(count(screen({ price: 1 }, text("${(state.price + '円') + '（税込）' == 'x'}"))), 1);
});

test("state の型は初めの値に setState・bind・scrollState が書く値を重ねる", () => {
  // 書く値の式が state を読む（増えなくなるまで回す）。count は数のまま。
  const counter = (value: Json) => ({ type: "button", props: { title: "+" }, onTap: [{ type: "setState", path: "count", value }] });
  assert.equal(count(screen({ count: 0 }, counter("${state.count + 1}"), text("${state.count * 2}"))), 0);
  // 文字を書く所があれば、数とも文字ともなる（どちらかの組で成り立つので知らせない）。
  assert.equal(count(screen({ count: 0 }, counter("reset"), text("${state.count * 2 + state.count}"))), 0);
  // 初めの値が文字で、足し算の結果を書き戻す: 書く所で 1 回だけ知らせる。
  assert.equal(count(screen({ count: "0" }, counter("${state.count + 1}"))), 1);
  // 入力の bind は部品の書く型を書く（textField は文字）。種類の分からない bind は何でも書きうる。
  assert.equal(count(screen({ qty: 1 }, { type: "textField", props: { bind: "qty" } }, text("${state.qty * 2}"))), 0);
  assert.match(found(screen({ qty: "1" }, { type: "textField", props: { bind: "qty" } }, text("${state.qty * 2}")))[0] ?? "", /toNumber/);
  assert.equal(count(screen({ qty: "1" }, { type: "pager", props: { bind: "qty" } }, text("${state.qty * 2}"))), 0);
  assert.equal(count(screen({ on: "x" }, { type: "toggle", props: { bind: "f" } }, text("${state.f + 1}"))), 1);
  assert.equal(count(screen({}, { type: "slider", props: { bind: "v" } }, text("${state.v + 'x'}"))), 1);
  assert.equal(count(screen({}, { type: "slider", props: { bind: "v", range: true } }, text("${state.v + 1}"))), 1);
  const picker = (options: Json): Json => ({ type: "picker", props: { bind: "p", options } });
  assert.equal(count(screen({}, picker([{ value: 1, label: "a" }]), text("${state.p + 'x'}"))), 1);
  assert.equal(count(screen({}, picker([{ value: 1, label: "a" }, { value: "b", label: "b" }]), text("${state.p + 'x'}"))), 0);
  assert.equal(count(screen({}, picker("${data.o.value}"), text("${state.p + 'x'}"))), 0);
  assert.equal(count(screen({}, picker([{ value: "a", label: "a" }, "${data.more}"]), text("${state.p * 2}"))), 0);
  // 式で組み立てた段のある bind は何でも書く（埋めた値の . で深い所にも書く）。
  assert.equal(count(screen({ form: { x: { y: 1 } } }, { type: "textField", props: { bind: "form.${data.key}" } }, text("${length(state.form.x.y)}"))), 0);
  // 頭を式で組み立てる setState があれば、state は見ない。
  assert.equal(count(screen({ qty: "1" }, counter("x"), { type: "button", onTap: [{ type: "setState", path: "${state.key}", value: 1 }] }, text("${state.qty * 2}"))), 0);
  // 式の段（`fav.${args.id}`）の中の `.` で切らない。fav の下は真偽になる。
  const fav = { type: "button", onTap: [{ type: "setState", path: "fav.${args.id}", value: "${state.fav[args.id] != true}" }] };
  assert.equal(count(screen({ fav: {} }, fav, text("${state.fav.p1 == true}"))), 0);
  // 上の段を丸ごと書くと、その下は何でもありうる。
  const replace = { type: "button", onTap: [{ type: "setState", path: "user", value: "${data.me.value}" }] };
  assert.equal(count(screen({ user: { age: "20" } }, replace, text("${state.user.age + 1}"))), 0);
  assert.equal(count(screen({ user: { age: "20" } }, text("${state.user.age + 1}"))), 1);
  // 初めの値の配列の中は見ない。
  assert.equal(count(screen({ items: [{ price: "1" }] }, text("${state.items.0.price + 1}"))), 0);
});

test("部品の束の部品が書く state も数える。中身の分からない部品を使う画面は state を見ない", () => {
  const doc = screen({ qty: 1 }, { type: "@component/qtyField" }, text("${state.qty + 'x'}"));
  const library = { components: { qtyField: { body: { type: "textField", props: { bind: "qty" } } } } };
  assert.equal(checkValues(doc, library).length, 0);
  assert.equal(checkRelease([{ name: "s", document: doc }], null, { checkRoutes: false, componentLibrary: library }).filter((i) => i.kind === "value").length, 0);
  // 束を渡さなければ、部品の中身が分からないので見ない。
  assert.equal(checkValues(doc).length, 0);
  // 束にあっても書かない部品なら知らせる。画面の components の部品の中の書く所も数える。
  assert.equal(checkValues(doc, { components: { qtyField: { body: { type: "text", props: { text: "x" } } } } }).length, 1);
  const own = { ...(doc as object), components: { qtyField: { body: { type: "textField", props: { bind: "qty" } } } } } as Json;
  assert.equal(checkValues(own).length, 0);
});

test("scrollState はオブジェクトを書く。深すぎてたどりきれない画面は state を見ない", () => {
  const scroll = { type: "scroll", scrollState: "sc", children: [] };
  assert.equal(count(screen({ sc: "x" }, scroll, text("${state.sc.scrolled == true}"))), 0);
  // scrollState が書かなければ sc は文字のままで、中は読めない（#1536）。
  assert.equal(count(screen({ sc: "x" }, text("${state.sc.scrolled == true}"))), 1);
  assert.equal(count(screen({ sc: "x" }, text("${state.sc == 1}"))), 1);
  let deep: Json = { type: "textField", props: { bind: "q" } };
  for (let i = 0; i < 300; i++) deep = { type: "column", children: [deep] };
  assert.equal(count(screen({ q: "1" }, deep, text("${state.q * 2}"))), 0);
});

test("書き込みの連鎖が長く、型が増えなくなるまで回しきれなければ state を見ない", () => {
  // a0 ← a1 ← … ← a20 と 1 段ずつ型が伝わる（a20 は文字、ほかは初め数）。
  const n = 20;
  const sets = Array.from({ length: n }, (_, i) => ({ type: "setState", path: `a${i}`, value: `\${state.a${i + 1}}` }));
  const state = Object.fromEntries(Array.from({ length: n + 1 }, (_, i) => [`a${i}`, i === n ? "s" : 1]));
  assert.equal(count(screen(state as Json, { type: "button", onTap: sets }, text("${state.a0 * 2 + state.a0}"))), 0);
  // 短い連鎖なら回しきって、文字が伝わったことが分かる（文字どうしの + は成り立つ）。
  const short = { a0: 1, a1: 1, a2: "s" };
  const tap = { type: "button", onTap: [{ type: "setState", path: "a0", value: "${state.a1}" }, { type: "setState", path: "a1", value: "${state.a2}" }] };
  assert.equal(count(screen(short, tap, text("${state.a0 + 'x'}"))), 0);
  assert.equal(count(screen(short, text("${state.a0 + 'x'}"))), 1);
});

test("?? と ?: の型", () => {
  assert.equal(count(screen({ n: 1 }, text("${(state.n ?? 0) + 'x'}"))), 1);
  // s が文字か null なら、?? の後は文字か数になり知らせない。null にならないなら ?? の右は使われない。
  const clear = { type: "button", onTap: [{ type: "setState", path: "s", value: null }] };
  assert.equal(count(screen({ s: "a" }, clear, text("${(state.s ?? 1) + 1}"))), 0);
  assert.equal(count(screen({ s: "a" }, text("${(state.s ?? 1) + 1}"))), 1);
  assert.equal(count(screen({ s: "a" }, text("${(state.missing ?? 1) + 'x'}"))), 1);
  assert.equal(count(screen({ f: true }, text("${(state.f ? 1 : 'a') + 1}"))), 0);
  assert.equal(count(screen({ f: true }, text("${(state.f ? 1 : 2) + 'a'}"))), 1);
});

test("isEmpty は真偽、言語・時差の引数は文字か null だけ。引数の数の違う呼び出しは null", () => {
  assert.equal(count(screen({ s: "a" }, text("${isEmpty(state.s, 1) + 1}"))), 0);
  assert.equal(count(screen({ s: "a" }, text("${isEmpty(state.s) + 1}"))), 1);
  assert.equal(count(screen({ s: "2026-01-01" }, text("${formatDate(state.s, 'y', 'ja', 9)}"))), 1);
  assert.equal(count(screen({ s: "2026-01-01T00:00:00Z" }, text("${relativeTime(state.s, 0, 1)}"))), 1);
  assert.equal(count(screen({ s: "2026-01-01" }, text("${formatDate(state.s, 'y', env.locale, null)}"))), 0);
});

test("data・env・項目・部品の args は型を決めない", () => {
  assert.equal(count(screen({}, text("${data.p.value.price + '円'}"), text("${env.locale * 2}"), text("${item.price > '3'}"), text("${args.n + 'x'}"))), 0);
});

test("state の初めの値・閉じた式で読めないものは見ない", () => {
  assert.equal(count({ state: { label: "${1 + 'a'}" }, body: text("${1 +") }), 0);
});

test("いつも真になる条件を知らせる（0・''・空の配列も真）", () => {
  const state = { count: 0, name: "", items: [], flag: false, maybe: null as Json };
  const node = (visible: string): Json => ({ type: "text", props: { text: "x" }, visible });
  assert.match(found(screen(state, node("${state.count}")))[0] ?? "", /visible の \$\{state\.count\} は数で、いつも真（.*> 0/);
  assert.match(found(screen(state, node("${length(state.items)}")))[0] ?? "", /いつも真/);
  assert.match(found(screen(state, node("${state.name}")))[0] ?? "", /isEmpty/);
  assert.equal(count(screen(state, node("${state.items}"))), 1);
  assert.equal(count(screen(state, { ...(node("${state.count}") as object), sticky: "${state.count}" } as Json)), 2);
  assert.equal(count(screen(state, { type: "button", onTap: [{ type: "if", condition: "${state.count}", then: [] }] })), 1);
  // 式の中の ?:・&&・||・!。
  assert.match(found(screen(state, text("${state.count ? 'あり' : 'なし'}")))[0] ?? "", /^\S+ \?: の state\.count は数で、いつも真/);
  assert.equal(count(screen(state, text("${state.name || '名無し'}"))), 1);
  assert.equal(count(screen(state, text("${!state.items}"))), 1);
  assert.equal(count(screen(state, text("${state.count && state.flag}"))), 1);
  // 真偽・null になりうる値・比べた結果・何でもの値・文字の中の埋め込みは通す。
  assert.equal(
    count(screen(state, node("${state.flag}"), node("${state.count > 0}"), node("${!isEmpty(state.items)}"), node("${state.maybe}"), node("${data.x.value}"), node("${item.ok}"), node("a${state.count}"), node("${toNumber(state.name)}"))),
    0,
  );
  // 取れない型を渡した length は null にもなるので、いつも真ではない（引数の誤りとして 1 件だけ）。
  assert.equal(count(screen({ n: 1 }, node("${length(state.n)}"))), 1);
});

test("入力の部品の bind の先に、部品が読めない型の初めの値・setState の定数を入れていれば知らせる", () => {
  const input = (type: string, props: Record<string, Json> = {}): Json => ({ type, props: { bind: "v", ...props } });
  const issues = checkValues(screen({ v: "true" }, input("toggle")));
  assert.deepEqual(issues.map((i) => i.path), ["/body/children/0/props/bind"]);
  assert.match(issues[0]?.message ?? "", /toggle の bind の state\.v に、初めの値か setState で文字を入れているが、toggle が読めるのはnullか真偽だけ/);
  assert.equal(count(screen({ v: "50" }, input("slider"))), 1);
  assert.equal(count(screen({ v: 50 }, input("slider", { range: true }))), 1);
  assert.equal(count(screen({ v: [10, 20] }, input("slider", { range: true }))), 0);
  assert.equal(count(screen({ v: [10, 20] }, input("slider", { range: "${state.r}" }))), 0);
  assert.equal(count(screen({ v: ["a"] }, input("textField"))), 1);
  assert.equal(count(screen({ v: { a: 1 } }, input("picker"))), 1);
  assert.equal(count(screen({ v: 20261201 }, input("datePicker"))), 1);
  assert.equal(count(screen({ v: "2026-12-01" }, input("calendar", { range: true }))), 1);
  // 表の並べ替えの状態は {column, descending}。
  assert.equal(count(screen({ v: 0 }, input("table"))), 1);
  assert.equal(count(screen({ v: { column: 0, descending: false } }, input("table"))), 0);
  assert.equal(count(screen({}, input("table"))), 0);
  // setState の定数も見る。式で書く値・null・合う型は通す。
  const set = (value: Json): Json => ({ type: "button", onTap: [{ type: "setState", path: "v", value }] });
  assert.equal(count(screen({ v: false }, input("toggle"), set("off"))), 1);
  assert.equal(count(screen({ v: false }, input("toggle"), set(null), set(true), set("${!state.v}"))), 0);
  assert.equal(count(screen({ v: 1 }, input("textField"), input("slider"), input("picker"))), 0);
  assert.equal(count(screen({}, input("toggle"), input("datePicker"), input("calendar"))), 0);
  // 書く先を式で組み立てる bind・初めの値の配列の中は見ない。
  assert.equal(count(screen({ v: "x" }, { type: "toggle", props: { bind: "v.${state.k}" } })), 0);
  assert.equal(count(screen({ rows: [{ on: "x" }] }, { type: "toggle", props: { bind: "rows.0.on" } })), 0);
});

test("能力表の関数は全部、結果の型を持つ。引数の型は能力表の引数の数を超えない", () => {
  const functions = capabilities.functions as Array<{ name: string; maxArgs: number | null }>;
  assert.deepEqual(Object.keys(VALUE_RESULTS).sort(), functions.map((f) => f.name).sort());
  for (const [name, params] of Object.entries(VALUE_PARAMS)) {
    const f = functions.find((x) => x.name === name);
    assert.ok(f !== undefined, name);
    assert.ok(f.maxArgs === null || params.length <= f.maxArgs, name);
  }
});

// 両実装が読む共有の表（schema/samples/expressions）と突き合わせる：表の scope の state を初めの値にして推した型は、
// 表の期待値の型を必ず含み、知らせた式の期待値は null か真偽（黙って消える）だけ（?? や配列の関数で null を受け止める式を除く）。
test("推した型は共有の表の期待値の型を含み、知らせた式は表でも null か真偽になる", () => {
  const dir = new URL("../../../schema/samples/expressions/", import.meta.url);
  let checked = 0;
  let flagged = 0;
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".json"))) {
    const table = JSON.parse(readFileSync(new URL(file, dir), "utf8")) as { scope?: { state?: Json }; cases?: Array<{ template?: string; expect?: Json }> };
    const state = stateTypes({ state: table.scope?.state ?? {} });
    for (const row of table.cases ?? []) {
      if (typeof row.template !== "string") continue;
      const parts = segments(row.template);
      const only = parts.length === 1 ? parts[0] : undefined;
      if (only?.kind !== "expression") continue;
      const ast = parseExpression(only.source);
      if (ast === null) continue;
      const { types, problems } = inferTypes(ast, state);
      const expect = typeOfValue(row.expect);
      assert.ok((types & expect) === expect, `${file}: ${row.template} の期待値 ${JSON.stringify(row.expect)} が推した型に無い`);
      if (problems.length > 0) {
        flagged++;
        // `?? '-'`・`? :` で null を受け止める式（表にある守りの書き方）は、全体の値を見ない。
        // 配列の関数は 1 つ目の引数の null を空の配列として読むので、中の null を受け止める。
        if (only.source.includes("?") || /\b(append|remove|toggle|concat|slice|move|filter|sortBy)\(/.test(only.source)) continue;
        assert.ok(row.expect === null || typeof row.expect === "boolean", `${file}: ${row.template} を知らせたが、期待値は ${JSON.stringify(row.expect)}`);
      }
      checked++;
    }
  }
  assert.ok(checked > 1000, `回した行 ${checked}`);
  assert.ok(flagged > 20, `知らせた行 ${flagged}`);
});

test("ライブラリの見本の画面はどれも型の食い違いが無い（checkRelease の value）", () => {
  const root = new URL("../samples/", import.meta.url);
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const path = `${dir}/${name}`;
      return statSync(path).isDirectory() ? walk(path) : path.endsWith(".json") ? [path] : [];
    });
  const screens = walk(root.pathname).map((path) => ({ name: path, document: JSON.parse(readFileSync(path, "utf8")) as Json }));
  assert.ok(screens.length >= 60);
  assert.deepEqual(checkRelease(screens, null, { checkRoutes: false }).filter((i) => i.kind === "value"), []);
});

test("型の組の基本", () => {
  assert.equal(stateTypes({ state: { a: 1 } }).at(["a"]), T_NUMBER);
  assert.equal(stateTypes({ state: { a: 1 } }).at(["b"]), T_NULL);
  assert.equal(stateTypes({ state: { a: 1 }, body: { type: "textField", props: { bind: "a" } } }).at(["a"]), T_NUMBER | T_STRING);
  assert.equal(stateTypes({ state: { a: "x" }, body: { type: "pager", props: { bind: "a" } } }).at(["a"]), T_ANY);
  assert.equal(stateTypes({ state: { a: "x" } }).at(["a"]) & T_STRING, T_STRING);
});

test("文字・数・真偽にしかならない state のメンバを読む式を知らせる（#1536）。null・配列・オブジェクト・決めきれない値は通す", () => {
  // 失敗の理由を文字で写した後に .text で読む誤り。
  const failed = screen(
    { err: null, n: 3, on: true, obj: { a: 1 } },
    { type: "button", props: { title: "送る" }, onTap: { type: "setState", path: "err", value: "在庫なし 📦" } },
    text("${state.err.text}"),
  );
  assert.deepEqual(found(failed), ["/body/children/1/props/text state.err はnullか文字で、state.err.text は読めない（中を持つのは配列・オブジェクトだけ。いつも null）"]);
  assert.match(found(screen({ n: 3 }, text("${state.n.value}")))[0] ?? "", /state\.n は数で、state\.n\.value は読めない/);
  assert.match(found(screen({ on: true }, text("${state['on']['x']}")))[0] ?? "", /state\['on'\] は真偽で、state\['on'\]\['x'\] は読めない/);
  // 深い並びは最初の 1 か所だけ。
  assert.equal(count(screen({ s: "が" }, text("${state.s.a.b}"))), 1);
  assert.equal(count(screen({ obj: { a: 1 }, list: [], x: null }, text("${state.obj.a} ${state.obj.b} ${state.list.0} ${state.x.y} ${state.missing.y}"))), 0);
  // 決めきれない値（data から写した文字）は知らせない。
  const copied = screen(
    { err: null },
    { type: "button", props: { title: "送る" }, onTap: { type: "setState", path: "err", value: "${data.r.value.message}" } },
    text("${state.err.text}"),
  );
  assert.equal(count(copied), 0);
});
