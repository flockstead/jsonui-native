import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { Json, JsonObject } from "../src/json.ts";
import { componentName, componentNames, expandForPreview, makeComponent, MAX_COMPONENT_DEPTH, readsCallerLocals, setComponentArgs, uniqueComponentName } from "../src/components.ts";
import { callerLocals, rewriteTemplate, type CallerLocal } from "../src/caller-locals.ts";
import { resolve } from "../src/sample.ts";
import { createValidator } from "../src/validate.ts";
import type { Path } from "../src/tree.ts";
import { componentView, writeBackComponent } from "../src/component-edit.ts";
import { outerArgReads } from "../src/caller-locals.ts";

const validate = createValidator(JSON.parse(readFileSync(new URL("../../../schema/jsonui.schema.json", import.meta.url), "utf8")) as Json);
const at = (...indices: number[]): Path => indices.map((index) => ({ slot: "children", index }));
const t = (text: string): JsonObject => ({ type: "text", props: { text } });

test("名前は @component/ の後ろ（空・絵文字・結合文字もそのまま）", () => {
  assert.equal(componentName("@component/row"), "row");
  assert.equal(componentName("@component/"), "");
  assert.equal(componentName("@component/が❤️"), "が❤️");
  assert.equal(componentName("text"), null);
  assert.equal(componentName(3), null);
});

test("展開: args は使う側の見本の値、書かない引数は既定値、item は中から見えない", () => {
  const components: JsonObject = { row: { args: { title: "無題", price: 0 }, body: { type: "text", props: { text: "${args.title}" }, visible: false } } };
  const use: JsonObject = { type: "@component/row", args: { title: "${item.name}", extra: 1 } };
  const expanded = expandForPreview(components, use, { state: { n: 1 }, item: { name: "が❤️" }, index: 0 }, []);
  assert.ok(expanded !== null);
  assert.deepEqual(expanded.scope, { args: { title: "が❤️", price: 0 }, state: { n: 1 } });
  assert.equal(expanded.body.visible, undefined);
  assert.deepEqual(components.row, { args: { title: "無題", price: 0 }, body: { type: "text", props: { text: "${args.title}" }, visible: false } });
});

test("展開できない: 無い部品・自分を使う・深さの上限・body が部品", () => {
  const components: JsonObject = { a: { body: t("a") }, b: { body: { type: "@component/a" } } };
  assert.equal(expandForPreview(components, { type: "@component/z" }, {}, []), null);
  assert.equal(expandForPreview(components, { type: "@component/a" }, {}, ["a"]), null);
  assert.equal(expandForPreview(components, { type: "@component/b" }, {}, []), null);
  const stack = (n: number) => Array.from({ length: n }, (_, i) => `x${i}`);
  assert.ok(expandForPreview(components, { type: "@component/a" }, {}, stack(MAX_COMPONENT_DEPTH - 1)) !== null);
  assert.equal(expandForPreview(components, { type: "@component/a" }, {}, stack(MAX_COMPONENT_DEPTH)), null);
});

test("部品にする: body に移し、id・visible・sticky・transition は使う側に残す。スキーマに合う", () => {
  const document: JsonObject = {
    state: { show: true },
    body: { type: "column", children: [t("見出し"), { type: "row", id: "card", visible: "${state.show}", transition: "fade", props: { spacing: 8 }, children: [t("ＡＢＣ")] }] },
  };
  const result = makeComponent(document, at(1), "card");
  assert.ok(result !== null);
  assert.deepEqual(result.path, at(1));
  assert.deepEqual(result.document.components, { card: { body: { type: "row", props: { spacing: 8 }, children: [t("ＡＢＣ")] } } });
  assert.deepEqual((result.document.body as JsonObject).children, [t("見出し"), { type: "@component/card", id: "card", visible: "${state.show}", transition: "fade" }]);
  assert.deepEqual(validate(result.document), []);
  // 元のドキュメントは変えない。
  assert.equal((document.body as { children: JsonObject[] }).children[1]?.type, "row");
});

test("部品にできない: 根・ノード単体・既にある名前・空の名前・部品の使い方", () => {
  const document: JsonObject = { components: { x: { body: t("x") } }, body: { type: "column", children: [t("a"), { type: "@component/x" }] } };
  assert.equal(makeComponent(document, [], "root"), null);
  assert.equal(makeComponent({ type: "column", children: [t("a")] }, at(0), "a"), null);
  assert.equal(makeComponent(document, at(0), "x"), null);
  assert.equal(makeComponent(document, at(0), ""), null);
  assert.equal(makeComponent(document, at(1), "y"), null);
  assert.ok(makeComponent(document, at(0), "y") !== null);
});

