// 真ん中に置く縦の枠の中の、真ん中揃えの 1 行の文字の写し方（html-geometry.ts の hugSingleLineTexts の centered）。実在のページを一括で
// 取り込んで、align-items: center で中身なりに縮んだ見出し・ボタンが描いた幅に決まり、Web フォントの無いプレビュー・端末の字が
// ブラウザより広いだけで 2 行に折れていた。
import assert from "node:assert/strict";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";
import type { JsonObject } from "../src/json.ts";

const box = (partial: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 390, height: 100, style: { display: "block" }, children: [], ...partial });
const body = (children: SnapshotBox[]): SnapshotBox => box({ tag: "body", name: "body", height: 800, viewportWidth: 390, viewportHeight: 800, children });
const centered = (children: SnapshotBox[], height = 200): SnapshotBox =>
  box({ name: "div.hero", x: 16, y: 0, width: 358, height, style: { display: "flex", "flex-direction": "column", "align-items": "center", "row-gap": "16px" }, children });

/** 中身なりに縮んだ枠（`align-items: center` の子）の中の、真ん中揃えの見出し。 */
function heading(t: string, x: number, y: number, width: number, align = "center"): SnapshotBox {
  const h = box({ kind: "text", tag: "h2", name: "h2", text: t, x, y, width, height: 38, style: { display: "block", "font-size": "30px", "line-height": "37.5px", "text-align": align } });
  return box({ name: "div.title", x, y, width, height: 38, style: { display: "block", "text-align": align }, children: [h] });
}

/** 地の色のあるボタン（余白 20/30）。外の枠 → ボタン → 文字。 */
function button(t: string, x: number, y: number, width: number): SnapshotBox {
  const a = box({
    kind: "text",
    tag: "a",
    name: "a.button",
    text: t,
    x,
    y,
    width,
    height: 59,
    style: { display: "flex", "justify-content": "center", "align-items": "center", "background-color": "rgb(147, 75, 50)", "padding-top": "20px", "padding-bottom": "20px", "padding-left": "30px", "padding-right": "30px", "font-size": "15px", "line-height": "18.75px", "text-align": "center" },
  });
  return box({ name: "div.actions", x, y, width, height: 59, style: { display: "flex", "flex-direction": "column", "align-items": "center" }, children: [a] });
}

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
const props = (n: JsonObject | undefined): JsonObject => (n?.props as JsonObject | undefined) ?? {};
/** `t` の文字を子孫に持つ枠（`t` だけを持つもの）の幅を、外から順に。 */
function widthsAround(document: unknown, t: string): unknown[] {
  return nodes(document)
    .filter((n) => (n.type === "column" || n.type === "stack") && JSON.stringify(n).includes(t) && nodes(n).filter((k) => k.type === "text").length === 1)
    .map((n) => props(n).width);
}
/** 描いた幅（`drawn`）に決めた枠があるか（真ん中に置く外の枠は幅 358 を持つので数えない）。 */
const fixed = (document: unknown, t: string, drawn: number): boolean => widthsAround(document, t).some((w) => typeof w === "number" && Math.abs(w - drawn) < 1);

test("真ん中に置いた見出し（中身なりに縮んだ枠に真ん中揃えの 1 行）は、描いた幅に決めず中身なりにする", () => {
  const { document } = htmlToDocument(body([centered([heading("冬のあたたかい敷物", 66, 0, 257)])]));
  assert.ok(widthsAround(document, "冬のあたたかい敷物").length > 0);
  assert.ok(!fixed(document, "冬のあたたかい敷物", 257), JSON.stringify(widthsAround(document, "冬のあたたかい敷物")));
});

test("真ん中に置いたボタンは、行の半分より広くても中身なりにする", () => {
  const { document } = htmlToDocument(body([centered([button("セールを見る", 97, 0, 196)])]));
  assert.ok(!fixed(document, "セールを見る", 196), JSON.stringify(widthsAround(document, "セールを見る")));
});

test("幅をそろえたボタンを縦に並べた組は、描いた幅のまま", () => {
  const { document } = htmlToDocument(body([centered([button("新作を見る", 97, 0, 196), button("セールを見る", 97, 75, 196)], 134)]));
  assert.ok(fixed(document, "新作を見る", 196), JSON.stringify(widthsAround(document, "新作を見る")));
  assert.ok(fixed(document, "セールを見る", 196));
});

