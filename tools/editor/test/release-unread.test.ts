// 書くだけで読まない state（src/release-check.ts）。setState の綴り違い・使い忘れは、書いても画面が何も変わらない。
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Json } from "../src/json.ts";
import { checkRelease } from "../src/release-check.ts";

const unread = (document: unknown, library: unknown = null) =>
  checkRelease([{ name: "a", document: document as Json }], null, { componentLibrary: library as Json })
    .filter((i) => i.message.includes("どこも"))
    .map((i) => `${i.kind} ${i.path} ${i.message}`);
const set = (path: string) => ({ type: "setState", path, value: 1 });

test("setState で書くのに、どの式も読まない頭のキーを知らせる（最初に書いた場所に 1 回）", () => {
  const doc = {
    state: { count: 0 },
    body: { type: "column", children: [{ type: "button", props: { title: "${state.count}" }, onTap: [set("cuont"), set("count"), set("cuont.a")] }] },
  };
  assert.deepEqual(unread(doc), ["state /body/children/0/onTap/0/path setState で state.cuont に書くが、画面の JSON のどこも cuont を読まない（書いても何も変わらない）"]);
});

test("bind・scrollState で読む・入れ子の頭で読む・request の中で読むキーは通す", () => {
  const doc = {
    data: { send: { request: { body: { q: "${state.form.q}" } }, load: "manual" } },
    body: {
      type: "column",
      children: [
        { type: "textField", props: { bind: "name" } },
        { type: "list", props: { items: "${data.send.value}", scrollState: "scrolled" }, template: { type: "text", props: { text: "${item}" } } },
        { type: "button", props: { title: "x" }, onTap: [set("name"), set("scrolled"), set("form.q")] },
      ],
    },
  };
  assert.deepEqual(unread(doc), []);
});

test("state を丸ごと・式の添字で読む画面は見ない。部品の束が読むキーも通す", () => {
  const whole = { body: { type: "button", props: { title: "${state[env.key]}" }, onTap: set("x") } };
  assert.deepEqual(unread(whole), []);
  const library = { components: { badge: { body: { type: "text", props: { text: "${state.cart}" } } } } };
  const doc = { body: { type: "button", props: { title: "+" }, onTap: set("cart") } };
  assert.deepEqual(unread(doc).length, 1);
  assert.deepEqual(unread(doc, library), []);
});
