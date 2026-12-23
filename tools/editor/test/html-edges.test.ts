// 上・下の辺だけの枠線を divider に写す（html-edges.ts）。実在のページを一括で取り込んで、一覧の行の区切り（border-bottom）・
// 見出しの下線が「辺ごとに違う枠線は取り込めない」として消え、行の境目が分からなくなっていたもの。
import assert from "node:assert/strict";
import { test } from "node:test";
import type { FigmaNode } from "../../figma-plugin/src/figma-tree.ts";
import { edgeLinesOf, wrapWithEdgeLines } from "../src/html-edges.ts";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";
import type { JsonObject } from "../src/json.ts";

const line = (side: string, width: string, color = "rgb(204, 204, 204)", style = "solid"): Record<string, string> => ({ [`border-${side}-width`]: width, [`border-${side}-style`]: style, [`border-${side}-color`]: color });
const box = (partial: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 390, height: 100, style: { display: "block" }, children: [], ...partial });
const text = (t: string, y: number): SnapshotBox => box({ kind: "text", tag: "p", name: "p", text: t, x: 16, y, width: 358, height: 20, style: { display: "block", "font-size": "16px" } });
const body = (children: SnapshotBox[]): SnapshotBox => box({ tag: "body", name: "body", height: 800, viewportWidth: 390, viewportHeight: 800, children });

function nodes(value: unknown): JsonObject[] {
  const out: JsonObject[] = [];
  const walk = (n: unknown): void => {
    if (Array.isArray(n)) n.forEach(walk);
    else if (n !== null && typeof n === "object") {
      out.push(n as JsonObject);
      Object.values(n as JsonObject).forEach(walk);
    }
  };
  walk(value);
  return out;
}
const props = (n: JsonObject): JsonObject => (n.props as JsonObject | undefined) ?? {};

test("上・下の辺だけの実線を読み、左右にある・実線でない・四辺そろいの線は今までどおり", () => {
  assert.deepEqual(edgeLinesOf({ ...line("bottom", "1px") }), { bottom: { width: 1, color: "rgb(204, 204, 204)" } });
  assert.deepEqual(edgeLinesOf({ ...line("top", "3px", "rgb(0, 0, 0)"), ...line("bottom", "1px") }), { top: { width: 3, color: "rgb(0, 0, 0)" }, bottom: { width: 1, color: "rgb(204, 204, 204)" } });
  assert.equal(edgeLinesOf({ ...line("bottom", "1px"), ...line("left", "1px") }), null);
  assert.equal(edgeLinesOf({ ...line("bottom", "1px", undefined, "dashed") }), null);
  assert.equal(edgeLinesOf({ ...line("bottom", "1px", undefined, "none") }), null);
  assert.equal(edgeLinesOf({ ...line("bottom", "0px") }), null);
  assert.equal(edgeLinesOf({}), null);
});

test("包みは枠の大きさの決め方を引き継ぎ、枠は幅いっぱい・高さを決めた枠は線の分を引く", () => {
  const frame: FigmaNode = { type: "FRAME", name: "li", width: 358, height: 50, layoutMode: "VERTICAL", layoutSizingHorizontal: "FIXED", layoutSizingVertical: "FIXED", children: [] };
  const wrapper = wrapWithEdgeLines(frame, { top: { width: 2, color: undefined }, bottom: { width: 1, color: undefined } }, () => []);
  assert.deepEqual([wrapper.layoutSizingHorizontal, wrapper.layoutSizingVertical, wrapper.width, wrapper.height], ["FIXED", "FIXED", 358, 50]);
  assert.deepEqual(wrapper.children!.map((k) => k.type), ["LINE", "FRAME", "LINE"]);
  assert.deepEqual([frame.layoutSizingHorizontal, frame.layoutSizingVertical, frame.height], ["FILL", "FIXED", 47]);
  assert.deepEqual(wrapper.children!.map((k) => k.strokeWeight ?? null), [2, null, 1]);
});

