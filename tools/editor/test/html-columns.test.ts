// 画面の幅で列の数が変わるカードの並びを、同じ幅の列に並べる折り返す row（minColumnWidth）に書き直す規則（html-columns.ts）。
import assert from "node:assert/strict";
import { test } from "node:test";
import { fittingColumns, minimumFor } from "../src/html-columns.ts";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";
import type { JsonObject } from "../src/json.ts";

const box = (p: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 390, height: 100, style: { display: "block" }, children: [], ...p });
const props = (node: JsonObject): JsonObject => (node.props ?? {}) as JsonObject;

interface Grid {
  count: number;
  columns: number;
  written?: SnapshotBox["written"];
  item?: (i: number) => Partial<SnapshotBox>;
  style?: Record<string, string>;
  /** 並びの高さと、中身を下げる量（最小の高さの中で真ん中に置いたとき）。 */
  height?: number;
  offset?: number;
}
/** 左右 20 の余白の中（幅 350）に、間 10 の `columns` 列でカードを `count` 枚並べたページの、折り返す row と、`minColumnWidth` の値。 */
function columnsOf({ count, columns, written, item = () => ({}), style = {}, height, offset = 0 }: Grid): { row: JsonObject | undefined; body: JsonObject } {
  const width = (350 - 10 * (columns - 1)) / columns;
  const cards = Array.from({ length: count }, (_, i) => {
    const x = 20 + (i % columns) * (width + 10);
    const y = offset + Math.floor(i / columns) * 60;
    return box({ name: `card${i}`, x, y, width, height: 50, style: { display: "block", "background-color": "rgb(238, 238, 238)" }, children: [box({ kind: "text", tag: "p", name: "p", text: `カード${i}`, x, y, width, height: 20, style: { display: "block", "font-size": "14px", "line-height": "20px" } })], ...item(i) });
  });
  const lines = Math.ceil(count / columns);
  const grid = box({ name: "grid", x: 20, width: 350, height: height ?? lines * 60 - 10, style: { display: "grid", "grid-template-columns": Array.from({ length: columns }, () => `${width}px`).join(" "), "column-gap": "10px", "row-gap": "10px", ...style }, children: cards, ...(written === undefined ? {} : { written }) });
  const outer = box({ height: grid.height, style: { display: "block", "padding-left": "20px", "padding-right": "20px" }, children: [grid] });
  const body = htmlToDocument(box({ tag: "body", name: "body", height: 800, viewportWidth: 390, viewportHeight: 800, children: [outer] })).document.body as JsonObject;
  const find = (n: JsonObject): JsonObject | undefined => (props(n).minColumnWidth !== undefined ? n : ((n.children ?? []) as JsonObject[]).map(find).find((f) => f !== undefined));
  return { row: find(body), body };
}

test("列の数は、間を入れて最小の幅が入るだけ（1 列ごとに 0.25 まで許し、1 列は必ず置く。SduiFlowLayout.columns と同じ）", () => {
  assert.equal(fittingColumns(350, 10, 170), 2);
  assert.equal(fittingColumns(350, 10, 170.25), 2);
  assert.equal(fittingColumns(350, 10, 170.3), 1);
  assert.equal(fittingColumns(100, 10, 240), 1);
});

test("メディアクエリの列の数は、どの幅でも合う最小の幅があるときだけ使う", () => {
  // 1 列 → 768px から 3 列：中身の幅 728 の 3 等分。幅 430 では 1 列のまま。
  assert.equal(minimumFor(350, 16, 1, [{ width: 768, count: 3 }]), 232);
  assert.equal(minimumFor(350, 16, 2, [{ width: 768, count: 5 }]), 132);
  // 2 列 → 768px から 3 列：幅 320 で 2 列が入る最小の幅では、768px で 5 列になってしまう。
  assert.equal(minimumFor(350, 16, 2, [{ width: 768, count: 3 }]), null);
  // 広い画面で増えない・タブレットより広い画面だけで増えるものは変えない。
  assert.equal(minimumFor(350, 16, 1, []), null);
  assert.equal(minimumFor(350, 16, 2, [{ width: 768, count: 2 }]), null);
  assert.equal(minimumFor(350, 16, 1, [{ width: 1024, count: 3 }]) !== null, true);
  assert.equal(minimumFor(350, 16, 1, [{ width: 1025, count: 3 }]), null);
});

