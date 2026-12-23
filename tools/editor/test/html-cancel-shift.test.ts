// フェードで切り替えるカルーセル：帯（absolute）を translate で 195px 右へ、中の札（absolute）を 195px 左へずらして元の位置に戻す形。
// 前は帯を窓の外へ置き、札が帯の外にはみ出して、引用の文字が細い列に折れていた。
import assert from "node:assert/strict";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";
import { cancelShifts, translation } from "../src/html-cancel-shift.ts";

const box = (partial: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 390, height: 100, style: {}, children: [], ...partial });
const body = (children: SnapshotBox[]): SnapshotBox => box({ tag: "body", name: "body", height: 800, viewportWidth: 390, viewportHeight: 800, children });
const move = (tx: number): string => `matrix(1, 0, 0, 1, ${tx}, 0)`;

function fader(itemShift = -195): SnapshotBox {
  const quote = box({ kind: "text", tag: "p", name: "p", text: "とても着心地がよいと評判です", x: 20, y: 130, width: 350, height: 40, style: { "font-size": "16px", "text-align": "center" } });
  const item = box({ name: "div.item", x: 0, y: 100, width: 390, height: 100, style: { position: "absolute", transform: move(itemShift), display: "flex" }, children: [quote] });
  const track = box({ name: "div.track", x: 195, y: 100, width: 390, height: 100, style: { position: "absolute", transform: move(195) }, children: [item] });
  const viewport = box({ name: "div.viewport", y: 100, height: 100, style: { position: "relative", "overflow-x": "hidden" }, children: [track] });
  return box({ name: "section", y: 100, height: 100, children: [viewport] });
}

test("移動だけの transform を読む（回転・拡大・無しは null）", () => {
  assert.deepEqual(translation("matrix(1, 0, 0, 1, 195, -3)"), [195, -3]);
  assert.equal(translation("matrix(0.5, 0, 0, 0.5, 10, 0)"), null);
  assert.equal(translation("none"), null);
  assert.equal(translation(undefined), null);
});

test("帯と札の移動が打ち消し合えば、帯を元の位置に戻して両方の transform を外す", () => {
  const track = cancelShifts(body([fader()])).children[0]!.children[0]!.children[0]!;
  assert.equal(track.x, 0);
  assert.equal(track.style.transform, undefined);
  assert.equal(track.children[0]!.style.transform, undefined);
  assert.equal(track.children[0]!.x, 0);
});

test("打ち消し合わない帯（ふつうに送ったカルーセル）はそのまま", () => {
  const root = body([fader(0)]);
  assert.equal(cancelShifts(root), root);
});

test("取り込みでは、引用の文字が窓の幅で 1 つ出る（細い列に折れない）", () => {
  const json = JSON.stringify(htmlToDocument(body([fader()])).document);
  assert.ok(!json.includes('"end":195'), json);
});
