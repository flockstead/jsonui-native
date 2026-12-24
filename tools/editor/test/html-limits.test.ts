// 描いた幅だけで決めた大きさを、大きさの上下限・折り返す row・入るほうを選ぶ並び（firstFit）に書き直す規則（html-limits.ts）。
// 幅 390 で読んだページを、狭い・広い端末でもブラウザと同じ形にするためのもの。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";
import { centeredLimit } from "../src/html-limits.ts";
import { heldByMax } from "../src/html-min-size.ts";
import type { JsonObject } from "../src/json.ts";
import { createValidator } from "../src/validate.ts";

const validate = createValidator(JSON.parse(readFileSync(new URL("../../../schema/sdui.schema.json", import.meta.url), "utf8")));

const box = (p: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 390, height: 100, style: { display: "block" }, children: [], ...p });
const words = (text: string, x: number, y: number, width: number, height: number, style: Record<string, string> = {}, more: Partial<SnapshotBox> = {}): SnapshotBox =>
  box({ tag: "p", name: "p", kind: "text", text, x, y, width, height, style: { display: "block", "font-size": "14px", "line-height": "20px", color: "rgb(0, 0, 0)", ...style }, ...more });

/** 節 1 つのページを取り込み、節の中身（body の列）を返す。書き出したものはスキーマに通ることも見る。 */
function section(child: SnapshotBox): JsonObject {
  const document = htmlToDocument(box({ tag: "body", name: "body", height: 800, viewportWidth: 390, viewportHeight: 800, children: [child] })).document;
  assert.deepEqual(validate(document as unknown as JsonObject), []);
  return document.body as JsonObject;
}
function all(node: JsonObject, pick: (n: JsonObject) => boolean, out: JsonObject[] = []): JsonObject[] {
  if (pick(node)) out.push(node);
  for (const child of (node.children ?? []) as JsonObject[]) all(child, pick, out);
  return out;
}
const props = (node: JsonObject | undefined): JsonObject => (node?.props ?? {}) as JsonObject;
const kids = (node: JsonObject | undefined): JsonObject[] => (node?.children ?? []) as JsonObject[];
/** 文字 `text` を持つノードまでの道（外側から）。 */
function trail(node: JsonObject, text: string): JsonObject[] {
  if (String(props(node).text ?? "").startsWith(text)) return [node];
  for (const child of kids(node)) {
    const found = trail(child, text);
    if (found.length > 0) return [node, ...found];
  }
  return [];
}

test("幅の上限で止まった箱は、残りを取る幅と上限にする（狭い端末ではみ出さない）", () => {
  const held = (margin: string) =>
    section(box({ height: 60, children: [words("本文をここに書きます。長い文章が折り返します。", margin === "0px" ? 0 : 45, 0, 300, 40, { "max-width": "300px", "margin-left": margin, "margin-right": margin })] }));
  const left = trail(held("0px"), "本文").at(-1);
  assert.equal(props(left).width, "fill");
  assert.equal(props(left).maxWidth, 300);
  const middle = trail(held("45px"), "本文");
  assert.equal(props(middle.at(-1)).maxWidth, 300);
  assert.ok(middle.slice(0, -1).some((n) => props(n).alignment === "center"), "左右の同じ空きは真ん中に置く");
});

test("上限で止まったかは、描いた幅が上限ちょうど（差 0.5px まで。content-box は余白を除いて比べる）", () => {
  const at = (width: number, style: Record<string, string>) => heldByMax({ width, style });
  assert.equal(at(300, { "max-width": "300px" }), true);
  assert.equal(at(299.5, { "max-width": "300px" }), true);
  assert.equal(at(299.4, { "max-width": "300px" }), false);
  assert.equal(at(340, { "max-width": "300px", "padding-left": "20px", "padding-right": "20px" }), true);
  assert.equal(at(300, { "max-width": "none" }), false);
  assert.equal(at(300, { "max-width": "80%" }), false, "割合の上限は数えない");
  assert.equal(at(0, { "max-width": "0px" }), false);
});

