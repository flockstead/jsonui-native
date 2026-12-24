// 組み込みの部品の props・組み込みのアクションの知らないキー（src/release-keys.ts）。両 OS で黙って読み飛ばす綴り違いを見つける。
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Json } from "../src/json.ts";
import { readFileSync } from "node:fs";
import { checkKeys, NODE_EVENTS } from "../src/release-keys.ts";

const found = (document: unknown) => checkKeys(document as Json).map((i) => `${i.path} ${i.message}`);

test("組み込みの部品の props の知らないキーを、近い名前の候補と知らせる", () => {
  const doc = { body: { type: "column", children: [{ type: "button", props: { label: "買う", disabled: false } }, { type: "text", props: { txet: "a", padding: 8, offset: { y: 1 } } }] } };
  assert.deepEqual(found(doc), [
    "/body/children/0/props/label button の props に知らないキー label がある（両 OS で読み飛ばす）",
    "/body/children/1/props/txet text の props に知らないキー txet がある（両 OS で読み飛ばす）（text の書き間違い？）",
  ]);
});

test("ほかの部品の props・ノードに書くキーを props に書いたものも知らせる", () => {
  const doc = { body: { type: "stack", props: { width: "fill", transition: "fade", items: "${data.x}" } } };
  assert.deepEqual(found(doc).map((s) => s.split(" ")[0]), ["/body/props/transition", "/body/props/items"]);
});

test("アプリの部品・@component・props の無いノードは見ない", () => {
  const doc = {
    components: { card: { body: { type: "text", props: { text: "${args.t}" } } } },
    body: { type: "column", children: [{ type: "Rating", props: { stars: 3 } }, { type: "@component/card", args: { t: "x" } }, { type: "spacer" }, { type: "divider", props: null }] },
  };
  assert.deepEqual(found(doc), []);
});

test("組み込みのアクションの知らないキーを知らせ、アプリのアクションは見ない", () => {
  const doc = {
    actions: { go: [{ type: "navigate", route: "a", parms: { id: 1 } }] },
    body: {
      type: "button",
      props: { title: "x" },
      onTap: [
        { type: "setState", path: "x", vaule: 1 },
        { type: "openCart", anything: 1 },
        { type: "if", condition: "${true}", then: [{ type: "back", reslt: 1 }] },
      ],
    },
  };
  assert.deepEqual(found(doc).map((s) => s.replace(/（両 OS で読み飛ばす）/, " ")), [
    "/actions/go/0/parms navigate に知らないキー parms がある （params の書き間違い？）",
    "/body/onTap/0/vaule setState に知らないキー vaule がある （value の書き間違い？）",
    "/body/onTap/2/then/0/reslt back に知らないキー reslt がある （result の書き間違い？）",
  ]);
});

test("組み込みの部品のノード直下の知らないキー・イベントを知らせ、差し込み口・部品を使うノードは見ない", () => {
  const doc = {
    body: {
      type: "column",
      chidren: [{ type: "text", props: { text: "x" } }],
      onTap: { type: "back" },
      onTapp: { type: "back" },
      children: [
        { type: "list", props: { items: [] }, template: { type: "text", props: { text: "x" } }, emtpy: { type: "text", props: { text: "空" } } },
        { type: "async", source: "d", content: { type: "text", props: { text: "x" } }, loadng: { type: "text", props: { text: "…" } } },
        { type: "@component/row", args: {} },
        { type: "myWidget", anything: 1 },
      ],
    },
  };
  assert.deepEqual(
    found(doc),
    [
      "/body/chidren column のノードに知らないキー chidren がある（両 OS で読み飛ばす）（children の書き間違い？）",
      "/body/onTapp column のノードに知らないイベント onTapp がある（両 OS で走らない）（onTap の書き間違い？）",
      "/body/children/0/emtpy list のノードに知らないキー emtpy がある（両 OS で読み飛ばす）（empty の書き間違い？）",
      "/body/children/1/loadng async のノードに知らないキー loadng がある（両 OS で読み飛ばす）（loading の書き間違い？）",
    ],
  );
});

test("ノードのイベントの名前は仕様に書いたものと同じ", () => {
  const spec = readFileSync(new URL("../../../docs/spec/schema-v1.md", import.meta.url), "utf8");
  const named = new Set([...spec.matchAll(/`(on[A-Z][A-Za-z]*)`/g)].map((m) => m[1]));
  for (const notNode of ["onSuccess", "onFailure", "onResult", "onCancel"]) named.delete(notNode);
  assert.deepEqual([...NODE_EVENTS].sort(), [...named].sort());
});

test("list の reorder の中の知らないキーも知らせる", () => {
  const doc = { body: { type: "list", props: { items: [], reorder: { bind: "rows", locale: "ja", handel: true } } } };
  assert.deepEqual(checkKeys(doc as unknown as Json).map((i) => i.path), ["/body/props/reorder/handel"]);
});
