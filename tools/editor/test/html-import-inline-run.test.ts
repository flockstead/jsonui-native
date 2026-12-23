// flex の中でくっついて 1 行に並ぶ文字だけの子を、部分（spans）を持つ 1 つの文字にする（#862）。
// test/html/inline-run.html を Chromium で描いた結果（inline-run.snapshot.json）で確かめる。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";
import { inlineRun } from "../src/html-inline-run.ts";

type Node = { type: string; props?: Record<string, unknown>; children?: Node[] };
const snapshot = JSON.parse(readFileSync(join(import.meta.dirname, "html", "inline-run.snapshot.json"), "utf8")) as SnapshotBox;
const [grid, accordion, split] = (htmlToDocument(snapshot).document.body as unknown as Node).children![0]!.children!;
const texts = (node: Node): Node[] => (node.type === "text" ? [node] : (node.children ?? []).flatMap(texts));

test("太字と細字が並ぶ札は、spans を持つ 1 つの文字になり、太字の部分を残す", () => {
  const cells = texts(grid!);
  assert.equal(cells.length, 3);
  const spans = cells[1]!.props!.spans as Array<Record<string, unknown>>;
  assert.deepEqual(spans.map((s) => s.text), ["下取り", "サービス"]);
  assert.equal(spans[0]!.fontWeight, 700);
  assert.equal(spans[0]!.color, "#CC0000");
});

test("グリッドの列の幅で描いた札は、まとめた後も列の幅のまま（中身なりに縮めない）", () => {
  // 1 行のグリッドのセルは等分に伸ばす（fill）か、描いた列の幅（同じ数）になる。中身なり（幅なし）にはしない。
  const widths = grid!.children!.map((c) => c.props?.width);
  const equalNumbers = widths.every((w) => typeof w === "number" && Math.abs(w - (widths[0] as number)) < 1);
  assert.ok(equalNumbers || widths.every((w) => w === "fill"), JSON.stringify(widths));
});

test("伸びる子（flex: 1）の並び・両端揃えの並びはまとめない", () => {
  assert.deepEqual(texts(accordion!).map((t) => t.props?.text), ["ヘルプ", "+"]);
  assert.deepEqual(texts(split!).map((t) => t.props?.text), ["左の札", "右の札"]);
});

const text = (name: string, x: number, width: number, extra: Partial<SnapshotBox> = {}): SnapshotBox =>
  ({ tag: "span", name, kind: "text", x, y: 0, width, height: 14, style: { "font-size": "11px" }, text: name, children: [], ...extra }) as SnapshotBox;
const row = (kids: SnapshotBox[], style: Record<string, string> = {}): SnapshotBox =>
  ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 100, height: 14, style: { display: "flex", ...style }, children: kids }) as unknown as SnapshotBox;

const bold = { style: { "font-size": "11px", "font-weight": "700" } } as Partial<SnapshotBox>;

test("見た目がみな同じ子（値段の範囲・1 つずつ並べた星）はまとめない", () => {
  assert.notEqual(inlineRun(row([text("あ", 0, 20), text("い", 20, 20, bold)])), null);
  assert.equal(inlineRun(row([text("$89", 0, 20), text("-", 20, 6), text("$729", 26, 30)])), null);
});

test("すき間のある子・はみ出す子・隠した複製・gap・縦の並びはまとめない", () => {
  assert.equal(inlineRun(row([text("あ", 0, 20), text("い", 25, 20, bold)])), null);
  assert.equal(inlineRun(row([text("あ", 0, 60), text("い", 60, 60, bold)])), null);
  assert.equal(inlineRun(row([text("あ", 0, 1), text("あ", 1, 20, bold)])), null);
  assert.equal(inlineRun(row([text("あ", 0, 20), text("い", 20, 20, bold)], { "column-gap": "4px" })), null);
  assert.equal(inlineRun(row([text("あ", 0, 20), text("い", 20, 20, bold)], { "flex-direction": "column" })), null);
  assert.equal(inlineRun(row([text("あ", 0, 20)])), null);
});

/** 幅 390 の見出しの中の、幅 217 の inline-block の 1 行（「青色の3つの鍋が」と、枠の外へぶら下がる「、」）。 */
function hangingLine(commaOver: number, style: Record<string, string> = {}): SnapshotBox {
  const font = { "font-size": "30px", "line-height": "38.4px", "text-align": "center" };
  const words: SnapshotBox = { tag: "#text", name: "#text", kind: "#text", x: 87, y: 100, width: 207, height: 36, style: font, children: [], text: "青色の3つの鍋が" };
  const comma: SnapshotBox = { tag: "span", name: "span", kind: "text", x: 294, y: 100, width: 10 + commaOver, height: 36, style: { display: "inline", ...font }, children: [], text: "、" };
  const line: SnapshotBox = { tag: "span", name: "span.line", kind: "element", x: 87, y: 100, width: 217, height: 38, style: { display: "inline-block", ...font, ...style }, children: [words, comma] };
  const heading: SnapshotBox = { tag: "h2", name: "h2", kind: "element", x: 12, y: 100, width: 366, height: 77, style: { display: "block", ...font }, children: [line] };
  return { tag: "body", name: "body", kind: "element", x: 0, y: 0, width: 390, height: 800, style: {}, viewportWidth: 390, viewportHeight: 800, children: [heading] };
}

test("行末の句読点が字 1 つ分だけ枠の外へぶら下がる 1 行は、横の scroll にしない（端末の字が広いと行末が切れる）", () => {
  const json = (over: number, style?: Record<string, string>) => JSON.stringify(htmlToDocument(hangingLine(over, style)).document);
  assert.equal(json(13).includes('"axis":"horizontal"'), false, json(13));
  assert.equal(json(30).includes('"axis":"horizontal"'), false, "字の大きさ（30px）まではぶら下がり");
  assert.equal(json(31).includes('"axis":"horizontal"'), true, "字 1 つを超えてはみ出す横並びは今までどおり");
  assert.equal(json(13, { "overflow-x": "auto" }).includes('"axis":"horizontal"'), true, "送れる枠は今までどおり");
});
