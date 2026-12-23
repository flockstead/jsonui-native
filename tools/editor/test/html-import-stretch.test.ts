// 左右に張った absolute の横並び（html-stretch.ts）。実在の EC のページで、写真の下に `left: 10px; right: 10px` で並べた
// 「SHOP MEN」「SHOP WOMEN」の 2 つのボタンの行が中身なりになり、ボタンが文字の幅まで縮んで真ん中に寄っていた。
import assert from "node:assert/strict";
import { test } from "node:test";
import type { FigmaNode } from "../../figma-plugin/src/figma-tree.ts";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";
import { stretchedRow } from "../src/html-stretch.ts";
import type { JsonObject } from "../src/json.ts";

const box = (partial: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 390, height: 100, style: { display: "block" }, children: [], ...partial });
const body = (children: SnapshotBox[]): SnapshotBox => box({ tag: "body", name: "body", height: 800, viewportWidth: 390, viewportHeight: 800, children });
const button = (t: string, x: number, width: number): SnapshotBox =>
  box({ kind: "text", tag: "a", name: "a.button", text: t, x, y: 470, width, height: 33, style: { display: "flex", "justify-content": "center", "text-align": "center", "padding-left": "16px", "padding-right": "16px", "font-size": "13px", "border-top-width": "1px", "border-top-style": "solid", "border-top-color": "rgb(255, 255, 255)" } });
const row = (x: number, width: number, kids: SnapshotBox[]): SnapshotBox =>
  box({ name: "div.buttons", x, y: 470, width, height: 33, style: { display: "flex", position: "absolute", "column-gap": "10px" }, children: kids });
const card = (overlay: SnapshotBox): SnapshotBox =>
  box({ name: "div.card", x: 10, y: 0, width: 370, height: 513, style: { display: "block", position: "relative", "background-color": "rgb(40, 40, 40)" }, children: [overlay] });
const hug = (): FigmaNode => ({ type: "FRAME", name: "row", width: 0, height: 0, layoutMode: "HORIZONTAL", layoutSizingHorizontal: "HUG", layoutSizingVertical: "HUG", children: [] });
const area = { x: 10, y: 0, width: 370, height: 513 };

function find(document: unknown, pred: (n: JsonObject) => boolean): JsonObject | undefined {
  let found: JsonObject | undefined;
  const walk = (n: unknown): void => {
    if (found !== undefined) return;
    if (Array.isArray(n)) n.forEach(walk);
    else if (n !== null && typeof n === "object") {
      if (pred(n as JsonObject)) found = n as JsonObject;
      else Object.values(n as JsonObject).forEach(walk);
    }
  };
  walk(document);
  return found;
}
const props = (n: JsonObject | undefined): JsonObject => (n?.props as JsonObject | undefined) ?? {};

test("左右の空きがそろい、子が端から端まで並ぶ横並びは、左右に張った行（空きを返す）", () => {
  assert.equal(stretchedRow(row(20, 350, [button("SHOP MEN", 20, 170), button("SHOP WOMEN", 200, 170)]), hug(), area), 10);
});

test("左右の空きの差・子の端は丸めの許し（1.5px）まで", () => {
  // 右の空き 11.5（差 1.5）は張った行、11.6 は違う。
  assert.equal(stretchedRow(row(20, 348.5, [button("左", 20, 169.25), button("右", 199.25, 169.25)]), hug(), area), 10);
  assert.equal(stretchedRow(row(20, 348.4, [button("左", 20, 169.2), button("右", 199.2, 169.2)]), hug(), area), null);
});

test("真ん中に置いた中身なりの札・子が 1 つ・子が端まで届かない・狭い行は、張った行とみなさない", () => {
  // 子が端まで届かない（中身なりの 2 つのボタンを真ん中に寄せた行）。
  assert.equal(stretchedRow(row(95, 200, [button("左", 95, 90), button("右", 195, 90)]), hug(), area), null);
  // 子が 1 つ。
  assert.equal(stretchedRow(row(20, 350, [button("ひとつ", 20, 350)]), hug(), area), null);
  // 枠の半分より狭い。
  assert.equal(stretchedRow(row(110, 170, [button("左", 110, 80), button("右", 200, 80)]), hug(), area), null);
  // 左に寄せた行（左右の空きが違う）。
  assert.equal(stretchedRow(row(10, 300, [button("左", 10, 145), button("右", 165, 145)]), hug(), area), null);
  // 縦に積む枠・幅を決めた枠は対象外。
  assert.equal(stretchedRow(row(20, 350, [button("左", 20, 170), button("右", 200, 170)]), { ...hug(), layoutMode: "VERTICAL" }, area), null);
  assert.equal(stretchedRow(row(20, 350, [button("左", 20, 170), button("右", 200, 170)]), { ...hug(), layoutSizingHorizontal: "FIXED" }, area), null);
});