test("左揃えの文字・2 行の見出しは、描いた幅のまま", () => {
  const left = htmlToDocument(body([centered([heading("左に寄せた見出し", 66, 0, 257, "left")])])).document;
  assert.ok(fixed(left, "左に寄せた見出し", 257), JSON.stringify(widthsAround(left, "左に寄せた見出し")));
  const tall = heading("二行に折れる長い見出しの文", 66, 0, 257);
  tall.height = 76;
  tall.children[0]!.height = 76;
  const two = htmlToDocument(body([centered([tall])])).document;
  assert.ok(fixed(two, "二行に折れる長い見出しの文", 257), JSON.stringify(widthsAround(two, "二行に折れる長い見出しの文")));
});

test("幅を決めた広いボタン（文字よりずっと広い札）は、描いた幅のまま", () => {
  const { document } = htmlToDocument(body([centered([button("購入", 55, 0, 280)])]));
  assert.ok(fixed(document, "購入", 280), JSON.stringify(widthsAround(document, "購入")));
});

test("「…」に省略する 1 行の文字は、描いた幅のまま", () => {
  const long = heading("とても長い見出しを途中で省略して見せる", 95, 0, 200);
  long.children[0]!.style = { ...long.children[0]!.style, "white-space": "nowrap", "text-overflow": "ellipsis", "overflow-x": "hidden" };
  const { document } = htmlToDocument(body([centered([long])]));
  assert.ok(fixed(document, "とても長い見出しを途中で省略して見せる", 200), JSON.stringify(widthsAround(document, "とても長い見出しを途中で省略して見せる")));
});

/** inline-block の箱の中の inline-flex のリンクに、左揃えのままの 1 行の文字（中身なりに縮んだボタン）。 */
function inlineButton(t: string, x: number, width: number, display = "inline-block"): SnapshotBox {
  const label = box({ kind: "text", tag: "a", name: "a", text: t, x, y: 0, width, height: 25, style: { display: display === "inline-block" ? "inline-flex" : "flex", "justify-content": "center", "font-size": "16px", "line-height": "16px", "padding-bottom": "7px", "text-align": "left" } });
  const holder = box({ tag: "span", name: "span.button", x, y: 0, width, height: 25, style: { display, "text-align": "left" }, children: [label] });
  return box({ name: "div.cta", x, y: 0, width, height: 25, style: { display: "block", "text-align": "left" }, children: [holder] });
}

test("真ん中に置いた inline の箱のボタンは、文字が左揃えでも中身なりにする", () => {
  const { document } = htmlToDocument(body([centered([inlineButton("新作を見る", 129, 132)], 25)]));
  assert.ok(!fixed(document, "新作を見る", 132), JSON.stringify(widthsAround(document, "新作を見る")));
  const block = htmlToDocument(body([centered([inlineButton("新作を見る", 129, 132, "block")], 25)])).document;
  assert.ok(fixed(block, "新作を見る", 132), JSON.stringify(widthsAround(block, "新作を見る")));
});

test("真ん中に置いた評価の札（星の絵の列と 1 行の件数）は、星の列があっても描いた幅に決めず中身なりにする", () => {
  const star = box({ tag: "svg", name: "svg", x: 160, y: 0, width: 71, height: 12, style: { display: "block" } });
  const stars = box({ name: "div.stars", x: 152, y: 0, width: 86, height: 19, style: { display: "block", "text-align": "center" }, children: [box({ name: "div.row", x: 160, y: 0, width: 71, height: 13, style: { display: "inline-block" }, children: [star] })] });
  const count = box({ kind: "text", name: "div.count", text: "1,234 件の口コミ", x: 152, y: 19, width: 86, height: 19, style: { display: "block", "font-size": "12px", "line-height": "19.2px", "text-align": "center" } });
  const badge = box({ tag: "a", name: "a.badge", x: 152, y: 0, width: 86, height: 38, style: { display: "inline-block", "text-align": "center" }, children: [stars, count] });
  const { document } = htmlToDocument(body([centered([badge], 38)]));
  assert.ok(widthsAround(document, "1,234 件の口コミ").length > 0, JSON.stringify(document));
  assert.ok(!fixed(document, "1,234 件の口コミ", 86), JSON.stringify(widthsAround(document, "1,234 件の口コミ")));
});
