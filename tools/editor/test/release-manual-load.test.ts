// reload する所の無い manual のデータソース（src/release-manual-load.ts）。
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Json } from "../src/json.ts";
import { checkManualLoad } from "../src/release-manual-load.ts";

const found = (document: unknown, library: unknown = null) => checkManualLoad(document as Json, library as Json | null).map((i) => `${i.path} ${i.message}`);
const source = (load?: string) => ({ request: { url: "/a" }, ...(load === undefined ? {} : { load }) });

test("reload の無い manual のデータソースを知らせる。onAppear と reload のあるものは見ない", () => {
  const doc = {
    data: { a: source("manual"), b: source("manual"), c: source(), d: source("onAppear") },
    body: {
      type: "column",
      data: { e: source("manual") },
      children: [{ type: "button", props: { title: "読む" }, onTap: [{ type: "reload", source: "a" }] }],
    },
  };
  assert.deepEqual(found(doc), [
    "/data/b/load load が manual のデータソース b を読み始める reload が画面に無い（いつまでも読まない）",
    "/body/data/e/load load が manual のデータソース e を読み始める reload が画面に無い（いつまでも読まない）",
  ]);
});

test("部品の束の reload も数える。式の名前の reload があれば見ない", () => {
  const doc = { data: { a: source("manual") }, body: { type: "@component/loader" } };
  const library = { components: { loader: { body: { type: "button", props: { title: "読む" }, onTap: [{ type: "reload", source: "a" }] } } } };
  assert.deepEqual(found(doc, library), []);
  assert.equal(found(doc).length, 1);
  const dynamic = { ...doc, body: { type: "button", props: { title: "x" }, onTap: [{ type: "reload", source: "${state.name}" }] } };
  assert.deepEqual(found(dynamic), []);
});
