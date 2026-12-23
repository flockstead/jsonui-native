// カルーセル（点の付いたスライド）を pager に写す（#784）。実在のページの一括変換で、transform で送る帯のスライドが全部横の scroll に
// 並び、ページ送りの点が丸の列として残っていたもの。
import assert from "node:assert/strict";
import { test } from "node:test";
import { findSlides, isDots } from "../src/html-carousel.ts";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";
import type { Json, JsonObject } from "../src/json.ts";
import { createValidator } from "../src/validate.ts";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const validate = createValidator(JSON.parse(readFileSync(join(import.meta.dirname, "..", "..", "..", "schema", "jsonui.schema.json"), "utf8")) as Json);

const box = (partial: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 390, height: 100, style: {}, children: [], ...partial });
const text = (t: string, x: number, y: number): SnapshotBox => box({ kind: "text", tag: "span", name: "span", text: t, x, y, width: 200, height: 20, style: { "font-size": "16px" } });
const body = (children: SnapshotBox[]): SnapshotBox => box({ tag: "body", name: "body", height: 800, viewportWidth: 390, viewportHeight: 800, children });

/** 幅 390 の枠に、`count` 枚のスライド（幅 `width`、隙間 `gap`）を並べた帯を `offset` だけ左へ送ったところ。 */
function carousel(options: { count?: number; width?: number; gap?: number; offset?: number; overflow?: string; titles?: string[]; dots?: boolean } = {}): SnapshotBox {
  const { count = 3, width = 390, gap = 0, offset = 390, overflow = "hidden" } = options;
  const titles = options.titles ?? Array.from({ length: count }, (_, i) => `スライド ${i + 1}`);
  const slides = titles.map((title, i) => {
    const x = -offset + i * (width + gap);
    return box({ name: `div.slide-${i}`, x, y: 100, width, height: 200, style: { "background-color": "rgb(240, 240, 240)" }, children: [text(title, x + 20, 180)] });
  });
  const track = box({ name: "div.track", x: -offset, y: 100, width: titles.length * (width + gap), height: 200, style: { display: "flex" }, children: slides });
  const list = box({ name: "div.list", y: 100, height: 200, style: overflow === "hidden" ? { "overflow-x": "hidden", "overflow-y": "hidden" } : { "overflow-x": overflow }, children: [track] });
  const dots = box({ name: "ul.dots", y: 310, height: 10, width: 390, style: { display: "flex" }, children: titles.map((_, i) => box({ tag: "li", name: "li", x: 170 + i * 16, y: 310, width: 10, height: 10, style: { "background-color": "rgb(0, 0, 0)" } })) });
  return box({ name: "div.carousel", y: 100, height: 220, children: options.dots === false ? [list] : [list, dots] });
}

function find(doc: unknown, type: string): JsonObject[] {
  const out: JsonObject[] = [];
  const walk = (v: unknown): void => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v !== null && typeof v === "object") {
      const o = v as JsonObject;
      if (o.type === type) out.push(o);
      Object.values(o).forEach(walk);
    }
  };
  walk(doc);
  return out;
}
const texts = (doc: unknown): string[] => [...JSON.stringify(doc).matchAll(/"text":"([^"]*)"/g)].map((m) => m[1]!);

test("帯で送るスライドを pager にし、ページ送りの点は取り込まない", () => {
  const { document, warnings } = htmlToDocument(body([carousel(), text("本文", 16, 400)]));
  assert.deepEqual(validate(document), []);
  const [pager] = find(document, "pager");
  assert.ok(pager !== undefined, JSON.stringify(document));
  const props = pager.props as JsonObject;
  assert.deepEqual(props.items, [0, 1, 2]);
  assert.equal(props.height, 200);
  const pages = (pager.template as JsonObject).children as JsonObject[];
  assert.deepEqual(pages.map((p) => p.visible), ["${index == 0}", "${index == 1}", "${index == 2}"]);
  assert.deepEqual(texts(document), ["スライド 1", "スライド 2", "スライド 3", "本文"]);
  assert.equal(find(document, "scroll").filter((s) => (s.props as JsonObject | undefined)?.axis === "horizontal").length, 0);
  assert.ok(warnings.some((w) => w.message.startsWith("カルーセルを 3 ページの pager にした")), JSON.stringify(warnings));
  assert.ok(warnings.some((w) => w.path.endsWith("ul.dots") && w.message === "ページ送りの点は、pager の点にした"), JSON.stringify(warnings));
  // 点の列（黒い丸）は残っていない。
  assert.ok(!JSON.stringify(document).includes('"background":"#000000"'), JSON.stringify(document));
  assert.ok(pages.every((p) => (p.props as JsonObject).width === "fill"));
});