// UTF-16 の順（😀 は代用対 D83D… なので U+FFFD より前）。
test("名前を重ならないようにする", () => {
  const document: JsonObject = { components: { row: { body: t("") }, row2: { body: t("") } }, body: t("") };
  assert.equal(uniqueComponentName(document, "row"), "row3");
  assert.equal(uniqueComponentName(document, "card"), "card");
  assert.equal(uniqueComponentName(document, ""), "component");
  assert.deepEqual(componentNames({ components: { "😀": {}, "\uFFFD": {}, b: {}, a: {} } }), ["a", "b", "😀", "\uFFFD"]);
});

test("引数を書く: 宣言に無いキーは書かない、空なら args を消す", () => {
  const document: JsonObject = { components: { row: { args: { title: "" }, body: t("${args.title}") } }, body: { type: "column", children: [{ type: "@component/row", args: { title: "a" } }] } };
  const next = setComponentArgs(document, at(0), { title: "カフェラテ ☕", nope: 1 });
  assert.ok(next !== null);
  assert.deepEqual((next.body as { children: Json[] }).children[0], { type: "@component/row", args: { title: "カフェラテ ☕" } });
  const cleared = setComponentArgs(document, at(0), {});
  assert.ok(cleared !== null);
  assert.deepEqual((cleared.body as { children: Json[] }).children[0], { type: "@component/row" });
  assert.equal(setComponentArgs(document, [], {}), null);
});

test("引数を書く: 部品の束の部品でも書け、使う所に前からある引数（slot など）は消さない", () => {
  // 画面に定義が無く、束にだけある部品（店の共通のコンポーネント）。
  const library: JsonObject = { shelf: { args: { title: "", sort: null, collection: null }, body: t("${args.title}") } };
  const use = { type: "@component/shelf", args: { title: "新着アイテム 🆕", sort: "new", slot: "s1" } };
  const document: JsonObject = { body: { type: "column", children: [use] } };
  const next = setComponentArgs(document, at(0), { title: "新着アイテム 🆕", sort: "new", slot: "s1", collection: "冬のセール", nope: 1 }, library);
  assert.ok(next !== null);
  assert.deepEqual((next.body as { children: Json[] }).children[0], { type: "@component/shelf", args: { title: "新着アイテム 🆕", sort: "new", slot: "s1", collection: "冬のセール" } });
  // 束を渡さないと宣言が分からないので、前からある引数だけ書く（新しい collection は書かない）。
  const without = setComponentArgs(document, at(0), { title: "セール", sort: "new", slot: "s1", collection: "wear" });
  assert.ok(without !== null);
  assert.deepEqual((without.body as { children: Json[] }).children[0], { type: "@component/shelf", args: { title: "セール", sort: "new", slot: "s1" } });
});

test("使う側の item・index を読むかを見る", () => {
  assert.equal(readsCallerLocals(t("${item.name}")), true);
  assert.equal(readsCallerLocals(t("${ index + 1 }")), true);
  assert.equal(readsCallerLocals(t("${state.item}")), false);
  assert.equal(readsCallerLocals(t("${args.items}")), false);
  assert.equal(readsCallerLocals(t("item")), false);
});

test("式の item・index だけを args に書き換える（メンバー名・文字列・ほかの名前・$${ は除く）", () => {
  const rename = (text: string) => {
    const found = new Set<CallerLocal>();
    return { text: rewriteTemplate(text, found, (name) => `args.${name}`), found: [...found] };
  };
  assert.deepEqual(rename("${item.name}"), { text: "${args.item.name}", found: ["item"] });
  assert.deepEqual(rename("${ index + 1 } 番目"), { text: "${ args.index + 1 } 番目", found: ["index"] });
  assert.deepEqual(rename("が❤️ ${item['名前']}・${index}"), { text: "が❤️ ${args.item['名前']}・${args.index}", found: ["item", "index"] });
  assert.deepEqual(rename("${f(item, index)}"), { text: "${f(args.item, args.index)}", found: ["item", "index"] });
  assert.deepEqual(rename("${'}' + item}"), { text: "${'}' + args.item}", found: ["item"] });
  assert.deepEqual(rename("${'it\\'s item' + item}"), { text: "${'it\\'s item' + args.item}", found: ["item"] });
  for (const same of ["${state.item}", "${state . index}", "${items}", "${item_1}", "${'item'}", "${state['item']}", "$${item}", "${item", "item", "${data.list.0}"]) {
    assert.deepEqual(rename(same), { text: same, found: [] }, same);
  }
  assert.deepEqual(rename("$$${item}"), { text: "$$${item}", found: [] });
  assert.deepEqual(rename("$$${item}${item}"), { text: "$$${item}${args.item}", found: ["item"] });
  assert.deepEqual(rename("が${index}"), { text: "が${args.index}", found: ["index"] });
  // 名前の次が ( なら関数の呼び出し（アプリが足した関数）。書き換えない。
  for (const call of ["${index(1)}", "${item (x)}"]) assert.deepEqual(rename(call), { text: call, found: [] }, call);
  assert.deepEqual(rename("${item ? index : 0}"), { text: "${args.item ? args.index : 0}", found: ["item", "index"] });
});

