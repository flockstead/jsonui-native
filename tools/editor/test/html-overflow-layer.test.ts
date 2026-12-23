// z-index を持つ流れの子（sticky のヘッダーの帯）から下へはみ出した absolute の要素を、親のいちばん手前の層に移す（html-overflow-layer.ts）。
// test/html/overhang.html を Chromium で描いた結果（overhang.snapshot.json。描き直しは scripts/html-snapshots.ts）で確かめる。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";
import { liftOverhangs } from "../src/html-overflow-layer.ts";

const snapshot = JSON.parse(readFileSync(join(import.meta.dirname, "html", "overhang.snapshot.json"), "utf8")) as SnapshotBox;
const names = (box: SnapshotBox): string[] => box.children.map((c) => c.name);

test("読み取り: z-index: 1 も残す（opacity の既定の 1 と同じ書き方でも落とさない）", () => {
  assert.equal(snapshot.children.find((c) => c.name === "section.low")?.style["z-index"], "1");
});

test("帯の下へはみ出して後ろの兄弟に重なる absolute の要素は、親の最後の子に移る", () => {
  const lifted = liftOverhangs(snapshot);
  // 帯のすぐ後ろに置き、z-index は帯のもの（白い丸は 50 → 帯の 85、青い札は 60 → 節の 1）。
  assert.deepEqual(names(lifted).filter((n) => n === "div.pill" || n === "div.note" || n.startsWith("section")), ["section.bar", "div.pill", "section.low", "div.note"]);
  assert.equal(lifted.children.find((c) => c.name === "div.pill")?.style["z-index"], "85");
  assert.equal(lifted.children.find((c) => c.name === "div.note")?.style["z-index"], "1");
  assert.equal(lifted.children.find((c) => c.name === "section.bar")?.children[0]?.children.length, 0);
  // 入力は変えない。
  assert.equal(snapshot.children.find((c) => c.name === "section.bar")?.children[0]?.children.length, 1);
  assert.equal(snapshot.children.find((c) => c.name === "section.bar")?.children[0]?.children[0]?.style["z-index"], "50");
});

test("取り込み: 白い丸いヘッダーはヒーローの後ろでなく、ページの上の層に描く", () => {
  type Out = { type?: string; props?: Record<string, unknown>; children?: Out[] };
  const page = (htmlToDocument(snapshot).document.body as unknown as Out).children?.[0];
  assert.equal(page?.type, "stack");
  // 層は z-index の順：青い札（自分は 60 でも z-index 1 の節の中）の上に、白い丸いヘッダー（自分は 50 でも z-index 85 の帯の中）を重ねる。
  assert.equal(page?.children?.[1]?.children?.[0]?.props?.background, "#0000FF");
  const pill = page?.children?.[2];
  assert.deepEqual(pill?.children?.[0]?.props, { width: 350, height: 40, background: "#FFFFFF", cornerRadius: 12 });
  assert.equal((pill?.props?.padding as Record<string, number>).top, 66);
});

test("はみ出さない・z-index の無い・後ろの兄弟の方が手前・切る枠の中のものは移さない", () => {
  const box = (name: string, y: number, height: number, style: SnapshotBox["style"], children: SnapshotBox[] = []): SnapshotBox => ({ tag: "div", name, kind: "element", x: 0, y, width: 100, height, style, children });
  const layer = box("layer", 50, 40, { position: "absolute" });
  const page = (barStyle: SnapshotBox["style"], heroStyle: SnapshotBox["style"] = {}, wrap: SnapshotBox["style"] = {}): SnapshotBox =>
    box("body", 0, 400, {}, [box("bar", 0, 46, barStyle, [box("wrap", 0, 46, wrap, [layer])]), box("hero", 46, 300, heroStyle)]);
  assert.deepEqual(names(liftOverhangs(page({ position: "sticky", "z-index": "5" }))), ["bar", "layer", "hero"]);
  assert.deepEqual(names(liftOverhangs(page({ position: "sticky" }))), ["bar", "hero"]);
  assert.deepEqual(names(liftOverhangs(page({ position: "sticky", "z-index": "5" }, { position: "relative", "z-index": "9" }))), ["bar", "hero"]);
  assert.deepEqual(names(liftOverhangs(page({ position: "sticky", "z-index": "5" }, {}, { "overflow-y": "hidden" }))), ["bar", "hero"]);
  const inside = box("body", 0, 400, {}, [box("bar", 0, 100, { position: "sticky", "z-index": "5" }, [layer]), box("hero", 100, 300, {})]);
  assert.deepEqual(names(liftOverhangs(inside)), ["bar", "hero"]);
});
