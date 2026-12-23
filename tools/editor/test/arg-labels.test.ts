import assert from "node:assert/strict";
import { test } from "node:test";
import { argLabel, argLabels, argPickKind } from "../src/arg-labels.ts";

test("よくある引数の名前は呼び名に、分からない名前はそのまま", () => {
  assert.equal(argLabel("eyebrow"), "見出しの上の小さな文字");
  assert.equal(argLabel("route"), "タップすると移る画面");
  assert.equal(argLabel("colorFrom"), "色（はじめ）");
  assert.equal(argLabel("productHandle"), "productHandle");
  assert.equal(argLabel("toString"), "toString");
  assert.equal(argLabel(""), "");
});

test("同じ呼び名になる引数が並ぶと名前を添え、行き先の引数には添え書きを足す", () => {
  const labels = argLabels(["route", "to", "link", "title"], new Set(["route", "link"]));
  assert.equal(labels.get("route"), "タップすると移る画面（route）");
  assert.equal(labels.get("to"), "タップすると移る画面（to）");
  assert.equal(labels.get("link"), "リンク先（タップすると移る画面）");
  assert.equal(labels.get("title"), argLabel("title"));
});

test("見本の店のコンポーネントの引数は、どれも英語の名前のまま出ない", () => {
  const names = ["added", "collection", "creditNote", "creditTitle", "intent", "lowName", "midAt", "midName", "moreTitle", "onSale", "product", "searchPlaceholder", "season", "showMore", "sort", "tag", "tagline", "topAt", "topName", "width"];
  for (const name of names) assert.notEqual(argLabel(name), name, name);
  // 同じ呼び名になる引数は無い（並んだときに見分けが付く）。
  assert.equal(new Set(names.map(argLabel)).size, names.length);
});

test("商品・コレクション・画像の引数は、埋め込み先の選び手で選べる", () => {
  assert.equal(argPickKind("product"), "product");
  assert.equal(argPickKind("collection"), "collection");
  assert.equal(argPickKind("imageUrl"), "image");
  assert.equal(argPickKind("title"), undefined);
});
