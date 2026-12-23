// 文字がまるごと 1 つのリンクで、リンクの字の大きさ・色がまわり（li）と違うもの（フッターの小さな字のリンクの並び）。
// 読み取りが li の 16px で読み、端末・プレビューで字が大きく折れていた。test/html/link-text.html を Chromium で描いた結果で確かめる。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";

const snapshot = JSON.parse(readFileSync(join(import.meta.dirname, "html", "link-text.snapshot.json"), "utf8")) as SnapshotBox;

test("まるごと 1 つのリンクの文字は、リンクの字の大きさで取り込み、要素全体を押せるリンクにする", () => {
  const json = JSON.stringify(htmlToDocument(snapshot).document);
  assert.ok(json.includes("Washing The Fabric"));
  assert.ok(!/"fontSize":16/.test(json), json);
  assert.ok(/"fontSize":12/.test(json), json);
  assert.ok(json.includes("example.com/support/care"), json);
});