test("無限に回すために前後に足した同じ中身のスライドは 1 枚にまとめる", () => {
  const { document } = htmlToDocument(body([carousel({ titles: ["C", "A", "B", "C", "A"], offset: 390 })]));
  const [pager] = find(document, "pager");
  assert.deepEqual((pager!.props as JsonObject).items, [0, 1, 2]);
  assert.deepEqual(texts(document), ["C", "A", "B"]);
});

test("横の scroll に並べたスライド（overflow-x: auto）も pager にする。隙間 32px までは並びとみなす", () => {
  assert.equal(find(htmlToDocument(body([carousel({ overflow: "auto", offset: 0 })])).document, "pager").length, 1);
  assert.equal(find(htmlToDocument(body([carousel({ gap: 32, width: 380, offset: 0 })])).document, "pager").length, 1);
  assert.equal(find(htmlToDocument(body([carousel({ gap: 33, width: 380, offset: 0 })])).document, "pager").length, 0);
});

test("pager にしない形：隣を見せる幅のスライド・切り取らない枠・1 枚だけ", () => {
  // 幅が枠の 9 割（351）未満のスライドは、めくる 1 ページと形が違う。
  assert.equal(find(htmlToDocument(body([carousel({ width: 350, offset: 0 })])).document, "pager").length, 0);
  assert.equal(find(htmlToDocument(body([carousel({ width: 351, offset: 0 })])).document, "pager").length, 1);
  assert.equal(find(htmlToDocument(body([carousel({ overflow: "visible", offset: 0 })])).document, "pager").length, 0);
  assert.equal(find(htmlToDocument(body([carousel({ count: 1, offset: 0 })])).document, "pager").length, 0);
});

test("findSlides・isDots の境目", () => {
  const list = carousel({ dots: false }).children[0]!;
  assert.equal(findSlides(list)?.slides.length, 3);
  // 枠の幅 + 2px を超えるスライドは外す。
  assert.equal(findSlides(carousel({ width: 393, offset: 0, dots: false }).children[0]!), null);
  assert.equal(findSlides(carousel({ width: 392, offset: 0, dots: false }).children[0]!)?.slides.length, 3);
  // 全部が枠の外なら外す。
  assert.equal(findSlides(carousel({ offset: 390 * 3, dots: false }).children[0]!), null);
  const dot = (w: number) => box({ width: w, height: 8 });
  assert.equal(isDots(box({ children: [dot(8), dot(8), dot(8)] })), true);
  assert.equal(isDots(box({ children: [dot(24), dot(24)] })), true);
  assert.equal(isDots(box({ children: [dot(25), dot(25)] })), false);
  assert.equal(isDots(box({ children: [dot(8)] })), false);
  assert.equal(isDots(box({ children: [dot(8), dot(8), text("1/3", 0, 0)] })), false);
  assert.equal(isDots(box({ children: [box({ children: [dot(8), dot(8)] })] })), true, "点を包む枠が 1 段");
});

/** 高さ 40 の帯に、行（高さ `rowHeight`）を縦に並べて `shift` 行ぶん上へ送ったところ（#785）。 */
function ticker(messages: string[], options: { rowHeight?: number; shift?: number; overflow?: string } = {}): SnapshotBox {
  const { rowHeight = 40, shift = 1, overflow = "hidden" } = options;
  const rows = messages.map((m, i) => {
    const y = 100 - shift * rowHeight + i * rowHeight;
    return box({ name: `div.row-${i}`, y, height: rowHeight, children: [text(m, 20, y + 10)] });
  });
  const track = box({ name: "div.track", y: 100 - shift * rowHeight, height: rows.length * rowHeight, children: rows });
  return box({ name: "div.ticker", y: 100, height: 40, style: { "overflow-y": overflow }, children: [track] });
}

test("1 行ずつ縦に送るお知らせの帯は、点の無い pager にする（写しはまとめる）", () => {
  const { document, warnings } = htmlToDocument(body([ticker(["送料無料", "新作入荷", "会員割引", "送料無料"])]));
  assert.deepEqual(validate(document), []);
  const [pager] = find(document, "pager");
  assert.ok(pager !== undefined, JSON.stringify(document));
  assert.deepEqual((pager.props as JsonObject).items, [0, 1, 2]);
  assert.equal((pager.props as JsonObject).showsIndicator, false);
  assert.equal((pager.props as JsonObject).height, 40);
  // 1 行ぶん上へ送ったところを描いたので、窓に見えていた「新作入荷」から始め、上の外の行は後ろへ回す。
  assert.deepEqual(texts(document), ["新作入荷", "会員割引", "送料無料"]);
  assert.ok(warnings.some((w) => w.message.startsWith("縦に送るお知らせの帯を 3 ページの pager にした")));
});

