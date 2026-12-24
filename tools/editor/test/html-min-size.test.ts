// 最小の大きさ（min-width・min-height）で描いた札（html-min-size.ts）。実在のページを一括で取り込んで、26px の丸いお気に入りのボタン
// （中身はアイコンの字 1 つ）が字の大きさ（12×18）まで縮み、min-width: 180px のボタンは描いた幅に決めると文字が左に寄っていたもの。
import assert from "node:assert/strict";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";
import { fitsOneLine, flexTextAlign, heldByMin, placesText } from "../src/html-min-size.ts";
import type { JsonObject } from "../src/json.ts";

const box = (partial: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 390, height: 100, style: { display: "block" }, children: [], ...partial });
const body = (children: SnapshotBox[]): SnapshotBox => box({ tag: "body", name: "body", height: 800, viewportWidth: 390, viewportHeight: 800, children });

/** 地の色と角丸のある文字の札（ボタン）。 */
function chip(t: string, x: number, width: number, height: number, style: Record<string, string>): SnapshotBox {
  return box({
    kind: "text",
    tag: "button",
    name: "button.chip",
    text: t,
    x,
    y: 20,
    width,
    height,
    style: { display: "flex", "background-color": "rgb(255, 255, 255)", "border-top-left-radius": "50%", "border-top-right-radius": "50%", "border-bottom-right-radius": "50%", "border-bottom-left-radius": "50%", "font-size": "14px", ...style },
  });
}

/** 文書の body の下で、文字 `t` を持つ text の親（札の枠）。下限の中で揃えるために stack で包んだ枠なら、その stack。 */
function frameOf(root: SnapshotBox, t: string): JsonObject {
  const doc = htmlToDocument(root).document.body as JsonObject;
  let found: JsonObject | undefined;
  (function walk(node: JsonObject, parent?: JsonObject): void {
    for (const child of (node.children ?? []) as JsonObject[]) {
      if (child.type === "text" && (child.props as JsonObject).text === t) found ??= parent?.type === "stack" ? parent : node;
      walk(child, node);
    }
  })(doc);
  assert.ok(found, `${t} の枠が無い`);
  return found!;
}

test("描いた大きさが min-width・min-height ちょうど（差 0.5px まで）なら、その向きは最小の大きさで決まった", () => {
  const at = (width: number, height: number, style: Record<string, string>) => heldByMin(box({ width, height, style }));
  assert.deepEqual(at(26, 26, { "min-width": "26px", "min-height": "26px" }), { width: true, height: true });
  assert.deepEqual(at(26.5, 25.5, { "min-width": "26px", "min-height": "26px" }), { width: true, height: true }, "差 0.5px は丸め");
  assert.deepEqual(at(26.6, 25.4, { "min-width": "26px", "min-height": "26px" }), { width: false, height: false }, "差 0.6px は中身で広がった");
  assert.deepEqual(at(180, 47, { "min-width": "180px", "min-height": "44px" }), { width: true, height: false }, "高さは中身と余白で決まった");
  assert.deepEqual(at(26, 26, {}), { width: false, height: false }, "最小の大きさが無い");
  assert.deepEqual(at(0, 0, { "min-width": "0px", "min-height": "0px" }), { width: false, height: false }, "0 は既定");
  assert.deepEqual(at(50, 50, { "min-width": "50%", "min-height": "auto" }), { width: false, height: false }, "px でない値は読まない");
});