test("描いた幅では親いっぱいの、真ん中に置く入れ物（max-width: 600px; margin: 0 auto）は、上限を書いて真ん中に置く", () => {
  const inner = (limit?: number) => box({ name: "div.inner", x: 16, y: 0, width: 358, height: 40, ...(limit === undefined ? {} : { written: { centerLimit: limit } }), children: [words("本文をここに書きます。長い文章が折り返します。", 16, 0, 358, 40)] });
  const page = (limit?: number) => section(box({ height: 40, style: { display: "block", "padding-left": "16px", "padding-right": "16px" }, children: [inner(limit)] }));
  const capped = all(page(600), (n) => props(n).maxWidth === 600);
  assert.equal(capped.length, 1);
  assert.equal(props(capped[0]).width, "fill");
  assert.ok(trail(page(600), "本文").some((n) => props(n).alignment === "center"));
  assert.equal(all(page(), (n) => props(n).maxWidth !== undefined).length, 0, "CSS に書いた値を読んでいなければ、今までどおり広がる");
  assert.equal(centeredLimit(inner(359)), undefined, "描いた幅ちょうど（差 1.5px まで）は、上限で止まった箱");
  assert.equal(centeredLimit(inner(360)), 360);
  assert.equal(centeredLimit(inner(10000)), 10000);
  assert.equal(centeredLimit(inner(10001)), undefined, "スキーマの上限を超える長さは書かない");
});

test("最小の高さの節は、下限と中での揃えにする（真ん中・下・上）", () => {
  const hero = (align: string, y: number) =>
    section(box({ height: 300, style: { display: "flex", "flex-direction": "column", "justify-content": align, "min-height": "300px", "background-color": "rgb(238, 238, 238)" }, children: [words("見出し", 0, y, 390, 20), words("本文をここに書きます。", 0, y + 20, 390, 20)] }));
  for (const [align, y, want] of [["center", 130, "start"], ["flex-end", 260, "bottomStart"]] as const) {
    const [frame, ...rest] = all(hero(align, y), (n) => props(n).minHeight !== undefined);
    assert.equal(rest.length, 0);
    assert.equal(frame?.type, "stack", align);
    assert.equal(props(frame).minHeight, 300);
    assert.equal(props(frame).alignment, want);
    assert.equal(props(frame).padding, undefined, "描いた空きを余白に焼き付けない");
    assert.equal(props(kids(frame)[0]).width, "fill");
  }
  const [top] = all(hero("flex-start", 0), (n) => props(n).minHeight !== undefined);
  assert.equal(top?.type, "column");
  assert.equal(props(top).padding, undefined);
});

test("同じ幅に伸びた子（flex-grow）の横並びは等分に、幅が違えば今までどおり", () => {
  const item = (text: string, x: number, width: number, grow = "1") => box({ name: "div.item", x, width, height: 40, style: { display: "block", "flex-grow": grow, "background-color": "rgb(238, 238, 238)" }, children: [words(text, x, 0, width, 20)] });
  const row = (items: SnapshotBox[]) => all(section(box({ height: 40, style: { display: "flex" }, children: items })), (n) => props(n).background === "#EEEEEE").map((n) => props(n).width);
  assert.deepEqual(row([item("あ", 0, 130), item("い", 130, 130), item("う", 260, 130)]), ["fill", "fill", "fill"]);
  assert.notDeepEqual(row([item("あ", 0, 100), item("い", 100, 130), item("う", 230, 160)]), ["fill", "fill", "fill"]);
});

test("割合の幅（calc(50% - 4px)）で行をちょうど埋める子は等分に。余りがあれば・px の幅なら今までどおり", () => {
  const item = (text: string, x: number, width: number, how: "ratio" | "fixed") => box({ name: "div.item", x, width, height: 40, written: { width: how }, style: { display: "block", "background-color": "rgb(238, 238, 238)" }, children: [words(text, x, 0, width, 20)] });
  const widths = (width: number, how: "ratio" | "fixed") =>
    all(section(box({ height: 40, style: { display: "flex", "column-gap": "10px" }, children: [item("あ", 0, width, how), item("い", width + 10, width, how)] })), (n) => props(n).background === "#EEEEEE").map((n) => props(n).width);
  assert.deepEqual(widths(190, "ratio"), ["fill", "fill"]);
  assert.deepEqual(widths(188.5, "ratio"), ["fill", "fill"], "余り 3px までは丸め");
  assert.notDeepEqual(widths(188, "ratio"), ["fill", "fill"]);
  assert.notDeepEqual(widths(190, "fixed"), ["fill", "fill"]);
});

