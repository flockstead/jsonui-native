// にじみの余白（html-bleed.ts）。グラデーションで切り抜いた大きな「%」が「padding: 10px; margin: -10px」で
// 描く範囲だけを広げていて、取り込みが余白込みの箱で置いたため、狭い列より広い箱になって切れ、縦にも余白の分だけ空いていたもの。
import assert from "node:assert/strict";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";
import { trimBleedPadding } from "../src/html-bleed.ts";
import type { JsonObject } from "../src/json.ts";

const box = (partial: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 390, height: 100, style: { display: "block" }, children: [], ...partial });
const CLIPPED = { "background-image": "linear-gradient(rgb(236, 208, 142), rgb(211, 172, 95))", "background-clip": "text", color: "rgba(0, 0, 0, 0)" };
const BLEED = { "padding-top": "25px", "padding-right": "10px", "padding-bottom": "25px", "padding-left": "10px", "margin-top": "-25px", "margin-right": "-10px", "margin-bottom": "-25px", "margin-left": "-10px" };

/** 幅 94 の列の中の、余白込みで幅 114 の「%」（中身は列と同じ 94）。 */
function percent(style: Record<string, string> = {}): SnapshotBox {
  return box({ kind: "text", tag: "b", name: "b.pct", text: "%", x: 250, y: 325, width: 114, height: 143, style: { display: "block", "font-size": "124px", "font-weight": "700", ...CLIPPED, ...BLEED, ...style } });
}

test("文字の余白を margin で打ち消した分は外し、箱を中身の大きさにする", () => {
  const input = percent();
  const out = trimBleedPadding(box({ x: 260, y: 350, width: 94, height: 149, style: { display: "flex", "flex-direction": "column" }, children: [input] }));
  const pct = out.children[0]!;
  assert.deepEqual([pct.x, pct.y, pct.width, pct.height], [260, 350, 94, 93]);
  assert.deepEqual([pct.style["padding-left"], pct.style["padding-top"], pct.style["margin-left"], pct.style["margin-top"]], ["0px", "0px", "0px", "0px"]);
  assert.equal(input.x, 250, "入力は変えない");
});

test("余白より小さい打ち消しはその分だけ、margin の無い辺・正の margin は触らない", () => {
  const out = trimBleedPadding(percent({ "margin-left": "-4px", "margin-right": "6px", "margin-top": "0px", "margin-bottom": "" }));
  assert.deepEqual([out.x, out.y, out.width, out.height], [254, 325, 110, 143]);
  assert.deepEqual([out.style["padding-left"], out.style["padding-right"], out.style["padding-top"]], ["6px", "10px", "25px"]);
});

test("余白に何か描く箱（地の色・切り抜かない背景の画像・影・その辺の枠線）と absolute は触らない", () => {
  const painted: Record<string, string>[] = [
    { "background-color": "rgb(0, 0, 0)" },
    { "background-clip": "border-box" },
    { "box-shadow": "rgb(0, 0, 0) 0px 2px 4px 0px" },
    { position: "absolute" },
  ];
  for (const style of painted) {
    const input = percent(style);
    assert.equal(trimBleedPadding(input), input, JSON.stringify(style));
  }
  const bordered = trimBleedPadding(percent({ "border-left-width": "2px", "border-left-style": "solid" }));
  assert.deepEqual([bordered.x, bordered.width, bordered.style["padding-left"]], [250, 104, "10px"], "枠線のある左は残し、右は外す");
});

test("入れ物は左右だけ外す（上下の打ち消しは前の節に重ねて引き上げる書き方なので残す）", () => {
  const strip = box({ x: 0, y: 100, width: 390, height: 200, style: { display: "flex", "padding-left": "16px", "padding-right": "16px", "margin-left": "-16px", "margin-right": "-16px", "padding-top": "60px", "margin-top": "-60px" } });
  const out = trimBleedPadding(strip);
  assert.deepEqual([out.x, out.y, out.width, out.height, out.style["padding-top"]], [16, 100, 358, 200, "60px"]);
});

test("打ち消しが無ければ同じ木を返す", () => {
  const root = box({ children: [box({ kind: "text", text: "本文", style: { display: "block", "padding-left": "10px" } })] });
  assert.equal(trimBleedPadding(root), root);
});

test("取り込み：狭い列の中のにじみの余白の文字は、余白を書かず列の中に収める", () => {
  const column = box({ tag: "span", name: "span.unit", x: 260, y: 350, width: 94, height: 149, style: { display: "flex", "flex-direction": "column" }, children: [percent()] });
  const root = box({ tag: "body", name: "body", height: 800, viewportWidth: 390, viewportHeight: 800, children: [column] });
  const doc = htmlToDocument(root).document;
  const texts: JsonObject[] = [];
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) node.forEach(walk);
    else if (node !== null && typeof node === "object") {
      const n = node as JsonObject;
      if (n.type === "text") texts.push(n);
      Object.values(n).forEach(walk);
    }
  };
  walk(doc);
  assert.equal(texts.length, 1);
  const json = JSON.stringify(doc);
  assert.equal(/"(horizontal|vertical|top)":(10|25)\b/.test(json), false, `にじみの余白を書かない: ${json}`);
});