test("写真の下に左右に張った 2 つのボタンは、層いっぱいに広げて左右の空きを余白にし、ボタンを等分にする", () => {
  const { document } = htmlToDocument(body([card(row(20, 350, [button("SHOP MEN", 20, 170), button("SHOP WOMEN", 200, 170)]))]));
  const layer = find(document, (n) => n.type === "stack" && find(n, (d) => props(d).text === "SHOP MEN") !== undefined && (props(n).alignment === "bottom" || props(n).alignment === "bottomStart"));
  assert.ok(layer !== undefined, JSON.stringify(document));
  assert.equal((props(layer).padding as JsonObject | undefined)?.start, 10, JSON.stringify(layer));
  assert.equal((props(layer).padding as JsonObject | undefined)?.end, 10, JSON.stringify(layer));
  const line = find(layer, (n) => n.type === "row");
  assert.equal(props(line).width, "fill", JSON.stringify(line));
  const cells = (line?.children as JsonObject[] | undefined) ?? [];
  assert.equal(cells.length, 2);
  for (const c of cells) assert.equal(props(c).width, "fill", JSON.stringify(c));
});

test("幅のそろわない子・塗りの無い子・子が 4 つの行は張らない（広い端末で伸ばすと崩れる）", () => {
  // 幅のそろわない子（真ん中に置いた幅の決まったカードの中身など）。
  assert.equal(stretchedRow(row(20, 350, [button("戻る", 20, 100), button("すべての商品を見る", 130, 240)]), hug(), area), null);
  // 塗りも枠線も無い子（文字だけの札）。
  const plain = (t: string, x: number): SnapshotBox => ({ ...button(t, x, 170), style: { display: "flex", "padding-left": "16px" } });
  assert.equal(stretchedRow(row(20, 350, [plain("左", 20), plain("右", 200)]), hug(), area), null);
  // 子が 4 つ（札の組）。
  assert.equal(stretchedRow(row(20, 350, [button("一", 20, 80), button("二", 110, 80), button("三", 200, 80), button("四", 290, 80)]), hug(), area), null);
  // 子が 3 つならよい。
  assert.equal(stretchedRow(row(20, 350, [button("一", 20, 110), button("二", 140, 110), button("三", 260, 110)]), hug(), area), 10);
});

test("左右に枠線のある行も、枠線の内側から端まで並べば張った行", () => {
  const framed = row(20, 350, [button("左", 22, 168), button("右", 200, 168)]);
  framed.style = { ...framed.style, "border-left-width": "2px", "border-left-style": "solid", "border-right-width": "2px", "border-right-style": "solid" };
  assert.equal(stretchedRow(framed, hug(), area), 10);
});

test("張った行の境目：幅がちょうど枠の半分はよい、枠からはみ出す行・大きさ 0 の子は数えない", () => {
  // 枠 370 の半分 185：左右の空き 92.5 の行。
  assert.equal(stretchedRow(row(102.5, 185, [button("左", 102.5, 87.5), button("右", 200, 87.5)]), hug(), area), 93);
  assert.equal(stretchedRow(row(103, 184, [button("左", 103, 87), button("右", 200, 87)]), hug(), area), null);
  // 枠の左右からはみ出す行（空きが負）。
  assert.equal(stretchedRow(row(0, 390, [button("左", 0, 190), button("右", 200, 190)]), hug(), area), null);
  // 大きさ 0 の子（隠れた札）は子の数に入れない。
  const hiddenKid = { ...button("隠れた札", 20, 0), width: 0 };
  assert.equal(stretchedRow(row(20, 350, [button("左", 20, 170), button("右", 200, 170), hiddenKid]), hug(), area), 10);
  const flat = { ...button("高さ 0", 20, 170), height: 0 };
  assert.equal(stretchedRow(row(20, 350, [button("左", 20, 170), button("右", 200, 170), flat, flat]), hug(), area), 10);
});