test("auto-fit・auto-fill の grid は、書いた最小の幅の折り返す row にし、カードは列の幅いっぱいにする", () => {
  const { row } = columnsOf({ count: 5, columns: 2, written: { minColumn: 160 } });
  assert.ok(row !== undefined);
  assert.deepEqual([row.type, props(row).wrap, props(row).minColumnWidth, props(row).spacing, props(row).lineSpacing, props(row).width], ["row", true, 160, 10, 10, "fill"]);
  const cards = row.children as JsonObject[];
  assert.equal(cards.length, 5, "行ごとの枠は開く");
  assert.ok(cards.every((c) => props(c).width === "fill"), JSON.stringify(cards));
});

test("カードに付けた動き（リンク）は、列に並べ直しても残る", () => {
  const { row } = columnsOf({ count: 4, columns: 2, written: { minColumn: 160 }, item: () => ({ tag: "a", href: "https://example.com/item" }) });
  assert.ok(row !== undefined);
  assert.ok((row.children as JsonObject[]).every((c) => (c.onTap as JsonObject | undefined)?.type === "openURL"), JSON.stringify(row));
});

test("描いた幅で 1 列に積んだ grid も、広い画面の列の数から最小の幅を決める", () => {
  const { row } = columnsOf({ count: 3, columns: 1, written: { columnsAt: [{ width: 768, count: 3 }] } });
  assert.equal(row === undefined ? undefined : props(row).minColumnWidth, 236);
});

test("折り返す flex の伸びる子は、書いた最小の幅（flex-basis。min-width が広ければそちら）を使う", () => {
  const flex = { display: "flex", "flex-wrap": "wrap", "grid-template-columns": "none" };
  const grow = (written: number, style: Record<string, string> = {}) => (): Partial<SnapshotBox> => ({ written: { minColumn: written }, style: { display: "block", "flex-grow": "1", "background-color": "rgb(238, 238, 238)", ...style } });
  const least = (item: Grid["item"], count = 4) => {
    const { row } = columnsOf({ count, columns: 2, style: flex, item: item! });
    return row === undefined ? undefined : props(row).minColumnWidth;
  };
  assert.equal(least(grow(150)), 150);
  assert.equal(least(grow(120, { "min-width": "160px" })), 160);
  assert.equal(least((i) => grow(i === 0 ? 150 : 140)()), undefined, "最小の幅が子ごとに違う並びは変えない");
});

test("描いた幅の見た目が変わる並び・読めない最小の幅は、今までどおり", () => {
  const none = (grid: Grid, why: string) => assert.equal(columnsOf(grid).row, undefined, why);
  none({ count: 4, columns: 2 }, "CSS に書いた値を読んでいない");
  none({ count: 4, columns: 2, written: { minColumn: 100 } }, "3 列入る最小の幅なのに 2 列に描かれている");
  none({ count: 3, columns: 2, written: { minColumn: 160 }, item: (i) => (i === 2 ? { width: 350 } : {}) }, "2 列にまたがる子がある");
  for (const minColumn of [0, 0.5, 10001, Number.NaN]) none({ count: 4, columns: 1, written: { minColumn } }, `最小の幅 ${minColumn}`);
});

test("子の下の margin で空けた縦のすき間は、行の間にする", () => {
  const item = (): Partial<SnapshotBox> => ({ style: { display: "block", "background-color": "rgb(238, 238, 238)", "margin-bottom": "10px" } });
  for (const columns of [1, 2]) {
    const { row } = columnsOf({ count: 4, columns, written: { minColumn: columns === 1 ? 240 : 160 }, style: { "row-gap": "0px" }, item });
    assert.equal(row === undefined ? undefined : props(row).lineSpacing, 10, `${columns} 列`);
  }
});

test("最小の高さの中で上下の真ん中に置いた並びは、上に寄らないように変えない", () => {
  const { row, body } = columnsOf({ count: 2, columns: 1, written: { minColumn: 240 }, height: 300, offset: 95, style: { "min-height": "300px", "align-content": "center" } });
  assert.equal(row, undefined);
  assert.ok(JSON.stringify(body).includes('"minHeight":300'), JSON.stringify(body));
});

test("1 列に描いた並びの上下の揃えは、CSS の align-items から決める", () => {
  const { row } = columnsOf({ count: 2, columns: 1, written: { minColumn: 240 }, style: { "align-items": "end" } });
  assert.equal(row === undefined ? undefined : props(row).alignment, "end");
});