const label = (text: string, x: number, y: number, width: number): SnapshotBox =>
  words(text, x, y, width, 28, { "padding-left": "10px", "padding-right": "10px", "padding-top": "4px", "padding-bottom": "4px", "background-color": "rgb(238, 238, 238)", "white-space": "nowrap" }, { tag: "span", name: "span.tag" });
const wrapping = (justify: string, items: SnapshotBox[], height = 28, more: Record<string, string> = {}): JsonObject =>
  section(box({ name: "div.tags", height, style: { display: "flex", "flex-wrap": "wrap", "justify-content": justify, "column-gap": "8px", "row-gap": "12px", "align-items": "center", ...more }, children: items }));

test("描いた幅で 1 行に収まった、書き始めに寄せる折り返す並びは、折り返す row にする", () => {
  const [row, ...rest] = all(wrapping("normal", [label("春の新作", 0, 0, 90), label("送料無料", 98, 0, 120)]), (n) => props(n).wrap === true);
  assert.equal(rest.length, 0);
  assert.equal(props(row).spacing, 8);
  assert.equal(props(row).lineSpacing, 12);
  assert.equal(kids(row).length, 2);
});

test("空きがほとんど無い（中身の幅の 5% 未満）並びは折り返さない（字が少し広いだけで行が増える）", () => {
  // 幅 390 の 5% は 19.5。間の 8 を足して 370 までは折り返す並び。
  const wraps = (second: number) => all(wrapping("normal", [label("春の新作", 0, 0, 100), label("送料無料", 108, 0, second)]), (n) => props(n).wrap === true).length;
  assert.equal(wraps(262), 1);
  assert.equal(wraps(263), 0);
});

test("両端に配る折り返す並びは、入ればその並び・入らなければ折り返す row（firstFit）。真ん中に寄せる並びは行を寄せる折り返す row", () => {
  const apart = all(wrapping("space-between", [label("春の新作", 0, 0, 90), label("すべて見る", 290, 0, 100)]), (n) => n.type === "firstFit");
  assert.equal(apart.length, 1);
  const [line, wrapped] = kids(apart[0]);
  assert.deepEqual(kids(line).map((k) => k.type === "spacer"), [false, true, false]);
  assert.deepEqual(props(kids(line)[1]), { minLength: 8 }, "列の間（column-gap）より詰めない");
  assert.equal(props(wrapped).wrap, true);
  assert.equal(kids(wrapped).length, 2);
  // 1 行に収まっていたものも、1 つずつ縦に積まれたものも同じ形。
  for (const [items, height] of [[[label("春の新作", 86, 0, 90), label("送料無料", 184, 0, 120)], 28], [[label("春の新作をぜんぶ見る", 95, 0, 200), label("近くのお店をさがす", 95, 40, 200)], 68]] as const) {
    const page = wrapping("center", [...items], height);
    const [row, ...rest] = all(page, (n) => props(n).lineAlignment === "center");
    assert.ok(row !== undefined && rest.length === 0, JSON.stringify(page));
    assert.equal(props(row).wrap, true);
    assert.equal(props(row).spacing, 8);
    assert.equal(kids(row).length, 2);
    assert.equal(all(page, (n) => n.type === "firstFit").length, 0);
  }
});

test("描いた幅で縦に積まれた、両端に配る折り返す並びは、入れば横並び・入らなければ縦積み（firstFit）", () => {
  const items = [label("とても長い見出しをここに書きます", 0, 0, 320), label("すべて見る", 0, 40, 100)];
  const [fit, ...rest] = all(wrapping("space-between", items, 68), (n) => n.type === "firstFit");
  assert.equal(rest.length, 0);
  const [line, stacked] = kids(fit);
  assert.equal(line?.type, "row");
  assert.deepEqual(kids(line).map((k) => k.type === "spacer"), [false, true, false]);
  assert.equal(stacked?.type, "column");
  assert.equal(props(stacked).spacing, 12);
  assert.equal(kids(stacked).length, 2);
  assert.equal(all(wrapping("normal", items, 68), (n) => n.type === "firstFit").length, 0, "書き始めに寄せる並びは今までどおり");
});

