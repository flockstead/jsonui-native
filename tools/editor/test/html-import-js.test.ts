// JS を動かして描いたページ（#717）で崩れた所を、架空の箱で確かめる。流れる帯・星の評価・グリッドの最後の行・中身の無い棒。
import assert from "node:assert/strict";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";
import type { JsonObject } from "../src/json.ts";

const box = (partial: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 390, height: 100, style: {}, children: [], ...partial });
const text = (t: string, x: number, y: number, width: number, extra: Partial<SnapshotBox> = {}): SnapshotBox =>
  box({ kind: "text", tag: "span", name: "span", text: t, x, y, width, height: 20, style: { "font-size": "16px" }, ...extra });
const body = (children: SnapshotBox[]): SnapshotBox => box({ tag: "body", name: "body", height: 800, viewportWidth: 390, viewportHeight: 800, children });
const props = (n: JsonObject | undefined): JsonObject => (n?.props ?? {}) as JsonObject;

function nodes(value: unknown): JsonObject[] {
  const out: JsonObject[] = [];
  const walk = (v: unknown): void => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v !== null && typeof v === "object") {
      const o = v as JsonObject;
      if (typeof o.type === "string") out.push(o);
      Object.values(o).forEach(walk);
    }
  };
  walk(value);
  return out;
}

test("左へ送った途中で描いた流れる帯（枠の 2 倍以上の幅）は横の scroll にし、項目を縮めない", () => {
  // 幅 200 の窓の中で、幅 900 の帯が左へ 100 ずれている（transform で流している途中）。
  const items = Array.from({ length: 10 }, (_, i) =>
    box({ tag: "li", name: "li.item", x: 90 + i * 90, y: 0, width: 90, height: 60, style: { display: "flex", "flex-direction": "column" }, children: [text(`賞${i}`, 95 + i * 90, 10, 60)] }),
  );
  const track = box({ tag: "ul", name: "ul.track", x: 90, width: 900, height: 60, style: { display: "flex" }, children: items });
  const view = box({ name: "div.view", x: 190, width: 200, height: 60, style: { display: "flex" }, children: [track] });
  const { document } = htmlToDocument(body([view]));
  const scroll = nodes(document).find((n) => n.type === "scroll" && props(n).axis === "horizontal");
  assert.ok(scroll !== undefined, "横の scroll にする");
  const row = nodes(scroll).find((n) => n.type === "row" && JSON.stringify(n).includes("賞9"));
  assert.equal(props(row).width, 900);
});

test("帯が枠の 2 倍未満の幅なら、左からはみ出していても今までどおり（全幅の帯の負の margin）", () => {
  const items = [0, 1, 2].map((i) => box({ name: "div.cell", x: -20 + i * 143, y: 0, width: 143, height: 40, children: [text(`項${i}`, -10 + i * 143, 10, 60)] }));
  const band = box({ name: "div.band", x: -20, width: 430, height: 40, style: { display: "flex" }, children: items });
  const wrap = box({ name: "div.wrap", x: 0, width: 390, height: 40, children: [band] });
  const { document } = htmlToDocument(body([wrap]));
  assert.equal(nodes(document).filter((n) => n.type === "scroll" && props(n).axis === "horizontal").length, 0);
});

test("星の評価（土台の星と、absolute で重ねた塗りの星）は横並びの残りに広げず、塗りを左に寄せる", () => {
  const stars = (x: number, color: string): SnapshotBox[] => Array.from({ length: 5 }, (_, i) => text("★", x + i * 12.16, 0, 12.16, { height: 11, style: { "font-size": "11px", color } }));
  const bg = box({ name: "div.bg", x: 40, width: 60.8, height: 11, style: { display: "flex" }, children: stars(40, "rgb(223, 227, 231)") });
  const fill = box({ name: "div.fill", x: 40, width: 58.84, height: 11, style: { display: "flex", position: "absolute", "overflow-x": "hidden" }, children: stars(40, "rgb(255, 180, 0)") });
  const holder = box({ name: "div.stars", x: 40, width: 60.8, height: 11, style: { display: "block", position: "relative" }, children: [bg, fill] });
  const rating = box({ tag: "a", name: "a.rating", x: 20, width: 150, height: 11, style: { display: "flex", "column-gap": "5px" }, children: [text("4.8", 20, 0, 15, { height: 11 }), holder, text("(82)", 106, 0, 17, { height: 11 })] });
  const { document } = htmlToDocument(body([rating]));
  const row = nodes(document).find((n) => n.type === "row" && JSON.stringify(n).includes("(82)"))!;
  const block = (row.children as JsonObject[])[1]!;
  assert.equal(props(block).width, 60.8, "星の塊は残りの幅を取らず、描いた幅");
  const layer = (block.children as JsonObject[])[1]!;
  assert.equal(props(layer).alignment, "start");
});