test("縦に送る帯は、窓に見えていた行から始める（送っていなければ頭から、最後の行まで送っていれば最後の行から）", () => {
  const order = (shift: number): unknown[] => texts(htmlToDocument(body([ticker(["一つ目", "二つ目", "三つ目"], { shift })])).document);
  assert.deepEqual(order(0), ["一つ目", "二つ目", "三つ目"]);
  assert.deepEqual(order(1), ["二つ目", "三つ目", "一つ目"]);
  assert.deepEqual(order(2), ["三つ目", "一つ目", "二つ目"]);
});

test("送りの途中で窓に 2 行かかる帯は、窓との重なりが大きい行から始める（同じなら上の行）", () => {
  const order = (messages: string[], shift: number): unknown[] => texts(htmlToDocument(body([ticker(messages, { shift })])).document);
  assert.deepEqual(order(["一つ目", "二つ目", "三つ目"], 0.4), ["一つ目", "二つ目", "三つ目"]);
  assert.deepEqual(order(["一つ目", "二つ目", "三つ目"], 0.5), ["一つ目", "二つ目", "三つ目"]);
  assert.deepEqual(order(["一つ目", "二つ目", "三つ目"], 0.6), ["二つ目", "三つ目", "一つ目"]);
  assert.deepEqual(order(["一つ目", "二つ目", "三つ目"], 0.9), ["二つ目", "三つ目", "一つ目"]);
  // 輪にするための写し（後ろ・前後）が見えていても、1 周は見えていた行から始まる。
  assert.deepEqual(order(["一つ目", "二つ目", "三つ目", "一つ目"], 3), ["一つ目", "二つ目", "三つ目"]);
  assert.deepEqual(order(["一つ目", "二つ目", "三つ目", "一つ目"], 2.5), ["三つ目", "一つ目", "二つ目"]);
  assert.deepEqual(order(["三つ目", "一つ目", "二つ目", "三つ目", "一つ目"], 1), ["一つ目", "二つ目", "三つ目"]);
});

test("縦に送る帯とみなさない形：行の高さが帯と 2px を超えて違う・送れる枠（scroll）", () => {
  assert.equal(find(htmlToDocument(body([ticker(["a", "b", "c"], { rowHeight: 42 })])).document, "pager").length, 1);
  assert.equal(find(htmlToDocument(body([ticker(["a", "b", "c"], { rowHeight: 43 })])).document, "pager").length, 0);
  assert.equal(find(htmlToDocument(body([ticker(["a", "b", "c"], { overflow: "scroll" })])).document, "pager").length, 0);
});

/** 幅 390 の帯に、言葉の並びを `copies` 回繰り返して横に並べ、`offset` だけ左へ送ったところ。 */
function strip(words: string[], copies: number, options: { offset?: number; overflow?: string } = {}): SnapshotBox {
  const { offset = 100, overflow = "hidden" } = options;
  const items: SnapshotBox[] = [];
  let x = -offset;
  for (let c = 0; c < copies; c++) {
    for (const w of words) {
      items.push(box({ name: "span.item", x, y: 10, width: 150, height: 20, children: [text(w, x, 10)] }));
      x += 150 + 24;
    }
  }
  const track = box({ name: "div.track", x: -offset, y: 10, width: x + offset, height: 20, style: { display: "flex" }, children: items });
  return box({ name: "div.band", y: 0, height: 40, style: { "overflow-x": overflow }, children: [track] });
}

test("同じ並びを繰り返して横に流れる帯は、1 周ぶんの marquee にする", () => {
  const { document, warnings } = htmlToDocument(body([strip(["秋の新作", "送料無料", "会員割引"], 2)]));
  assert.deepEqual(validate(document), []);
  const [marquee] = find(document, "marquee");
  assert.ok(marquee !== undefined, JSON.stringify(document));
  assert.equal((marquee.props as JsonObject).spacing, 24);
  assert.deepEqual(texts(document), ["秋の新作", "送料無料", "会員割引"]);
  assert.ok(warnings.some((w) => w.message.startsWith("同じ中身を繰り返して横に流れる帯を")));
  // 最後の 1 周が途中で切れていても繰り返しとみなす。
  const cut = strip(["a", "b", "c"], 2);
  cut.children[0]!.children.pop();
  assert.equal(find(htmlToDocument(body([cut])).document, "marquee").length, 1);
});

test("marquee にしない形：繰り返していない帯・切り取らない枠・枠に収まる帯", () => {
  assert.equal(find(htmlToDocument(body([strip(["a", "b", "c", "d"], 1)])).document, "marquee").length, 0);
  assert.equal(find(htmlToDocument(body([strip(["a", "b"], 2, { overflow: "visible" })])).document, "marquee").length, 0);
  assert.equal(find(htmlToDocument(body([strip(["a"], 2, { offset: 0 })])).document, "marquee").length, 0, "2 つで 348px、枠に収まる");
});

