// 部品と名前付きのアクションの引数の食い違い（src/release-args.ts）。両 OS で黙って null・何もしない所を JSON だけで見つける。
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Json } from "../src/json.ts";
import { checkArgs, checkLibraryArgs } from "../src/release-args.ts";
import { checkRelease } from "../src/release-check.ts";

const found = (document: unknown, library: unknown = null) => checkArgs(document as Json, library as Json).map((i) => `${i.path} ${i.message.split("（")[0]}`);

const card = { args: { title: "無題" }, body: { type: "text", props: { text: "${args.title} ${args.subtitel}" } } };

test("部品が宣言していない引数を読む・渡す所を知らせる", () => {
  const doc = { components: { card }, body: { type: "column", children: [{ type: "@component/card", args: { title: "a", subtitle: "b" } }] } };
  assert.deepEqual(found(doc), [
    "/components/card/body/props/text 部品 card は引数 subtitel を宣言していないので、args.subtitel はいつも null",
    "/body/children/0/args/subtitle 部品 card は引数 subtitle を宣言していない",
  ]);
});

test("args を宣言しない部品は引数 0 個、args を丸ごと・式の添字で読む部品は読みを見ない", () => {
  const bare = { body: { type: "text", props: { text: "${args.x}" } } };
  assert.deepEqual(found({ components: { bare }, body: { type: "@component/bare" } }), ["/components/bare/body/props/text 部品 bare は引数 x を宣言していないので、args.x はいつも null"]);
  const whole = { args: { a: 1 }, body: { type: "text", props: { text: "${args[state.k]} ${args.b}" } } };
  assert.deepEqual(found({ state: { k: "a" }, components: { whole }, body: { type: "@component/whole" } }), []);
  // 既定値の ${} は評価しない。日本語の名前も同じに比べる。
  const named = { args: { 名前: "${args.x}" }, body: { type: "text", props: { text: "${args['名前']}" } } };
  assert.deepEqual(found({ components: { named }, body: { type: "@component/named", args: { 名前: "猫" } } }), []);
});

test("部品の中で使う部品の args の値は、外の部品の args として数える", () => {
  const outer = { args: { label: "" }, body: { type: "@component/inner", args: { text: "${args.label} ${args.lable}" } } };
  const inner = { args: { text: "" }, body: { type: "text", props: { text: "${args.text}" } } };
  assert.deepEqual(found({ components: { outer, inner }, body: { type: "@component/outer" } }), ["/components/outer/body/args/text 部品 outer は引数 lable を宣言していないので、args.lable はいつも null"]);
});

test("無い部品は束を渡したときだけ知らせ、画面の部品が束の部品より先に当たる", () => {
  const doc = { body: { type: "column", children: [{ type: "@component/photo", args: { url: "u" } }, { type: "@component/phtoo" }] } };
  assert.deepEqual(found(doc), []);
  const library = { components: { photo: { args: { url: "" }, body: { type: "image", props: { url: "${args.url}" } } } } };
  assert.deepEqual(found(doc, library), ["/body/children/1/type 部品 phtoo が components にも部品の束にも無い"]);
  const shadow = { components: { photo: { args: { src: "" }, body: { type: "image", props: { url: "${args.src}" } } } }, body: doc.body };
  assert.deepEqual(found(shadow, library), ["/body/children/0/args/url 部品 photo は引数 url を宣言していない", "/body/children/1/type 部品 phtoo が components にも部品の束にも無い"]);
});

test("call の name が actions に無い所と、呼ぶ所のどれも渡さない args を actions の中で読む所を知らせる", () => {
  const doc = {
    state: { n: 0 },
    actions: { add: [{ type: "setState", path: "n", value: "${state.n + args.by + args.typo}" }] },
    body: {
      type: "column",
      children: [
        { type: "button", props: { label: "+" }, onTap: { type: "call", name: "add", args: { by: 1 } } },
        { type: "button", props: { label: "?" }, onTap: [{ type: "call", name: "ad" }, { type: "call", name: "add", args: { by: 2 } }] },
      ],
    },
  };
  assert.deepEqual(found(doc), [
    "/body/children/1/onTap/0/name call の ad が画面の actions に無い",
    "/actions/add/0/value actions.add は args.typo を読むが、呼ぶ call",
  ]);
  // 式 1 つで args を渡す所がある・呼ぶ所が無い・束の中から呼ぶ名前は見ない。
  const dynamic = { ...doc, body: { type: "button", props: { label: "+" }, onTap: { type: "call", name: "add", args: "${state.a}" } } };
  assert.deepEqual(found(dynamic), []);
  assert.deepEqual(found({ ...doc, body: { type: "column" } }), []);
  const library = { components: { plus: { body: { type: "button", props: { label: "+" }, onTap: { type: "call", name: "add", args: { typo: 1 } } } } } };
  assert.deepEqual(found({ ...doc, body: { type: "button", props: { label: "+" }, onTap: { type: "call", name: "add", args: { by: 1 } } } }, library), []);
});

test("部品の中でも actions の中でもない所で args を読む所を知らせる（list の item は args でない）", () => {
  const doc = { body: { type: "list", props: { items: "${data.x}" }, template: { type: "text", props: { text: "${item.args.a} ${args.a}" } } } };
  assert.deepEqual(found(doc), ["/body/template/props/text 部品の中でも actions の中でもない所で args を読んでいる"]);
});

test("部品の束そのもの：束の中で使う部品は束の中だけから探す", () => {
  const library = { components: { row: { args: { t: "" }, body: { type: "@component/cell", args: { t: "${args.t}", x: 1 } } }, cell: { args: { t: "" }, body: { type: "@component/nope" } } } };
  assert.deepEqual(checkLibraryArgs(library as Json).map((i) => i.path), ["(束)/components/row/body/args/x", "(束)/components/cell/body/type"]);
});

test("公開の前の検査は kind args で知らせ、束の報告は画面に付けない", () => {
  const library = { components: { cell: { body: { type: "text", props: { text: "${args.x}" } } } } };
  const issues = checkRelease([{ name: "a", document: { body: { type: "@component/cell" } } as Json }], null, { componentLibrary: library as Json }).filter((i) => i.kind === "args");
  assert.deepEqual(issues.map((i) => `${i.screen} ${i.path}`), ["null (束)/components/cell/body/props/text"]);
});