test("グリッドの最後の短い行は、セルを等分に伸ばさない（2 つのロゴが半分ずつに広がらない）", () => {
  const cell = (x: number, y: number): SnapshotBox =>
    box({ tag: "li", name: "li", x, y, width: 66, height: 35, children: [box({ tag: "img", name: "img", x, y, width: 66, height: 35, src: `https://example.com/pay-${x}-${y}.png` })] });
  const cells = [0, 40, 80].flatMap((y) => (y === 80 ? [20, 91] : [20, 91, 162, 233, 304]).map((x) => cell(x, y)));
  const grid = box({ tag: "ul", name: "ul.pay", x: 20, width: 350, height: 115, style: { display: "grid", "row-gap": "5px", "column-gap": "5px" }, children: cells });
  const { document } = htmlToDocument(body([grid]));
  const images = nodes(document).filter((n) => n.type === "image");
  assert.equal(images.length, 12);
  // ほかの行の li は今までどおり等分に伸ばす。
  const rows = nodes(document).filter((n) => n.type === "row" && JSON.stringify(n).includes("pay-"));
  // 最後の行のセルは列の幅 66 のまま（セルか中の画像のどちらかが 66）。
  const last = (rows[2]!.children as JsonObject[]).map((k) => (props(k).width === 66 ? 66 : props(nodes(k).find((n) => n.type === "image")).width));
  assert.deepEqual(last, [66, 66], JSON.stringify(rows[2]));
  assert.equal(props((rows[0]!.children as JsonObject[])[0]).width, "fill");
  assert.notEqual(props((rows[2]!.children as JsonObject[])[0]).width, "fill");
});

test("中身の無い枠（進み具合の棒・丸いボタン）は描いた幅を残す（中身に合わせると幅 0 で消える）", () => {
  const bar = box({ name: "div.progress", x: 16, width: 250, height: 3, style: { display: "block", "background-color": "rgba(11, 10, 9, 0.15)" } });
  const button = box({ tag: "button", name: "button.arrow", x: 286, width: 40, height: 40, style: { display: "block", "border-top-width": "1px", "border-right-width": "1px", "border-bottom-width": "1px", "border-left-width": "1px", "border-top-style": "solid", "border-right-style": "solid", "border-bottom-style": "solid", "border-left-style": "solid", "border-top-color": "rgb(0, 0, 0)", "border-right-color": "rgb(0, 0, 0)", "border-bottom-color": "rgb(0, 0, 0)", "border-left-color": "rgb(0, 0, 0)" } });
  const controls = box({ name: "div.controls", x: 16, width: 358, height: 40, style: { display: "flex", "align-items": "center", "column-gap": "20px" }, children: [bar, button] });
  const { document } = htmlToDocument(body([controls]));
  const row = nodes(document).find((n) => n.type === "row" && (n.children as JsonObject[] | undefined)?.length === 2)!;
  assert.deepEqual((row.children as JsonObject[]).map((k) => props(k).width), [250, 40]);
});

// ---- 残りの幅の測り方（描いた位置で測る） ----

/** 横並びの中の、文字の列を包む中身なりの枠（li > p の形。p は枠の幅いっぱい）。 */
const textCell = (t: string, x: number, y: number, width: number): SnapshotBox =>
  box({ name: "div.cell", x, y, width, height: 20, children: [text(t, x, y, width, { tag: "p", name: "p" })] });

