// 折り返す横並び（flex-wrap: wrap）を、折り返す row（wrap）に写すテスト（#788）。
import assert from "node:assert/strict";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";
import type { JsonObject } from "../src/json.ts";
import { toWrapRow } from "../src/html-wrap.ts";
import type { FigmaNode } from "../../figma-plugin/src/figma-tree.ts";

const box = (partial: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 390, height: 100, style: {}, children: [], ...partial });
const body = (children: SnapshotBox[]): SnapshotBox => box({ tag: "body", name: "body", height: 800, viewportWidth: 390, viewportHeight: 800, children });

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
const propsOf = (n: JsonObject): JsonObject => (n.props ?? {}) as JsonObject;
const wrapRows = (doc: unknown): JsonObject[] => nodes(doc).filter((n) => n.type === "row" && propsOf(n).wrap === true);

/** タグの絵（色の付いた箱）。中身が無いと取り込みが落とすので、地の色を付ける。 */
const chip = (x: number, y: number, width: number, extra: Partial<SnapshotBox["style"]> = {}): SnapshotBox =>
  box({ name: "span.chip", x, y, width, height: 28, style: { "background-color": "rgb(240, 240, 240)", ...extra } });

/** 幅の決まった子を、ブラウザと同じ決まり（仕様 13 節：今の行 + 間 + 子 ≤ 行の幅 + 0.5 なら同じ行）で並べる。 */
function lines(widths: readonly number[], limit: number, gap: number): number[][] {
  const out: number[][] = [];
  let used = 0;
  for (const w of widths) {
    const last = out.at(-1);
    if (last !== undefined && used + gap + w <= limit + 0.5) {
      last.push(w);
      used += gap + w;
    } else {
      out.push([w]);
      used = w;
    }
  }
  return out;
}

// 左 16px から、幅の違うタグを 8px あけて並べ、390 - 32 = 358px で折り返した絵。
const widths = [90, 120, 70, 100, 60, 150, 80];
const rowsDrawn = lines(widths, 358, 8);
const chips: SnapshotBox[] = [];
rowsDrawn.forEach((row, r) => {
  let x = 16;
  for (const w of row) {
    chips.push(chip(x, r * 40, w));
    x += w + 8;
  }
});
const tags = (style: Partial<SnapshotBox["style"]> = {}, children = chips): SnapshotBox =>
  box({ name: "div.tags", height: rowsDrawn.length * 40 - 12, style: { display: "flex", "flex-wrap": "wrap", "column-gap": "8px", "row-gap": "12px", "padding-left": "16px", "padding-right": "16px", ...style }, children });

test("折り返す横並びは 1 つの折り返す row にし、子を描いた順・描いた幅で並べる", () => {
  const { document } = htmlToDocument(body([tags()]));
  const [row, ...rest] = wrapRows(document);
  assert.ok(row !== undefined);
  assert.equal(rest.length, 0);
  const props = propsOf(row);
  assert.equal(props.spacing, 8);
  assert.equal(props.lineSpacing, 12);
  assert.equal(props.width, "fill");
  assert.deepEqual(props.padding, { horizontal: 16 });
  const kids = (row.children ?? []) as JsonObject[];
  assert.deepEqual(kids.map((k) => propsOf(k).width), widths);
  // 端末が同じ決まりで並べ直すと、ブラウザと同じ所で折り返す（行の幅は padding を除いた 358）。
  assert.deepEqual(lines(kids.map((k) => propsOf(k).width as number), 358, props.spacing as number), rowsDrawn);
  assert.ok(rowsDrawn.length >= 2);
});

test("幅のそろった子の並び（2 列のカード）は、行ごとに等分に伸ばす今までの形のまま（狭い端末でも 2 列を保つ）", () => {
  const cells = [0, 1, 2, 3].map((i) => chip(16 + (i % 2) * 183, Math.floor(i / 2) * 40, 175));
  const { document } = htmlToDocument(body([tags({}, cells)]));
  assert.equal(wrapRows(document).length, 0);
  const rows = nodes(document).filter((n) => n.type === "row");
  assert.ok(rows.length >= 2);
  assert.ok(rows.every((r) => ((r.children ?? []) as JsonObject[]).every((k) => propsOf(k).width === "fill")));
});

test("幅いっぱい（FILL）の子は、行の幅より狭ければ描いた幅に決め、行の幅いっぱいなら fill のまま 1 行を占める", () => {
  // 行の幅は 390 - 32 = 358、境は 358 - 1.5。HUG の子はそのまま、中に FILL の孫を持つ HUG の子は描いた幅に決める。
  const parent = tags();
  const kid = (x: number, y: number, width: number, sizing: FigmaNode["layoutSizingHorizontal"], children: FigmaNode[] = []) => ({
    box: chip(x, y, width),
    node: { type: "FRAME", name: "子", width: 1, height: 28, layoutSizingHorizontal: sizing, children } as FigmaNode,
  });
  for (const [width, expected] of [[356, "FIXED"], [356.5, "FILL"], [358, "FILL"]] as const) {
    const rows = [[kid(16, 0, 90, "HUG"), kid(114, 0, 120, "HUG", [{ type: "FRAME", name: "孫", width: 1, height: 1, layoutSizingHorizontal: "FILL" }])], [kid(16, 40, width, "FILL")]];
    const frame: FigmaNode = { type: "FRAME", name: "並び", width: 390, height: 68 };
    toWrapRow(frame, parent, rows);
    const [plain, holder, last] = frame.children!;
    assert.equal(plain!.layoutSizingHorizontal, "HUG");
    assert.equal(holder!.layoutSizingHorizontal, "FIXED");
    assert.equal(holder!.width, 120);
    assert.equal(last!.layoutSizingHorizontal, expected, String(width));
    if (expected === "FIXED") assert.equal(last!.width, width);
    assert.equal(frame.layoutWrap, "WRAP");
    assert.equal(frame.counterAxisSpacing, 12);
  }
});