test("flex の箱の中の 1 つの文字の位置は、行なら横が justify-content・縦が align-items、縦の向きはその逆", () => {
  assert.deepEqual(flexTextAlign({ display: "flex", "justify-content": "center", "align-items": "center" }), { x: "CENTER", y: "CENTER" });
  assert.deepEqual(flexTextAlign({ display: "inline-flex", "justify-content": "flex-end" }), { x: "MAX", y: "MIN" });
  assert.deepEqual(flexTextAlign({ display: "flex", "justify-content": "flow-end", "align-items": "end" }), { x: "MAX", y: "MAX" }, "Chromium の flow-end");
  assert.deepEqual(flexTextAlign({ display: "flex", "justify-content": "unsafe center", "align-items": "safe center" }), { x: "CENTER", y: "CENTER" });
  assert.deepEqual(flexTextAlign({ display: "flex", "flex-direction": "column", "align-items": "center", "justify-content": "flex-end" }), { x: "CENTER", y: "MAX" });
  assert.deepEqual(flexTextAlign({ display: "flex", "flex-direction": "column-reverse" }), { x: "MIN", y: "MAX" }, "逆向きの列は下から");
  assert.deepEqual(flexTextAlign({ display: "flex", "flex-direction": "row-reverse" }), { x: "MAX", y: "MIN" }, "逆向きの行は右から");
  assert.deepEqual(flexTextAlign({ display: "flex", "flex-direction": "row-reverse", "justify-content": "flex-end" }), { x: "MIN", y: "MIN" });
  assert.deepEqual(flexTextAlign({ display: "flex", "flex-direction": "row-reverse", "justify-content": "end" }), { x: "MAX", y: "MIN" }, "end は書く向きで決まる");
  assert.deepEqual(flexTextAlign({ display: "flex", "justify-content": "space-around" }), { x: "CENTER", y: "MIN" }, "子が 1 つなら真ん中");
  assert.deepEqual(flexTextAlign({ display: "flex", "justify-content": "space-evenly" }), { x: "CENTER", y: "MIN" });
  assert.deepEqual(flexTextAlign({ display: "flex", "justify-content": "space-between" }), { x: "MIN", y: "MIN" }, "子が 1 つなら先頭");
  assert.deepEqual(flexTextAlign({ display: "flex", "flex-direction": "row-reverse", "justify-content": "space-between" }), { x: "MAX", y: "MIN" });
  assert.deepEqual(flexTextAlign({ display: "flex", "align-items": "stretch" }), { x: "MIN", y: "MIN" });
  assert.equal(flexTextAlign({ display: "block", "justify-content": "center" }), undefined, "flex でなければ text-align に任せる");
});

test("最小の大きさで描いた丸いボタンは、中身なりと下限（minWidth・minHeight）で描いた大きさを保つ", () => {
  const button = chip("♡", 149, 26, 26, { "justify-content": "center", "align-items": "center", "min-width": "26px", "min-height": "26px" });
  const props = frameOf(body([button]), "♡").props as JsonObject;
  assert.equal(props.minWidth, 26);
  assert.equal(props.minHeight, 26);
  assert.equal(props.width, undefined, "大きい字では、ブラウザと同じく下限より広がる");
  assert.equal(props.height, undefined);
  assert.equal(props.alignment, "center");
  assert.equal(frameOf(body([button]), "♡").type, "stack", "下限の中で縦も真ん中に置く（column の spacer は下限の分までは伸びない）");
  const plain = chip("♡", 149, 20, 26, { "justify-content": "center", "align-items": "center" });
  const hug = frameOf(body([plain]), "♡").props as JsonObject;
  assert.equal(hug.width, undefined, "最小の大きさが無く、字のおおよその幅に近い札は中身なり（今までどおり）");
});

test("min-width で広げた flex のボタンは、描いた幅を下限にして文字を justify-content で真ん中に寄せる", () => {
  const button = chip("SHOP ALL", 105, 180, 47, { "justify-content": "center", "align-items": "center", "padding-left": "32px", "padding-right": "32px", "min-width": "180px", "min-height": "44px" });
  const props = frameOf(body([button]), "SHOP ALL").props as JsonObject;
  assert.equal(props.minWidth, 180);
  assert.equal(props.height, undefined, "高さは中身と余白で決まった");
  assert.equal(props.alignment, "center");
});

test("1 行の見積もり：全角は 1em・ほかは 0.6em、字の間を足し、1.25 倍の余裕で幅に収まるか", () => {
  const style = { "font-size": "10px" };
  assert.equal(fitsOneLine("abcd", style, 30), true, "6×4×1.25 = 30");
  assert.equal(fitsOneLine("abcd", style, 29.9), false);
  assert.equal(fitsOneLine("かな", style, 25), true, "10×2×1.25 = 25");
  assert.equal(fitsOneLine("かな", style, 24.9), false);
  assert.equal(fitsOneLine("ab", { ...style, "letter-spacing": "2px" }, 20), true, "(6+2)×2×1.25 = 20");
  assert.equal(fitsOneLine("a\nb", style, 1000), false, "改行のある文字");
  assert.equal(fitsOneLine("", style, 0), true, "空の文字");
});

