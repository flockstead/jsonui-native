// Web Components（open な shadow root）の中身を読む。実在のページを一括で取り込んで、shadow の中に描いた検索のボタンが丸ごと消えていたもの。
// test/html/shadow.html（宣言的な shadow DOM。JS 無しでも描ける）を Chromium で描いた結果（shadow.snapshot.json。描き直しは scripts/html-snapshots.ts）で確かめる。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";

const snapshot = JSON.parse(readFileSync(join(import.meta.dirname, "html", "shadow.snapshot.json"), "utf8")) as SnapshotBox;
const texts = (value: unknown): string[] => [...JSON.stringify(value).matchAll(/"text":\s*"([^"]*)"/g)].map((m) => m[1] ?? "");

test("shadow の中の文字・slot に割り当てた文字・slot の代わりの文字を、描いた順に読む", () => {
  assert.deepEqual(texts(snapshot), ["Web Components の見本", "検索", "記事の見出し", "記事の本文の文字", "注の代わりの文字", "ACCESSORIES", "下の本文"]);
  // 割り当てがあれば slot の代わりの文字（題の代わり）は読まない。
  assert.ok(!texts(snapshot).includes("題の代わり"));
});

test("slot に割り当てた文字は、slot の場所の text-transform（shadow の中で大文字にした札）を当てて読む", () => {
  // 割り当てた文字の親は shadow の外の要素なので、親の見た目を見ると大文字にしない（ブラウザの絵・innerText は大文字）。
  assert.ok(texts(snapshot).includes("ACCESSORIES"));
  assert.ok(!texts(snapshot).includes("accessories"));
});

test("shadow の中のボタンの枠線・角丸も読み、取り込むと枠線のある札になる", () => {
  const find = (box: SnapshotBox): SnapshotBox | undefined => (box.tag === "button" ? box : box.children.map(find).find((b) => b !== undefined));
  const button = find(snapshot);
  assert.ok(button !== undefined);
  assert.equal(button.style["border-top-width"], "2px");
  const json = JSON.stringify(htmlToDocument(snapshot).document);
  assert.ok(json.includes('"text":"検索"'));
  assert.ok(/"border(Width)?":/.test(json) || json.includes('"stroke'), json.slice(0, 400));
});
