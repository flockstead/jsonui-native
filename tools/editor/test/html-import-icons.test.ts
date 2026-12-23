// アイコンフォント（Material Icons・Material Symbols の合字）で描いた字の写し方。実在のページを一括で取り込んで、
// 「arrow_forward」「more_horiz」の文字が端末・プレビューにそのまま出て、並びを押し広げていたもの。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";
import { iconGlyph, MATERIAL_ICONS } from "../src/html-icons.ts";
import type { JsonObject } from "../src/json.ts";

const box = (partial: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 390, height: 100, style: {}, children: [], ...partial });
const glyph = (t: string, width = 16, extra: Partial<SnapshotBox> = {}): SnapshotBox =>
  box({ kind: "text", tag: "span", name: "span", text: t, x: 20, width, height: 16, style: { "font-size": "16px", color: "rgb(255, 0, 0)" }, ...extra });
const body = (children: SnapshotBox[]): SnapshotBox => box({ tag: "body", name: "body", height: 800, viewportWidth: 390, viewportHeight: 800, children });

function nodes(root: SnapshotBox): JsonObject[] {
  const { document } = htmlToDocument(body([root]));
  const found: JsonObject[] = [];
  const walk = (v: unknown): void => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v !== null && typeof v === "object") {
      const o = v as JsonObject;
      if (typeof o.type === "string" && o.props !== undefined) found.push(o);
      Object.values(o).forEach(walk);
    }
  };
  walk((document as JsonObject).screens ?? document);
  return found;
}

test("字 1 つ分の幅に描いた合字の名前は、組み込みの icon にして大きさと色を引き継ぐ", () => {
  const icon = nodes(glyph("more_horiz")).find((n) => n.type === "icon");
  assert.deepEqual(icon?.props, { name: "moreHorizontal", size: 16, color: "#FF0000" });
  // 別名（同じ意味の絵）も組み込みに寄せる。
  assert.equal((nodes(glyph("arrow_forward")).find((n) => n.type === "icon")?.props as JsonObject).name, "chevronForward");
  assert.equal(nodes(glyph("arrow_forward")).some((n) => n.type === "text"), false);
});

test("組み込みに無い合字の名前は、文字を出さずに同じ大きさの空きにして知らせる", () => {
  const { document, warnings } = htmlToDocument(body([glyph("rss_feed")]));
  const json = JSON.stringify(document);
  assert.equal(json.includes("rss_feed"), false, json);
  assert.match(json, /"width":16,"height":16/);
  assert.equal(warnings.some((w) => w.message.includes("rss_feed")), true);
});

test("ふつうの文字・広く描いた名前・日本語・絵文字は icon にしない（境目は大きさの 1.3 倍）", () => {
  assert.equal(iconGlyph(glyph("close", 20.8))?.name, "close");
  assert.equal(iconGlyph(glyph("close", 20.9)), undefined);
  assert.equal(iconGlyph(glyph("close", 40)), undefined);
  // 3 字以下で _ の無い名前は、ふつうの短い語（oil・faq）と見分けられないので外す。
  assert.equal(iconGlyph(glyph("faq")), undefined);
  assert.equal(iconGlyph(glyph("tv_off"))?.name, null);
  for (const t of ["Close", "閉じる", "❤️", "が", "arrow forward", "", "123abc"]) assert.equal(iconGlyph(glyph(t)), undefined, t);
  // 部分（spans）のある文字・大きさ 0・高さが 2 行分を超えるものも外す。
  assert.equal(iconGlyph(glyph("close", 16, { runs: [] })), undefined);
  assert.equal(iconGlyph(glyph("close", 16, { style: { "font-size": "0px" } })), undefined);
  assert.equal(iconGlyph(glyph("close", 16, { height: 33 })), undefined);
});

test("地の色のある丸いボタンの字は、余白と枠線を除いた中身で見分け、枠を残して中だけ icon にする", () => {
  // 箱の大きさは余白込み（getBoundingClientRect）。16px のアイコンに余白 8 で 32 × 32。
  const button = glyph("close", 32, { height: 32, style: { "font-size": "16px", "background-color": "rgb(0, 0, 0)", "padding-top": "8px", "padding-bottom": "8px", "padding-left": "8px", "padding-right": "8px", "border-top-left-radius": "50%" } });
  const all = nodes(button);
  assert.equal(all.some((n) => n.type === "icon"), true, JSON.stringify(all));
  assert.equal(all.some((n) => n.type === "text"), false);
  assert.equal(all.some((n) => (n.props as JsonObject).background !== undefined), true);
});

test("「…」で切ったふつうの語は、字 1 つ分の幅でも icon にしない", () => {
  const cut = glyph("download", 16, { style: { "font-size": "16px", "white-space": "nowrap", "overflow-x": "hidden", "text-overflow": "ellipsis" } });
  assert.equal(iconGlyph(cut), undefined);
  assert.equal(nodes(cut).some((n) => n.type === "icon"), false);
});

test("文字の指定だけを捨て、opacity・タップしたときの動きは引き継ぐ。表にある名前は知らせない", () => {
  const link = glyph("arrow_back", 16, { href: "https://example.com/", style: { "font-size": "16px", opacity: "0.5" } });
  const { document, warnings } = htmlToDocument(body([link]));
  const json = JSON.stringify(document);
  assert.match(json, /"type":"icon","props":\{[^}]*"opacity":0\.5/);
  assert.match(json, /"onTap":\{"type":"openURL","url":"https:\/\/example\.com\/"\}/);
  assert.equal(json.includes("fontSize"), false, json);
  assert.equal(warnings.some((w) => w.message.includes("アイコンフォント")), false);
  // 文字だけの箱（#text）も同じ。
  assert.equal(nodes(glyph("more_horiz", 16, { kind: "#text" })).some((n) => n.type === "icon"), true);
});

test("名前の分からない合字の空きは、描いた中身の大きさにする", () => {
  const json = JSON.stringify(htmlToDocument(body([glyph("rss_feed", 24, { height: 24, style: { "font-size": "20px" } })])).document);
  assert.match(json, /"type":"column","props":\{"width":24,"height":24\}/, json);
});

test("合字の表の行き先はどれも組み込みのアイコン（schema/icons.json）で、icons.json の Android の名前はみな表にある", () => {
  const icons = JSON.parse(readFileSync(new URL("../../../schema/icons.json", import.meta.url), "utf8")).icons as Record<string, { android: string }>;
  for (const [ligature, name] of Object.entries(MATERIAL_ICONS)) assert.ok(name in icons, `${ligature} → ${name}`);
  for (const [name, entry] of Object.entries(icons)) assert.equal(MATERIAL_ICONS[entry.android], name, entry.android);
});
