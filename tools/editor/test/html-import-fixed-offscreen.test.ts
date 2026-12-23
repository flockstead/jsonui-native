// 窓の外へ引っ込めた fixed の要素の写し方。実在のページを一括で取り込んで、transform で窓の右の外へ送ったカートの引き出し
// （閉じた状態）が、ページの中身と同じ広さ（引き出しの分だけ右へ広がる）の中にあるとみなされ、画面の途中に描かれていた。
import assert from "node:assert/strict";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";

const box = (partial: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 390, height: 100, style: { display: "block" }, children: [], ...partial });
const text = (t: string, x: number, y: number): SnapshotBox => box({ kind: "text", tag: "p", name: "p", text: t, x, y, width: 200, height: 20, style: { display: "block", "font-size": "16px" } });
const body = (children: SnapshotBox[]): SnapshotBox => box({ tag: "body", name: "body", height: 1600, viewportWidth: 390, viewportHeight: 844, children });

const content = box({ name: "main", y: 0, height: 1600, children: [text("本文の見出し", 20, 20)] });
const drawer = (x: number, y = 0): SnapshotBox =>
  box({ name: "div.drawer", x, y, width: 390, height: 844, style: { display: "flex", position: "fixed", transform: `matrix(1, 0, 0, 1, ${x}, 0)`, "z-index": "90", "background-color": "rgb(255, 255, 255)" }, children: [text("カートは空です", x + 20, y + 120)] });

test("窓の右の外へ送った fixed の引き出しは描かない", () => {
  const { document, warnings } = htmlToDocument(body([content, drawer(390)]));
  const json = JSON.stringify(document);
  assert.ok(json.includes("本文の見出し"));
  assert.ok(!json.includes("カートは空です"));
  assert.ok(warnings.some((w) => w.message.includes("画面の外に置いた fixed")));
});

test("窓の下の外へ送った fixed の要素も描かない", () => {
  const json = JSON.stringify(htmlToDocument(body([content, drawer(0, 844)])).document);
  assert.ok(!json.includes("カートは空です"));
});

test("窓に少しでも掛かる fixed の要素は描く", () => {
  const json = JSON.stringify(htmlToDocument(body([content, drawer(380)])).document);
  assert.ok(json.includes("カートは空です"));
  const bar = box({ name: "div.bar", y: 784, height: 60, style: { display: "block", position: "fixed", "background-color": "rgb(0, 0, 0)" }, children: [text("今すぐ買う", 20, 800)] });
  assert.ok(JSON.stringify(htmlToDocument(body([content, bar])).document).includes("今すぐ買う"));
});
