// アクションと async が名前で指す先（src/release-targets.ts）。指す先が無いと両 OS で黙って何もしない。
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Json } from "../src/json.ts";
import { checkTargets } from "../src/release-targets.ts";

const found = (document: unknown, library: unknown = null) => checkTargets(document as Json, library as Json).map((i) => `${i.path} ${i.message}`);
const tap = (...actions: unknown[]) => ({ type: "button", props: { title: "x" }, onTap: actions });

test("reload・loadMore・async の source が画面のどの data にも無いものを知らせる（ノードの data も数える）", () => {
  const doc = {
    data: { items: { request: { path: "/i" }, paging: { items: "list" } } },
    body: {
      type: "column",
      children: [
        tap({ type: "reload", source: "items" }, { type: "reload", source: "itmes" }, { type: "loadMore", source: "items" }, { type: "reload", source: "detail" }),
        { type: "async", source: "detial", data: { detail: { request: { path: "/d" } } }, content: { type: "text", props: { text: "x" } } },
      ],
    },
  };
  assert.deepEqual(found(doc), [
    "/body/children/0/onTap/1/source reload の source itmes という名前のデータソースが画面に無い（何もしない）",
    "/body/children/1/source async の source detial という名前のデータソースが画面に無い（何もしない）",
  ]);
});

test("loadMore の先に paging が無いものを知らせ、式の名前は見ない", () => {
  const doc = { data: { feed: { request: { path: "/f" } } }, body: tap({ type: "loadMore", source: "feed" }, { type: "reload", source: "${state.s}" }) };
  assert.deepEqual(found(doc), ["/body/onTap/0/source loadMore の先のデータソース feed に paging が無い（続きを読まない）"]);
});

test("focus・scrollTo・swipeCard の先の部品が無い・違う部品のものを知らせる", () => {
  const doc = {
    body: {
      type: "column",
      children: [
        { type: "textField", id: "name", props: { bind: "name" } },
        { type: "list", id: "feed", props: { items: "${state.items}" }, template: { type: "text", props: { text: "${item}" } } },
        { type: "swipeCards", id: "deck", props: { items: "${state.cards}" }, template: { type: "text", props: { text: "${item}" } } },
        tap(
          { type: "focus", id: "name" },
          { type: "focus", id: "feed" },
          { type: "focus", id: null },
          { type: "scrollTo", target: "feed", to: "top" },
          { type: "scrollTo", target: "fed", to: "top" },
          { type: "swipeCard", target: "deck", direction: "left" },
          { type: "swipeCard", target: "name", direction: "left" },
        ),
      ],
    },
  };
  assert.deepEqual(found(doc), [
    "/body/children/3/onTap/1/id focus の先の textField が無い：id が feed のノードは list で textField でない（何もしない）",
    "/body/children/3/onTap/4/target scrollTo の先の scroll・list・grid が無い：id が fed のノードが無い（何もしない）",
    "/body/children/3/onTap/6/target swipeCard の先の swipeCards が無い：id が name のノードは textField で swipeCards でない（何もしない）",
  ]);
});

test("式の id のノードがある画面・束を渡さずに束の部品を使う画面は id を見ない。束を渡せば束の中の id・data も数える", () => {
  const dynamic = { body: { type: "column", children: [{ type: "textField", id: "${item.key}", props: { bind: "a" } }, tap({ type: "focus", id: "x" })] } };
  assert.deepEqual(found(dynamic), []);
  const uses = { body: { type: "column", children: [{ type: "@component/search" }, tap({ type: "focus", id: "q" }, { type: "reload", source: "hits" })] } };
  assert.deepEqual(found(uses), []);
  const library = { components: { search: { body: { type: "textField", id: "q", props: { bind: "q" }, data: { hits: { request: { path: "/s" } } } } } } };
  assert.deepEqual(found(uses, library), []);
  const typo = { body: { type: "column", children: [{ type: "@component/search" }, tap({ type: "focus", id: "qq" })] } };
  assert.deepEqual(found(typo, library).map((s) => s.split(" ")[0]), ["/body/children/1/onTap/0/id"]);
});
