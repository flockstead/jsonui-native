// 真ん中寄せ（justify-content: center）の横並びでも、描いた子が末尾に寄っていれば末尾に寄せる。
// 読み取りに入らない見えない子が左の空きを取っている形（商品カードの「＋ ADD」のボタン）。
import assert from "node:assert/strict";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";

const box = (name: string, x: number, width: number, style: SnapshotBox["style"], children: SnapshotBox[] = [], text?: string): SnapshotBox => ({
  tag: name.split(".")[0] ?? "div",
  name,
  kind: text === undefined ? "element" : "text",
  x,
  y: 0,
  width,
  height: 36,
  style,
  children,
  ...(text === undefined ? {} : { text }),
});
const row = (iconX: number, textX: number): SnapshotBox =>
  box("body", 0, 390, { display: "block" }, [
    box("button.add", 10, 290, { display: "flex", "justify-content": "center", "align-items": "center", "padding-left": "12px", "padding-right": "10px", "background-color": "rgb(255, 255, 255)" }, [
      box("i.icon", iconX, 20, { display: "block", "background-color": "rgb(0, 0, 0)" }),
      box("span.label", textX, 28, { display: "block", "font-size": "13px", color: "rgb(0, 0, 0)" }, [], "ADD"),
    ]),
  ]);
type Out = { type?: string; props?: Record<string, unknown>; children?: Out[] };
const find = (node: Out, pred: (n: Out) => boolean): Out | undefined => (pred(node) ? node : (node.children ?? []).map((c) => find(c, pred)).find((n) => n !== undefined));
const buttonRow = (snapshot: SnapshotBox): Out | undefined => find(htmlToDocument(snapshot).document.body as unknown as Out, (n) => n.type === "row" && n.props?.background === "#FFFFFF");

test("描いた子が右の端に寄っていれば末尾に寄せる", () => {
  const out = buttonRow(row(238, 262));
  // 中身の前にだけ空きがある（末尾寄せ）。
  assert.deepEqual(out?.children?.map((c) => c.type), ["spacer", "row"]);
});

test("描いた子が真ん中なら、真ん中寄せのまま", () => {
  const out = buttonRow(row(131, 155));
  assert.deepEqual(out?.children?.map((c) => c.type), ["spacer", "row", "spacer"]);
});