test("type が Object.prototype の名前でも落ちない", () => {
  for (const type of ["constructor", "toString", "hasOwnProperty", "__proto__"]) {
    assert.deepEqual(callerLocals({ type, props: { text: "${item}" } }), ["item"], type);
  }
});

test("部品にする: index だけを読むなら index だけを渡す。選んだ list は template を残して items を書き換える", () => {
  const document: JsonObject = {
    body: {
      type: "list",
      props: { items: "${state.rows}" },
      template: { type: "column", children: [t("${index}"), { type: "list", props: { items: "${item.tags}" }, template: t("${item}") }] },
    },
  };
  const onlyIndex = makeComponent(document, [{ slot: "template" }, { slot: "children", index: 0 }], "no");
  assert.ok(onlyIndex !== null);
  assert.deepEqual(onlyIndex.document.components, { no: { args: { index: null }, body: t("${args.index}") } });
  const inner = makeComponent(document, [{ slot: "template" }, { slot: "children", index: 1 }], "tags");
  assert.ok(inner !== null);
  assert.deepEqual(inner.document.components, { tags: { args: { item: null }, body: { type: "list", props: { items: "${args.item.tags}" }, template: t("${item}") } } });
  assert.deepEqual(validate(inner.document), []);
});

test("中の list・grid・pager の項目の置き場所の item は数えない（items・empty は外の item）", () => {
  assert.deepEqual(callerLocals({ type: "list", props: { items: "${item.children}" }, template: t("${item.name}"), empty: t("${index}") }), ["item", "index"]);
  assert.deepEqual(callerLocals({ type: "list", props: { items: "${state.rows}" }, template: t("${item.name}"), sectionHeader: t("${index}") }), []);
  assert.deepEqual(callerLocals({ type: "grid", props: { items: "${state.rows}" }, template: t("${item}") }), []);
  assert.deepEqual(callerLocals({ type: "pager", props: { items: "${state.rows}" }, template: t("${index}") }), []);
  assert.deepEqual(callerLocals(t("${state.x}")), []);
});

test("部品にする: 一覧の行の item・index を引数で渡し、見本で同じ値になる。スキーマに合う", () => {
  const row: JsonObject = {
    type: "column",
    visible: "${item.shown}",
    props: { spacing: 4 },
    children: [t("${index + 1}. ${item.name}"), { type: "list", props: { items: "${item.tags}" }, template: t("${item}") }],
    onTap: [{ type: "setState", path: "selected", value: "${item.id}" }],
  };
  const document: JsonObject = { state: { rows: [] }, body: { type: "list", props: { items: "${state.rows}" }, template: row } };
  const result = makeComponent(document, [{ slot: "template" }], "menuRow");
  assert.ok(result !== null);
  assert.deepEqual(result.document.components, {
    menuRow: {
      args: { item: null, index: null },
      body: {
        type: "column",
        props: { spacing: 4 },
        children: [t("${args.index + 1}. ${args.item.name}"), { type: "list", props: { items: "${args.item.tags}" }, template: t("${item}") }],
        onTap: [{ type: "setState", path: "selected", value: "${args.item.id}" }],
      },
    },
  });
  // visible は使う側に残し、使う側のスコープのまま読む。
  const use = (result.document.body as JsonObject).template as JsonObject;
  assert.deepEqual(use, { type: "@component/menuRow", visible: "${item.shown}", args: { item: "${item}", index: "${index}" } });
  assert.deepEqual(validate(result.document), []);
  // 見本の描画で、部品にする前と同じ文字になる。
  const scope = { state: {}, item: { name: "カフェラテ ☕", id: "が", tags: [] }, index: 2 };
  const expanded = expandForPreview(result.document.components as JsonObject, use, scope, []);
  assert.ok(expanded !== null);
  const before = ((row.children as JsonObject[])[0]?.props as JsonObject).text ?? null;
  const after = ((expanded.body.children as JsonObject[])[0]?.props as JsonObject).text ?? null;
  assert.equal(resolve(before, scope), "3. カフェラテ ☕");
  assert.equal(resolve(after, expanded.scope), "3. カフェラテ ☕");
});

