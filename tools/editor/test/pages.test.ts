import assert from "node:assert/strict";
import { test } from "node:test";
import { currentPage, isSinglePage, pageOf, pagesOf, pageToShow, setSinglePage } from "../src/pages.ts";

test("ページは画面名の最初の「-」の前。「-」が無ければ名前そのもの", () => {
  assert.equal(pageOf("cafe-home"), "cafe");
  assert.equal(pageOf("catalog-text-field"), "catalog");
  assert.equal(pageOf("screen"), "screen");
  assert.equal(pageOf("screen-2"), "screen");
  // 「_」では分けない（画面名に使えるが、区切りは「-」だけ）。
  assert.equal(pageOf("my_app-home"), "my_app");
  assert.equal(pageOf("a-"), "a");
  // 先頭の「-」は区切りにしない（空のページ名を作らない）。
  assert.equal(pageOf("-x"), "-x");
  assert.equal(pageOf(""), "");
});

test("ページの一覧はページも画面も名前の順（ロケールに依らない）。同じ画面名は 1 つ", () => {
  assert.deepEqual(pagesOf(["kotonoha-home", "cafe-menu", "cafe-home", "Cafe-top", "cafe-home", "screen"]), [
    { name: "Cafe", screens: ["Cafe-top"] },
    { name: "cafe", screens: ["cafe-home", "cafe-menu"] },
    { name: "kotonoha", screens: ["kotonoha-home"] },
    { name: "screen", screens: ["screen"] },
  ]);
  assert.deepEqual(pagesOf([]), []);
});

test("今のページは、選んだ画面のページ → 覚えていたページ → 最初のページの順に決める", () => {
  const pages = pagesOf(["cafe-home", "catalog-text", "yozora-home"]);
  assert.equal(currentPage(pages, "catalog", "yozora-home"), "yozora");
  assert.equal(currentPage(pages, "catalog", null), "catalog");
  // 覚えていたページが消えていたら最初のページ。
  assert.equal(currentPage(pages, "gone", null), "cafe");
  // 選んだ画面がまだ一覧に無い（読み込み前など）ときは、覚えていたページ。
  assert.equal(currentPage(pages, "catalog", "new-screen"), "catalog");
  assert.equal(currentPage([], "cafe", "cafe-home"), null);
});

test("取り消しで変わった画面が今のページに無ければ、そのページへ移る", () => {
  const a = { v: 1 };
  const b = { v: 2 };
  const before = new Map<string, unknown>([["cafe-home", a], ["yozora-home", a], ["yozora-search", a]]);
  // 変わったのが今のページ（cafe）なら移らない。
  assert.equal(pageToShow(before, new Map([...before, ["cafe-home", b]]), "cafe"), null);
  // 変わったのがほかのページなら、そのページへ。
  assert.equal(pageToShow(before, new Map([...before, ["yozora-search", b]]), "cafe"), "yozora");
  // 何も変わらなければ移らない。
  assert.equal(pageToShow(before, new Map(before), "cafe"), null);
  // 変わったものの中に今のページの画面があれば、ほかのページも変わっていても移らない。
  assert.equal(pageToShow(before, new Map([...before, ["cafe-home", b], ["yozora-home", b]]), "cafe"), null);
  // 消えただけ（残っている画面が変わっていない）なら移らない。
  const removed = new Map(before);
  removed.delete("yozora-home");
  assert.equal(pageToShow(before, removed, "cafe"), null);
  // 画面が戻ってきた（やり直しで足された）ら、そのページへ。
  assert.equal(pageToShow(removed, before, "cafe"), "yozora");
  assert.equal(pageToShow(before, before, null), null);
});

test("埋め込みでは全部の画面を 1 ページに置く（頭の無い home・cart も 1 枚のボードに並ぶ）。戻すと名前の頭で分ける", () => {
  setSinglePage("画面");
  try {
    assert.equal(isSinglePage(), true);
    assert.deepEqual(pagesOf(["home", "cart", "winter-sale"]), [{ name: "画面", screens: ["cart", "home", "winter-sale"] }]);
    assert.equal(pageToShow(new Map([["home", 1]]), new Map([["home", 2]]), "画面"), null);
  } finally {
    setSinglePage(null);
  }
  assert.equal(isSinglePage(), false);
  assert.deepEqual(pagesOf(["home", "cart"]).map((page) => page.name), ["cart", "home"]);
});
