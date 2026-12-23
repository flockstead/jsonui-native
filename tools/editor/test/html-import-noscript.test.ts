// JS が動くページ（一括変換・MCP の読み方）では noscript の中身は描かれず、文字（エスケープしたタグ）のまま持つ。
// 実在のページを一括で取り込んで、高さ 0 の節の noscript の中の「<link href=… rel="stylesheet">」が文字として出ていたもの。
// 見本は test/html/noscript.js.html を JS ありの Chromium で読んだもの（scripts/html-snapshots.ts）。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";

const snapshot = JSON.parse(readFileSync(join(import.meta.dirname, "html", "noscript.snapshot.json"), "utf8")) as SnapshotBox;

test("描かない noscript の中の文字は読まない（noscript だけの節は飛ばし、文字の中の noscript は外す）", () => {
  const names: string[] = [];
  const walk = (b: SnapshotBox): void => {
    names.push(b.name);
    b.children.forEach(walk);
  };
  walk(snapshot);
  assert.ok(!names.includes("section.only"), names.join(" "));
  const json = JSON.stringify(htmlToDocument(snapshot).document);
  assert.ok(json.includes("セール"));
  assert.ok(!json.includes("<link") && !json.includes("<img"), json);
});
