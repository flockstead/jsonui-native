// block の中の、左右に margin を取って幅を決めた子（html-margin-text.ts の insetSides）。実在のページを一括で取り込んで、
// 左右の margin で真ん中に置いたお知らせの一覧が、幅いっぱいの見出しと並ぶ枠の中で左端に付き、30px 左へずれていたもの。
import assert from "node:assert/strict";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";

type Out = { type?: string; props?: Record<string, unknown>; children?: Out[] };
const box = (p: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 390, height: 40, style: { display: "block" }, children: [], ...p });
const text = (t: string, x: number, y: number, width: number): SnapshotBox =>
  box({ kind: "text", tag: "p", name: "p", text: t, x, y, width, height: 20, style: { display: "block", "font-size": "16px", "line-height": "20px" } });

/** 幅いっぱいの見出しの下に、`left`・`right` の margin を取った一覧と、margin を取った文字だけのボタンを積んだ枠。 */
function page(left: number, right: number): SnapshotBox {
  const width = 390 - left - right;
  const list = box({ tag: "ul", name: "ul.list", x: left, y: 40, width, height: 40, style: { display: "block", "margin-left": `${left}px`, "margin-right": `${right}px`, "background-color": "rgb(240, 240, 240)" }, children: [text("お知らせ 1", left, 40, width), text("お知らせ 2", left, 60, width)] });
  const button = box({ kind: "text", tag: "a", name: "a.more", text: "もっと見る", x: 145, y: 100, width: 100, height: 20, style: { display: "block", "margin-left": "145px", "margin-right": "145px", "font-size": "16px", "background-color": "rgb(0, 0, 0)", color: "rgb(255, 255, 255)" } });
  const head = box({ name: "div.head", y: 0, height: 30, style: { display: "block", "background-color": "rgb(255, 0, 0)" }, children: [text("お知らせ", 0, 5, 390)] });
  const inner = box({ name: "div.inner", height: 120, children: [head, list, button] });
  return box({ tag: "body", name: "body", height: 120, viewportWidth: 390, viewportHeight: 800, children: [inner] });
}

const kids = (root: SnapshotBox): Out[] => ((htmlToDocument(root).document.body as unknown as Out).children?.[0]?.children?.[0]?.children ?? []) as Out[];
const find = (nodes: Out[], text: string): Out | undefined => nodes.find((n) => JSON.stringify(n).includes(text));

test("左右に同じ margin を取った幅を決めた子は、真ん中に寄せる枠で包む（描いた幅のまま）", () => {
  const list = find(kids(page(31, 31)), "お知らせ 1");
  assert.deepEqual(list?.props, { alignment: "center", width: "fill" });
  assert.equal(list?.children?.[0]?.props?.width, 328);
});

test("左右で違う margin は、それぞれを余白にした枠で包む", () => {
  const list = find(kids(page(40, 20)), "お知らせ 1");
  assert.deepEqual(list?.props, { padding: { start: 40, end: 20 }, width: "fill" });
});

test("中身が文字だけの箱（文字のボタン）は包まない", () => {
  const button = find(kids(page(31, 31)), "もっと見る");
  assert.notEqual(button?.props?.alignment, "center");
  assert.ok(!JSON.stringify(button?.props ?? {}).includes('"start":145'), JSON.stringify(button));
});