test("最小の高さは、折れない文字（1 行に限った文字・余裕をもって 1 行に収まる文字）だけ描いた高さを下限にする", () => {
  const style = { "justify-content": "center", "align-items": "center", "min-height": "44px" };
  const word = frameOf(body([chip("購入", 20, 120, 44, style)]), "購入").props as JsonObject;
  assert.equal(word.minHeight, 44);
  const words = frameOf(body([chip("Add to cart", 20, 120, 44, style)]), "Add to cart").props as JsonObject;
  assert.equal(words.minHeight, 44, "余裕をもって 1 行に収まる文字");
  const tight = frameOf(body([chip("Add to cart now", 20, 120, 44, style)]), "Add to cart now").props as JsonObject;
  assert.equal(tight.minHeight, undefined, "端末の字が広いと折れうる文字は中身なり");
  const nowrap = frameOf(body([chip("Add to cart now", 20, 120, 44, { ...style, "white-space": "nowrap" })]), "Add to cart now").props as JsonObject;
  assert.equal(nowrap.minHeight, 44, "1 行に限った文字は下限にする");
  const taller = frameOf(body([chip("購入", 20, 120, 45, style)]), "購入").props as JsonObject;
  assert.equal(taller.minHeight, undefined, "最小より 1px 高ければ中身で決まった");
});

test("最小の幅で決めた札の中の「…」に省略する文字は、札の幅いっぱい", () => {
  const button = chip("とても長いお知らせの文字", 20, 100, 30, { "min-width": "100px", "text-overflow": "ellipsis", "white-space": "nowrap", "overflow-x": "hidden" });
  const frame = frameOf(body([button]), "とても長いお知らせの文字");
  assert.equal((frame.props as JsonObject).width, 100);
  const label = (frame.children as JsonObject[])[0]!;
  assert.equal((label.props as JsonObject).width, "fill");
});

test("CSS で幅を決めた札（中身の字よりずっと広い）は、最小の大きさが無くても描いた幅のまま", () => {
  const rank = chip("1", 10, 24, 24, { "text-align": "center", "line-height": "24px", "font-size": "11px", "border-top-left-radius": "0px", "border-top-right-radius": "0px", "border-bottom-right-radius": "0px", "border-bottom-left-radius": "0px" });
  assert.equal((frameOf(body([rank]), "1").props as JsonObject).width, 24, "0.6×11×1.5+8 = 17.9 より広い");
  const narrow = chip("1", 10, 17, 24, { "text-align": "center", "font-size": "11px" });
  assert.equal((frameOf(body([narrow]), "1").props as JsonObject).width, undefined, "字のおおよその幅に近い札は中身なり");
});

test("箱の無い flex の文字の箱（真ん中に寄せた a）は、枠で包んで寄せと高さを残す（文字が左上に寄り、下の中身が上へずれていた）", () => {
  const link = (t: string, style: Record<string, string> = {}): SnapshotBox =>
    box({ kind: "text", tag: "a", name: "a.more", text: t, x: 22, y: 21, width: 346, height: 52, style: { display: "flex", "justify-content": "center", "align-items": "center", "font-size": "11px", "line-height": "17px", ...style } });
  assert.equal(placesText(link("MORE")), true);
  assert.equal(placesText(link("MORE", { "justify-content": "flex-start", "align-items": "flex-start" })), false, "先頭に置くなら包まない");
  assert.equal(placesText(link("MORE", { display: "block" })), false, "flex でなければ text-align に任せる");
  assert.equal(placesText(link("")), false, "文字の無い箱");
  assert.equal(placesText(link("とても長い説明の文がこの幅には一行で収まらずに折り返して何行にもなるのでよせではなくテキストの揃えで並ぶ")), false, "折れる文字");
  const holder = htmlToDocument(body([box({ x: 21, y: 20, width: 348, height: 54, style: { display: "block" }, children: [link("MORE")] })]));
  const found: JsonObject[] = [];
  const walk = (n: unknown): void => {
    if (Array.isArray(n)) n.forEach(walk);
    else if (n !== null && typeof n === "object") {
      const o = n as JsonObject;
      if (o.type === "column" && ((o.children as JsonObject[] | undefined) ?? []).some((c) => (c.props as JsonObject | undefined)?.text === "MORE")) found.push(o);
      Object.values(o).forEach(walk);
    }
  };
  walk(holder);
  const props = found[0]?.props as JsonObject | undefined;
  assert.equal(props?.alignment, "center");
  assert.equal(props?.height, 52);
  assert.equal(props?.width, 346);
});