test("グリッドの最後の短い行は、文字のセルも等分に伸ばさない", () => {
  const xs = [20, 91, 162, 233, 304];
  const cells = [0, 25, 50].flatMap((y) => (y === 50 ? xs.slice(0, 2) : xs).map((x) => textCell(`項${x}-${y}`, x, y, 66)));
  const grid = box({ tag: "ul", name: "ul.grid", x: 20, width: 350, height: 70, style: { display: "grid", "row-gap": "5px", "column-gap": "5px" }, children: cells });
  const { document } = htmlToDocument(body([grid]));
  const rows = nodes(document).filter((n) => n.type === "row" && JSON.stringify(n).includes("項"));
  assert.equal(rows.length, 3);
  assert.deepEqual((rows[2]!.children as JsonObject[]).map((k) => props(k).width === "fill"), [false, false]);
});

test("すき間がそろわない横並びでも、描いたときに残りを取っていた文字の列は幅いっぱい", () => {
  const icon = box({ tag: "img", name: "img", x: 16, width: 40, height: 40, src: "https://example.com/icon.png" });
  const badge = text("新着", 326, 10, 48);
  const row = box({ name: "div.item", x: 0, width: 390, height: 40, style: { display: "flex", "padding-left": "16px", "padding-right": "16px" }, children: [icon, textCell("本文の説明", 64, 0, 238), badge] });
  const { document } = htmlToDocument(body([row]));
  const out = nodes(document).find((n) => n.type === "row" && JSON.stringify(n).includes("本文の説明"))!;
  assert.equal(props((out.children as JsonObject[])[1]).width, "fill");
});

test("両端揃えでも、子が枠の端から端まで届いていれば文字の列は幅いっぱい。届いていなければ子を描いた幅に決め、中の文字は折り返せるまま", () => {
  const grow = box({ name: "div.row", x: 0, width: 390, height: 20, style: { display: "flex", "justify-content": "space-between", "column-gap": "16px", "padding-left": "20px", "padding-right": "20px" }, children: [textCell("左の長い見出し", 20, 0, 270), text("右", 306, 0, 64)] });
  const apart = box({ name: "div.row2", x: 0, y: 30, width: 390, height: 20, style: { display: "flex", "padding-left": "20px", "padding-right": "20px" }, children: [textCell("お知らせ一覧", 20, 30, 120), text("すべて見る", 150, 30, 80)] });
  const { document } = htmlToDocument(body([grow, apart]));
  const first = nodes(document).find((n) => n.type === "row" && JSON.stringify(n).includes("左の長い見出し"))!;
  assert.equal(props((first.children as JsonObject[])[0]).width, "fill");
  const second = nodes(document).find((n) => n.type === "row" && JSON.stringify(n).includes("お知らせ一覧"))!;
  const cell = (second.children as JsonObject[])[0]!;
  assert.equal(props(cell).width, 120);
  assert.equal(props(nodes(cell).find((n) => n.type === "text")).width, "fill");
});

test("幅の決まったカードが 2 枚並び、右に空きがある形でも、2 枚とも描いた幅で残る（中身なりにして 2 枚目を押し出さない）", () => {
  const card = (x: number, t: string): SnapshotBox =>
    box({ tag: "article", name: "article.card", x, width: 166, height: 60, style: { display: "grid" }, children: [box({ name: "div.body", x: x + 10, width: 146, height: 40, children: [text(t, x + 10, 0, 146, { tag: "h3", name: "h3" })] })] });
  const grid = box({ name: "div.grid", x: 0, width: 390, height: 60, style: { display: "flex", "column-gap": "10px", "padding-left": "14px", "padding-right": "14px" }, children: [card(14, "冷蔵庫 23L の説明の長い名前"), card(190, "冷蔵庫 40L の説明の長い名前")] });
  const { document } = htmlToDocument(body([grid]));
  const row = nodes(document).find((n) => n.type === "row" && JSON.stringify(n).includes("40L"))!;
  assert.deepEqual((row.children as JsonObject[]).map((k) => props(k).width), [166, 166]);
});