test("繰り返しの見分け：1 周の半分以上の写しが続くこと", () => {
  // 4 つの並びに写しが 1 つ（a b c d a）は、半分（2）に届かないので繰り返しとみなさない。2 つ（a b c d a b）なら繰り返し。
  const cut = (n: number) => {
    const s = strip(["a", "b", "c", "d"], 2);
    s.children[0]!.children.splice(4 + n);
    return find(htmlToDocument(body([s])).document, "marquee").length;
  };
  assert.equal(cut(1), 0);
  assert.equal(cut(2), 1);
});

test("流れる帯の、幅いっぱいの写真を入れた札は描いた幅にする（中身なりの札の中で写真が潰れない）", () => {
  const items: SnapshotBox[] = [];
  let x = -100;
  for (let c = 0; c < 2; c++) {
    for (const name of ["a", "b", "c"]) {
      const photo = box({ tag: "img", name: "img", src: `https://example.com/${name}.jpg`, x, y: 10, width: 250, height: 187 });
      items.push(box({ tag: "li", name: "li.shot", x, y: 10, width: 250, height: 187, style: { "overflow-x": "hidden" }, children: [photo] }));
      x += 250 + 8;
    }
  }
  const track = box({ name: "ul.track", x: -100, y: 10, width: x + 100, height: 187, style: { display: "flex" }, children: items });
  const band = box({ name: "div.strip", y: 10, height: 187, style: { "overflow-x": "hidden" }, children: [track] });
  const { document } = htmlToDocument(body([band]), { baseUrl: "https://example.com/" });
  assert.deepEqual(validate(document), []);
  const [marquee] = find(document, "marquee");
  assert.ok(marquee !== undefined, JSON.stringify(document));
  const shots = marquee.children as JsonObject[];
  assert.equal(shots.length, 3);
  for (const shot of shots) assert.equal((shot.props as JsonObject | undefined)?.width, 250, JSON.stringify(shot));
});

test("pager のページは、中身なりのスライドもページいっぱいの幅にする（折り返す商品カードの行がページより広く描かれない）", () => {
  const c = carousel();
  // 中身が幅いっぱいの行（折り返す商品カードの行）だけのスライド。
  const plain = (s: SnapshotBox): SnapshotBox => {
    const cards = [0, 1, 2].map((i) => box({ name: "a.card", x: s.x + 2 + i * 130, y: 100, width: 126, height: 200, style: { "background-color": "rgb(200, 200, 200)", "margin-left": "2px", "margin-right": "2px" }, children: [s.children[0]!] }));
    return { ...s, style: {}, children: [box({ name: "div.row", x: s.x, y: 100, width: 390, height: 200, style: { display: "flex", "flex-wrap": "wrap" }, children: cards })] };
  };
  const list = c.children[0]!;
  const track = list.children[0]!;
  const root = body([{ ...c, children: [{ ...list, children: [{ ...track, children: track.children.map(plain) }] }, c.children[1]!] }]);
  const find = (n: any): any => (n?.type === "pager" ? n : (n?.children ?? []).map(find).find(Boolean));
  const pager = find((htmlToDocument(root).document as any).body);
  assert.ok(pager !== undefined);
  for (const page of pager.template.children) assert.equal(page.props?.width, "fill", JSON.stringify(page));
});

test("findSlides: 帯もスライドも absolute にして transform で横に並べたカルーセル（Flickity 型）も見分ける", () => {
  const slide = (i: number): SnapshotBox =>
    box({ name: `div.cell-${i}`, x: i * 390, y: 0, width: 390, height: 40, style: { position: "absolute", transform: `matrix(1, 0, 0, 1, ${i * 390}, 0)`, "background-color": "rgb(0, 0, 0)" }, children: [text(`お知らせ ${i + 1}`, i * 390 + 60, 10)] });
  const slider = box({ name: "div.slider", x: 0, y: 0, width: 390, height: 40, style: { position: "absolute", display: "flex" }, children: [0, 1, 2].map(slide) });
  const viewport = box({ name: "div.viewport", x: 0, y: 0, width: 390, height: 40, style: { position: "relative" }, children: [slider] });
  const bar = box({ name: "div.bar", x: 0, y: 0, width: 390, height: 40, style: { "overflow-x": "hidden" }, children: [viewport] });
  const found = findSlides(bar);
  assert.deepEqual(found?.slides.map((s) => s.name), ["div.cell-0", "div.cell-1", "div.cell-2"]);
  const document = htmlToDocument(body([bar])).document;
  assert.ok(JSON.stringify(document).includes('"type":"pager"'));
  // 同じ所に重ねた absolute の子（フェードの札）は横に並ばないのでスライドにしない。
  const stacked = box({ ...bar, children: [box({ ...viewport, children: [box({ ...slider, children: [0, 1].map((i) => box({ ...slide(i), x: 0 })) })] })] });
  assert.equal(findSlides(stacked), null);
});