test("2 度書くと困る中身（入力欄・長い中身）は、firstFit にしない", () => {
  const field = box({ tag: "input", name: "input", field: { type: "text" }, x: 290, y: 0, width: 100, height: 28, style: { display: "block", "font-size": "14px" } });
  assert.equal(all(wrapping("space-between", [label("名前", 0, 0, 90), field]), (n) => n.type === "firstFit").length, 0);
  const many = Array.from({ length: 16 }, (_, i) => label("あ", i * 22, 0, 14));
  assert.equal(all(wrapping("space-between", many), (n) => n.type === "firstFit").length, 0);
});

// ---- 規則どうしのかみ合わせ（前は守れていた形を崩さない）----

const gray = { "background-color": "rgb(238, 238, 238)" };
const grays = (node: JsonObject): JsonObject[] => all(node, (n) => props(n).background === "#EEEEEE");
const sides = (left: number, right: number, bottom = 0): Record<string, string> => ({ "margin-top": "0px", "margin-bottom": `${bottom}px`, "margin-left": `${left}px`, "margin-right": `${right}px` });

test("上限で止まった箱の、真ん中寄せでない左右の margin は残す（兄弟の分も）", () => {
  const long = "本文をここに書きます。長い文章が折り返します。";
  const pair = section(box({ height: 60, children: [words("見出し", 16, 0, 358, 20, sides(16, 16)), words(long, 16, 20, 300, 40, { ...sides(16, 16), "max-width": "300px" })] }));
  assert.ok(all(pair, (n) => JSON.stringify(props(n).padding) === '{"horizontal":16}').length === 1, JSON.stringify(pair));
  assert.equal(props(trail(pair, "本文").at(-1)).maxWidth, 300);
  const alone = section(box({ height: 40, children: [words(long, 40, 0, 300, 40, { ...sides(40, 0), "max-width": "300px" })] }));
  assert.ok(all(alone, (n) => JSON.stringify(props(n).padding) === '{"start":40}').length === 1, JSON.stringify(alone));
});

test("両端に配った割合の幅の 2 列（gap なし）は、等分にしても描いた間を残す", () => {
  const card = (text: string, x: number) => box({ x, width: 191, height: 40, written: { width: "ratio" }, style: { display: "block", ...gray }, children: [words(text, x, 0, 191, 20)] });
  const page = section(box({ height: 40, style: { display: "flex", "justify-content": "space-between" }, children: [card("左", 0), card("右", 199)] }));
  const [row] = all(page, (n) => n.type === "row");
  assert.deepEqual(kids(row).map((k) => props(k).width), ["fill", "fill"]);
  assert.equal(props(row).spacing, 8);
});

test("上限で止まった・伸び切らない flex-grow の子は、等分に広げない", () => {
  const item = (x: number) => box({ x, width: 100, height: 40, style: { display: "block", "flex-grow": "1", "max-width": "100px", ...gray }, children: [words("あ", x, 0, 100, 20)] });
  const page = section(box({ height: 40, style: { display: "flex", "justify-content": "center", "column-gap": "10px" }, children: [item(35), item(145), item(255)] }));
  assert.ok(grays(page).every((n) => props(n).width !== "fill"));
});

test("親いっぱいに縮んだ px の幅の子は、折り返す row にせず幅いっぱいのまま", () => {
  const item = (y: number, width: number) => box({ y, width, height: 40, written: { width: "fixed" }, style: { display: "block", ...gray }, children: [words("い", 0, y, width, 20)] });
  const page = (width: number) => section(box({ height: 80, style: { display: "flex", "flex-wrap": "wrap" }, children: [item(0, width), item(40, width)] }));
  assert.deepEqual(grays(page(390)).map((n) => props(n).width), ["fill", "fill"]);
  assert.equal(all(page(390), (n) => props(n).wrap === true).length, 0);
  assert.deepEqual(grays(page(300)).map((n) => props(n).width), [300, 300]);
  assert.equal(all(page(300), (n) => props(n).wrap === true).length, 1);
});

test("横並びの直接の子は firstFit にしない（残りを分け合わず、1 つ目が幅を全部取る）", () => {
  const half = (x: number) =>
    box({ x, width: 195, height: 20, style: { display: "flex", "flex-wrap": "wrap", "justify-content": "space-between", "flex-grow": "1" }, children: [words("左", x, 0, 60, 20), words("右", x + 135, 0, 60, 20)] });
  const page = section(box({ height: 20, style: { display: "flex" }, children: [half(0), half(195)] }));
  assert.equal(all(page, (n) => n.type === "firstFit").length, 0);
  assert.equal(all(page, (n) => n.type === "row" && props(n).width === "fill" && kids(n).some((k) => k.type === "spacer")).length, 2);
});

