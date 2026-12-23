// block の中の、左だけに margin を取った子（左の余白）の揃えと余白（html-geometry.ts の leadingGutter・html-margin-text.ts の insetGutter）。
// test/html/block-gutter.html を Chromium で描いた結果（block-gutter.snapshot.json。描き直しは scripts/html-snapshots.ts）で確かめる。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";

const snapshot = JSON.parse(readFileSync(join(import.meta.dirname, "html", "block-gutter.snapshot.json"), "utf8")) as SnapshotBox;
type Out = { type?: string; props?: Record<string, unknown>; children?: Out[] };
const [card, panel] = ((htmlToDocument(snapshot).document.body as unknown as Out).children?.[0]?.children ?? []) as Out[];

test("幅いっぱいの帯と並ぶ margin-left の見出しは末尾寄せにせず、左の余白の枠で包む", () => {
  assert.equal(card?.props?.alignment, undefined);
  const [title, slides] = card?.children ?? [];
  assert.deepEqual(title?.props, { padding: { start: 10 }, width: "fill" });
  assert.equal(title?.children?.[0]?.props?.text, "Summer Sale");
  assert.equal(title?.children?.[0]?.props?.width, "fill");
  assert.equal(slides?.props?.background, "#0000FF");
});

test("ただ 1 つの子の margin-left は枠の余白にし、二重に包まない", () => {
  assert.deepEqual(panel?.props, { padding: { start: 48 }, width: "fill" });
  assert.equal(panel?.children?.[0]?.props?.width, 342);
  assert.deepEqual((panel?.children?.[0]?.props?.padding as Record<string, number>).start, 12);
});