test("折り返す row にしない並び（揃え・伸びる子・1 行・nowrap・逆向き）は、今までどおり", () => {
  for (const style of [{ "justify-content": "center" }, { "justify-content": "space-between" }, { "flex-wrap": "wrap-reverse" }, { "flex-wrap": "nowrap" }, { "flex-direction": "column" }]) {
    assert.equal(wrapRows(htmlToDocument(body([tags(style)])).document).length, 0, JSON.stringify(style));
  }
  const grow = chips.map((c, i) => (i === 0 ? { ...c, style: { ...c.style, "flex-grow": "1" } } : c));
  assert.equal(wrapRows(htmlToDocument(body([tags({}, grow)])).document).length, 0);
  // 1 行に収まる（折り返していない）なら、ふつうの横並び。
  const one = [chip(16, 0, 90), chip(114, 0, 120)];
  assert.equal(wrapRows(htmlToDocument(body([tags({}, one)])).document).length, 0);
  // 1 つずつ縦に積んだだけ（どの行にも 1 つ）なら、縦に積む。
  const stacked = [chip(16, 0, 300), chip(16, 36, 300)];
  assert.equal(wrapRows(htmlToDocument(body([tags({}, stacked)])).document).length, 0);
});

test("行の中の上下の揃え（align-items）を row の alignment にする", () => {
  // 高さの違う子を行の真ん中に揃えた絵。
  const mixed = [chip(16, 6, 90), box({ name: "span.big", x: 114, y: 0, width: 200, height: 40, style: { "background-color": "rgb(200, 200, 200)" } }), chip(16, 54, 90)];
  const { document } = htmlToDocument(body([tags({ "align-items": "center" }, mixed)]));
  const [row] = wrapRows(document);
  assert.ok(row !== undefined);
  // row の交差軸の既定は center なので書かない。
  assert.equal(propsOf(row).alignment, undefined);
  // 上に揃えた絵は start。
  const top = [chip(16, 0, 90), mixed[1]!, chip(16, 48, 90)];
  const [topRow] = wrapRows(htmlToDocument(body([tags({}, top)])).document);
  assert.equal(topRow === undefined ? undefined : propsOf(topRow).alignment, "start");
});

/** 見出しとリンクを縦に積んだ列（幅は中のいちばん長い文字の幅）を 3 つ、折り返して並べたフッター。 */
function footer(widen = 0): SnapshotBox {
  const text = (t: string, x: number, y: number, width: number): SnapshotBox =>
    box({ kind: "text", tag: "li", name: "li", text: t, x, y, width: width + widen, height: 17, style: { display: "block", "font-size": "14px", "line-height": "17px" }, children: [box({ tag: "#text", name: "#text", text: t, x, y, width, height: 17 })] });
  const column = (x: number, y: number, items: Array<[string, number]>): SnapshotBox => {
    const width = Math.max(...items.map(([, w]) => w)) + widen;
    return box({ name: "div.col", x, y, width, height: items.length * 24, style: { display: "flex", "flex-direction": "column", "row-gap": "7px" }, children: items.map(([t, w], i) => text(t, x, y + i * 24, w)) });
  };
  const cols = [column(16, 0, [["会社案内", 56], ["店舗一覧", 66], ["採用", 28]]), column(162, 0, [["サポート", 56], ["返品と交換について", 133]]), column(16, 120, [["お知らせ", 56], ["プライバシー", 84]])];
  return body([box({ name: "div.footer", height: 200, style: { display: "flex", "flex-wrap": "wrap", "column-gap": "80px", "row-gap": "48px", "padding-left": "16px", "padding-right": "16px" }, children: cols })]);
}

test("中身なりの幅の列（幅が中のいちばん長い文字の幅）は、文字ごと中身なりにする（字が少し広いだけで長いリンクが折れない）", () => {
  const row = wrapRows(htmlToDocument(footer()).document)[0];
  assert.ok(row !== undefined);
  const columns = (row.children ?? []) as JsonObject[];
  assert.equal(columns.length, 3);
  for (const c of columns) {
    assert.equal(propsOf(c).width, undefined, JSON.stringify(propsOf(c)));
    for (const t of nodes(c.children).filter((n) => n.type === "text")) assert.notEqual(propsOf(t).width, "fill", JSON.stringify(propsOf(t)));
  }
});

test("文字より広く描いた列（幅を決めた列）は、今までどおり描いた幅", () => {
  const row = wrapRows(htmlToDocument(footer(20)).document)[0];
  assert.ok(row !== undefined);
  assert.deepEqual(((row.children ?? []) as JsonObject[]).map((c) => propsOf(c).width), [86, 153, 104]);
});
