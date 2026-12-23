// 文字をまるごと包む inline のリンクの左右の余白（html-snapshot.ts）。
// test/html/link-padding.html を Chromium で描いた結果（link-padding.snapshot.json。描き直しは scripts/html-snapshots.ts）で確かめる。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";

const snapshot = JSON.parse(readFileSync(join(import.meta.dirname, "html", "link-padding.snapshot.json"), "utf8")) as SnapshotBox;
type Out = { type?: string; props?: Record<string, unknown>; children?: Out[] };

test("読み取り：li の中の `a { padding: 0 10px }` は li の文字の左右の余白にし、描いた文字の幅から引く", () => {
  const items = snapshot.children[0]!.children;
  assert.equal(items.length, 4);
  for (const li of items) {
    assert.equal(li.kind, "text");
    assert.equal(li.style["padding-left"], "10px");
    assert.equal(li.style["padding-right"], "10px");
    assert.ok(Math.abs((li.textWidth ?? 0) + 20 - li.width) < 1, `${li.text}: ${li.textWidth} + 20 ≒ ${li.width}`);
  }
});

test("取り込み：ナビの項目は左右に 10 の余白を持ち、隣と離れて並ぶ", () => {
  const row = (htmlToDocument(snapshot).document.body as unknown as Out).children?.[0]?.children?.[0];
  assert.deepEqual(row?.children?.map((c) => c.props?.padding), Array(4).fill({ horizontal: 10 }));
  assert.equal(row?.children?.[1]?.children?.[0]?.props?.text, "BEST SELLERS");
});
