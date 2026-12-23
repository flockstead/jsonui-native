// 高さ 0 に畳んで overflow: auto で中を切り取る閉じたメニュー（fixed、top と bottom: 100%）。
// 前は読み取りが overflow の auto を既定の値として落とし、閉じたメニューがヘッダーの下に開いたまま出ていた。
// test/html/closed-menu.html を Chromium で描いた結果（closed-menu.snapshot.json。描き直しは scripts/html-snapshots.ts）で確かめる。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";
import { invisible } from "../src/html-geometry.ts";

const snapshot = JSON.parse(readFileSync(join(import.meta.dirname, "html", "closed-menu.snapshot.json"), "utf8")) as SnapshotBox;
const find = (box: SnapshotBox, name: string): SnapshotBox | undefined =>
  box.name === name ? box : box.children.map((c) => find(c, name)).find((c) => c !== undefined);

test("読み取りは overflow の auto を書く（visible だけを既定として落とす）", () => {
  const menu = find(snapshot, "div.menu")!;
  assert.equal(menu.height, 0);
  assert.equal(menu.style["overflow-y"], "auto");
  assert.equal(find(snapshot, "header")!.style["overflow-y"], undefined);
});

test("高さ 0 で overflow: auto の枠は描かれない。閉じたメニューの項目を取り込まない", () => {
  assert.ok(invisible(find(snapshot, "div.menu")!));
  const json = JSON.stringify(htmlToDocument(snapshot).document);
  assert.ok(!json.includes("ロボット"), "閉じたメニューの項目");
  assert.ok(json.includes("週末セール") && json.includes("ショップ"));
});
