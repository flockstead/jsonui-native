// block の中の、1 つだけの行の中の箱（inline-grid の横送りの帯）の margin（html-margins.ts の marginInsets）。実在のページを一括で取り込んで、
// 横に送る商品の帯（左に 10px の margin を取った inline-grid）が、scroll の中で左端に付き、札がみな 10px 左へずれていたもの。
import assert from "node:assert/strict";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";

type Out = { type?: string; props?: Record<string, unknown>; children?: Out[] };
const box = (p: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 390, height: 100, style: { display: "block" }, children: [], ...p });
const card = (i: number, left: number): SnapshotBox =>
  box({ kind: "text", tag: "a", name: "a.card", text: `商品 ${i}`, x: left + i * 150, y: 0, width: 140, height: 100, style: { display: "block", "font-size": "16px", "background-color": "rgb(240, 240, 240)" } });

/** 横に送る枠の中の block の中に、`display` の帯を `margin-left` だけ離して置いたページ。 */
function page(display: string, style: Record<string, string> = {}, outer: Record<string, string> = {}): SnapshotBox {
  const left = 10;
  const band = box({ name: "div.band", x: left, width: 1490, style: { display, "column-gap": "10px", "margin-left": `${left}px`, "margin-right": "20px", ...style }, children: Array.from({ length: 10 }, (_, i) => card(i, left)) });
  const inner = box({ name: "div.inner", style: { display: "block", ...outer }, children: [band] });
  const scroller = box({ name: "div.scroller", style: { display: "flex", "overflow-x": "auto" }, children: [inner] });
  return box({ tag: "body", name: "body", viewportWidth: 390, viewportHeight: 800, children: [scroller] });
}

/** 帯（商品の札を並べた行）を包む枠の props。 */
function bandHolder(root: SnapshotBox): Record<string, unknown> | undefined {
  const walk = (node: Out): Out | undefined => {
    if ((node.children ?? []).some((c) => c.type === "row" && JSON.stringify(c).includes("商品 0"))) return node;
    for (const c of node.children ?? []) {
      const hit = walk(c);
      if (hit) return hit;
    }
    return undefined;
  };
  return walk(htmlToDocument(root).document.body as unknown as Out)?.props;
}

const start = (props: Record<string, unknown> | undefined): unknown => (props?.padding as Record<string, unknown> | undefined)?.start;

test("1 つだけの inline-grid の帯の左の margin は、包む枠の余白にする", () => {
  assert.equal(start(bandHolder(page("inline-grid"))), 10);
  assert.equal(start(bandHolder(page("inline-flex"))), 10);
});

test("右寄せ・真ん中寄せの行の中の箱は、margin を余白にしない（行の中の位置は寄せ方で決まる）", () => {
  assert.equal(start(bandHolder(page("inline-grid", {}, { "text-align": "center" }))), undefined);
});

test("block の帯は前のまま（block の子の空きとして余白にする）", () => {
  assert.equal(start(bandHolder(page("grid"))), 10);
});