test("取り込むと、一覧の行の下の線が divider になり、知らせを出さない。余白に線の太さを含めない", () => {
  const rows = [0, 1, 2].map((i) => box({ tag: "li", name: "li", y: i * 41, height: 41, style: { display: "list-item", "padding-top": "10px", "padding-bottom": "10px", ...line("bottom", "1px") }, children: [text(`行 ${i}`, i * 41 + 10)] }));
  const { document, warnings } = htmlToDocument(body([box({ tag: "ul", name: "ul", height: 123, children: rows })]));
  const dividers = nodes(document).filter((n) => n.type === "divider");
  assert.equal(dividers.length, 3);
  assert.equal(props(dividers[0]!).color, "#CCCCCC");
  assert.ok(!warnings.some((w) => w.message.includes("辺ごとに違う枠線")));
  // 行の枠の上下の余白は 10（線の 1px を足さない）。左右は子の margin の空き（16）を余白に写したもの（html-margins.ts）。
  assert.ok(nodes(document).some((n) => JSON.stringify(props(n).padding) === '{"vertical":10,"horizontal":16}'), JSON.stringify(document));
});

test("左右の辺の線は、今までどおり飛ばして知らせる", () => {
  const quote = box({ tag: "blockquote", name: "blockquote", height: 40, style: { display: "block", "padding-left": "12px", ...line("left", "4px") }, children: [text("引用", 10)] });
  const { document, warnings } = htmlToDocument(body([quote]));
  assert.equal(nodes(document).filter((n) => n.type === "divider").length, 0);
  assert.ok(warnings.some((w) => w.message.includes("辺ごとに違う枠線")));
});

test("中身なりの枠（中央に寄せた下線付きのリンク）は、包みを描いた幅に決める（画面の幅に伸ばさない）", () => {
  const link = box({ tag: "a", name: "a.more", x: 155, y: 0, width: 80, height: 22, style: { display: "inline-block", ...line("bottom", "2px", "rgb(0, 0, 0)") }, children: [text("もっと見る", 0)] });
  link.children[0] = { ...link.children[0]!, x: 155, width: 80 };
  const column = box({ name: "div.footer", height: 22, style: { display: "flex", "flex-direction": "column", "align-items": "center" }, children: [link] });
  const { document } = htmlToDocument(body([column]));
  const holder = nodes(document).find((n) => n.type === "column" && ((n.children as JsonObject[] | undefined) ?? []).some((k) => k.type === "divider"));
  assert.ok(holder !== undefined);
  assert.equal(props(holder).width, 80, JSON.stringify(holder));
});

test("角丸のある枠の片側の線・不透明度", () => {
  assert.equal(edgeLinesOf({ ...line("bottom", "1px"), "border-bottom-left-radius": "8px" }), null);
  const frame: FigmaNode = { type: "FRAME", name: "f", width: 100, height: 20, opacity: 0.5, layoutSizingHorizontal: "FILL", layoutSizingVertical: "FILL", children: [] };
  const wrapper = wrapWithEdgeLines(frame, { bottom: { width: 1, color: undefined } }, () => []);
  assert.deepEqual([wrapper.opacity, frame.opacity, frame.layoutSizingVertical], [0.5, undefined, "FILL"]);
});

// 下線のボタン（inline-block のリンクに border-bottom）。包みを描いた幅（118px）に決めるので、端末・プレビューの少し広い字で
// 「SHOP / HOLIDAY」と 2 行に折れていた。ブラウザで文字を描いた幅が中身の幅と同じ 1 行の文字は、1 行に限って縮めて収める。
test("中身なりに縮んだ下線のボタンの文字は、1 行に限って縮めて収める（描いた幅が分からない・中身より狭い文字はそのまま）", () => {
  const link = (textWidth: number | undefined): SnapshotBox =>
    box({ kind: "text", tag: "a", name: "a.button", text: "SHOP HOLIDAY", x: 16, y: 40, width: 118, height: 22, ...(textWidth === undefined ? {} : { textWidth }), style: { display: "inline-block", "font-size": "13px", "line-height": "19.5px", "padding-bottom": "2px", ...line("bottom", "1px", "rgb(255, 255, 255)") } });
  const shop = (textWidth: number | undefined) => {
    const out = nodes(htmlToDocument(body([box({ name: "div.wrap", x: 16, y: 40, width: 358, height: 22, children: [link(textWidth)] })])).document).find((n) => n.type === "text" && props(n).text === "SHOP HOLIDAY");
    return out === undefined ? undefined : { maxLines: props(out).maxLines, scale: props(out).minimumScaleFactor };
  };
  assert.deepEqual(shop(118), { maxLines: 1, scale: 0.7 });
  assert.deepEqual(shop(undefined), { maxLines: undefined, scale: undefined });
  assert.deepEqual(shop(90), { maxLines: undefined, scale: undefined });
});