test("最小の高さの横並びで、真ん中からずれた子は描いた位置のまま。折り返す並びも描いた余白のまま", () => {
  const row = (style: Record<string, string>, y: number, tall = 20, below: Record<string, string> = {}) =>
    section(box({ height: 100, style: { display: "flex", "align-items": "center", "min-height": "100px", ...style }, children: [box({ y, width: 60, height: tall, style: { display: "block", ...gray, ...below }, children: [words("あ", 0, y, 60, 20)] }), words("い", 60, y + tall / 2 - 10, 60, 20, below)] }));
  // 高さ 60 と 20 の子が、下の margin 40 の分だけ上で、たがいに真ん中にそろう。下限にすると真ん中（y = 20）へ動く。
  assert.equal(all(row({}, 0, 60, sides(0, 0, 40)), (n) => props(n).minHeight !== undefined).length, 0);
  assert.ok(all(row({}, 0, 60, sides(0, 0, 40)), (n) => n.type === "row" && JSON.stringify(props(n).padding) === '{"bottom":40}').length === 1);
  assert.equal(all(row({}, 40), (n) => props(n).minHeight === 100).length, 1);
  assert.equal(all(row({ "flex-wrap": "wrap" }, 40), (n) => props(n).minHeight !== undefined).length, 0);
  assert.equal(all(row({ "flex-wrap": "wrap" }, 40), (n) => JSON.stringify(props(n).padding) === '{"vertical":40}').length, 1);
});

test("下の辺だけの線のある箱は、線の分を引いた高さを下限にする（線は枠の外の divider）", () => {
  const line = { "border-bottom-width": "4px", "border-bottom-style": "solid", "border-bottom-color": "rgb(0, 0, 0)" };
  const page = section(box({ height: 64, style: { display: "flex", "align-items": "center", "min-height": "64px", ...line }, children: [words("あ", 0, 20, 60, 20), words("い", 60, 20, 60, 20)] }));
  const [frame] = all(page, (n) => props(n).minHeight !== undefined);
  assert.equal(props(frame).minHeight, 60);
  assert.equal(props(frame).padding, undefined);
});

test("firstFit の候補は、どちらも幅いっぱい（地の色が中身の幅まで縮まない）", () => {
  const strip = box({ height: 68, style: { display: "flex", "flex-wrap": "wrap", "justify-content": "space-between", position: "absolute", ...gray }, children: [words("とても長い見出しをここに書きます", 0, 0, 320, 28, { "white-space": "nowrap" }), words("すべて", 0, 40, 100, 28, { "white-space": "nowrap" })] });
  const page = section(box({ height: 200, style: { display: "block", position: "relative" }, children: [words("地の文", 0, 180, 390, 20), strip] }));
  const [fit] = all(page, (n) => n.type === "firstFit");
  assert.ok(fit !== undefined);
  assert.deepEqual(kids(fit).map((k) => props(k).width), ["fill", "fill"]);
});

test("縮小した枠（transform: scale）の中の上限も、同じ割合で縮める", () => {
  const page = section(box({ height: 60, children: [box({ height: 60, written: { centerLimit: 800 }, style: { display: "block", transform: "matrix(0.5, 0, 0, 0.5, 0, 0)", ...gray }, children: [words("本文", 0, 0, 390, 20)] })] }));
  assert.deepEqual(grays(page).map((n) => props(n).maxWidth), [400]);
});

test("margin-left: auto で端へ寄せた 2 つ目の子（折り返す並び）は、両端に配る並びとして読む", () => {
  const page = (x: number) => wrapping("normal", [label("春の新作", 0, 0, 90), label("すべて見る", x, 0, 100)]);
  const [fit] = all(page(290), (n) => n.type === "firstFit");
  assert.deepEqual(kids(kids(fit)[0]).map((k) => k.type === "spacer"), [false, true, false]);
  assert.equal(all(page(280), (n) => n.type === "firstFit").length, 0, "端に付かない間は、ただの margin");
});