test("部品にする: item・index を読まなければ引数を足さない", () => {
  const document: JsonObject = { body: { type: "column", children: [t("${state.title}")] } };
  const result = makeComponent(document, at(0), "title");
  assert.ok(result !== null);
  assert.deepEqual(result.document.components, { title: { body: t("${state.title}") } });
  assert.deepEqual((result.document.body as JsonObject).children, [{ type: "@component/title" }]);
});

test("部品にする: 一覧の行の swipeActions は使う側に残し、使う側のスコープで読む。スキーマに合う", () => {
  // 仕様 14.1 節: 行を部品にしたときは、swipeActions は部品を使うノードに書き、使う側のスコープ（item・index）で評価する。
  // 部品の中身のルートには書けない（スキーマの componentDefinition.body.swipeActions は null だけ）。
  const swipe: JsonObject = { trailing: [{ label: "削除 ${item.name}", role: "destructive", onTap: [{ type: "setState", path: "removed", value: "${item.id}" }] }] };
  const row: JsonObject = { type: "row", swipeActions: swipe, children: [t("${item.name}")] };
  const document: JsonObject = { state: { rows: [] }, body: { type: "list", props: { items: "${state.rows}" }, template: row } };
  assert.deepEqual(validate(document), []);
  const result = makeComponent(document, [{ slot: "template" }], "menuRow");
  assert.ok(result !== null);
  const use = (result.document.body as JsonObject).template as JsonObject;
  assert.deepEqual(use.swipeActions, swipe);
  assert.equal(((result.document.components as JsonObject).menuRow as JsonObject & { body: JsonObject }).body.swipeActions, undefined);
  assert.deepEqual(validate(result.document), []);
});

test("部品にする: 部品の中身で外の部品の args を読むノードは、部品にしても見本で同じ値になる", () => {
  // 仕様 1.6 節: 部品の中から見える一時スコープは自分の args だけで、外側の部品の args は見えない。
  const real: JsonObject = {
    version: 1,
    components: { card: { args: { title: "無題" }, body: { type: "column", children: [t("${args.title} ❤️"), t("が")] } } },
    body: { type: "column", children: [{ type: "@component/card", args: { title: "カフェラテ ☕" } }] },
  };
  const view = componentView(real, "card");
  assert.ok(view !== null);
  const made = makeComponent(view, at(0), "heading", { outerArgs: true });
  assert.ok(made !== null);
  const written = writeBackComponent(real, "card", made.document) as JsonObject;
  assert.deepEqual(validate(written), []);
  const components = written.components as JsonObject;
  assert.deepEqual(components.heading, { args: { title: null }, body: t("${args.title} ❤️") });
  const outer = expandForPreview(components, { type: "@component/card", args: { title: "カフェラテ ☕" } }, { state: {} }, []);
  assert.ok(outer !== null);
  const inner = expandForPreview(components, (outer.body.children as JsonObject[])[0] as JsonObject, outer.scope, [outer.name]);
  assert.ok(inner !== null);
  assert.equal(resolve((inner.body.props as JsonObject).text ?? null, inner.scope), "カフェラテ ☕ ❤️");
});

test("部品にする（写し）: 外の args を名前で引かずに読む・item と重なるときは部品にしない", () => {
  const view = (body: JsonObject): JsonObject => ({ version: 1, body: { type: "column", children: [body] } });
  assert.equal(makeComponent(view(t("${args}")), at(0), "x", { outerArgs: true }), null);
  assert.equal(makeComponent(view(t("${args['title']}")), at(0), "x", { outerArgs: true }), null);
  // 写しでなければ、args はこれまでどおりそのまま（画面の args は無い）。
  assert.ok(makeComponent(view(t("${args}")), at(0), "x") !== null);
});

test("外の args の読み取り: 文字列リテラル・メンバー名・関数の呼び出しは数えず、一覧の項目の中も数える", () => {
  assert.deepEqual(outerArgReads(t("${args.title} と ${args . note}、${'args.x'}・${state.args.y}・${args(1)}")), ["title", "note"]);
  assert.deepEqual(outerArgReads({ type: "list", props: { items: "${state.rows}" }, template: t("${args.が}${args.price}") }), null);
  assert.deepEqual(outerArgReads({ type: "list", props: { items: "${state.rows}" }, template: t("${args.price} $${args}") }), ["price"]);
});
