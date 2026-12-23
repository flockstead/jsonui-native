// 実際に配信されているページで崩れた所（#666）を、架空のページ test/html/pitfalls.html で確かめる。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { clips, invisible, outside, withScheme } from "../src/html-geometry.ts";
import { bottomBarInset, htmlToDocument, type SnapshotBox } from "../src/html-import.ts";
import type { Json, JsonObject } from "../src/json.ts";
import { createValidator } from "../src/validate.ts";

const repo = join(import.meta.dirname, "..", "..", "..");
const validate = createValidator(JSON.parse(readFileSync(join(repo, "schema", "jsonui.schema.json"), "utf8")) as Json);
const pitfalls = JSON.parse(readFileSync(join(import.meta.dirname, "html", "pitfalls.snapshot.json"), "utf8")) as SnapshotBox;
const box = (partial: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 390, height: 100, style: {}, children: [], ...partial });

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
const textOf = (n: JsonObject): string => {
  const props = (n.props ?? {}) as JsonObject;
  return typeof props.text === "string" ? props.text : ((props.spans ?? []) as JsonObject[]).map((s) => s.text as string).join("");
};

test("見本のページはスキーマに合い、知らせは画面の外の要素・はみ出して隠れた子・下に貼りつく帯だけ", () => {
  const { document, warnings } = htmlToDocument(pitfalls);
  assert.deepEqual(validate(document), []);
  assert.deepEqual(
    warnings.map((w) => w.path),
    // div.bar（下に貼りつく帯）は、下に寄せて重ねた知らせの 1 件（幅いっぱいの帯は重ねる層いっぱいにするので、幅の知らせは出ない）。
    ["body / a.skip", "body / div.band", "body / div.bar"],
  );
});

test("// で始まる画像とリンクの URL は https として読む", () => {
  const { document } = htmlToDocument(pitfalls);
  const image = nodes(document).find((n) => n.type === "image")!;
  assert.equal((image.props as JsonObject).url, "https://cdn.example.com/images/winter-fair.webp");
  assert.ok(JSON.stringify(document).includes('"link":"https://shop.example.com/fair"'));
});

test("大きさ 0 で切り取る窓・font-size: 0 の文字・画面の外のリンクは取り込まない", () => {
  const { document } = htmlToDocument(pitfalls);
  const all = nodes(document).filter((n) => n.type === "text").map(textOf);
  for (const hidden of ["カートに入れました", "カートを見る", "読み上げ用の見出し", "読み上げだけの説明", "本文へスキップ"]) {
    assert.ok(!all.some((t) => t.includes(hidden)), hidden);
  }
  assert.ok(all.includes("冬のまとめ買いフェア"));
});

test("はみ出す横並びは子を描いた幅に決めて横の scroll にし、同じ並びを繰り返す帯は 1 周ぶんの marquee にする", () => {
  const { document } = htmlToDocument(pitfalls);
  const scrolls = nodes(document).filter((n) => n.type === "scroll" && (n.props as JsonObject | undefined)?.axis === "horizontal");
  assert.equal(scrolls.length, 1);
  // 帯（overflow-x: hidden）は 2 つの言葉を 2 回繰り返しているので、1 周ぶんの marquee（#785）。
  const [band] = nodes(document).filter((n) => n.type === "marquee");
  assert.deepEqual(nodes(band).filter((n) => n.type === "text").map(textOf), ["本日限り 送料無料", "まとめ買いで 10% 引き"]);
  // カード（overflow-x: auto）は 3 つとも残し、縮めずに 160 の幅。
  const cards = nodes((scrolls[0]!.children as JsonObject[])[0]).filter((n) => n.type === "text").map(textOf);
  assert.deepEqual(cards, ["ひざ掛け", "湯たんぽ", "手袋（😊 あったか）"]);
  const widths = nodes(scrolls[0]).filter((n) => n.type === "column").map((n) => (n.props as JsonObject).width);
  assert.deepEqual(widths, [160, 160, 160]);
});

test("CSS の transition は、何か所あっても知らせ 1 件にまとめる", () => {
  const item = (y: number): SnapshotBox => box({ kind: "text", tag: "a", name: "a", text: "リンク", y, height: 20, style: { "font-size": "16px", "transition-duration": "0.2s" } });
  const { warnings } = htmlToDocument(box({ tag: "body", name: "body", height: 60, children: [item(0), item(20), item(40)] }));
  assert.deepEqual(warnings, [{ path: "body", message: "CSS の transition は取り込めないので飛ばした（3 か所。出入りの動きは transition の props で書く）" }]);
});

test("withScheme: // だけを https にし、ほかはそのまま", () => {
  assert.equal(withScheme("//cdn.example.com/a.png"), "https://cdn.example.com/a.png");
  assert.equal(withScheme("https://example.com/"), "https://example.com/");
  assert.equal(withScheme("/a.png"), "/a.png");
  assert.equal(withScheme(""), "");
});

test("invisible: 子孫まで大きさ 0、幅か高さが 0 で切り取る枠、1px 四方で切り取る枠だけ", () => {
  assert.ok(invisible(box({ width: 0, height: 0 })));
  assert.ok(invisible(box({ width: 0, height: 0, children: [box({ width: 0, height: 0 })] })));
  assert.ok(!invisible(box({ width: 0, height: 0, children: [box({ width: 10, height: 0 })] })));
  assert.ok(invisible(box({ width: 0, height: 40, style: { "overflow-x": "hidden" }, children: [box({ width: 100 })] })));
  assert.ok(!invisible(box({ width: 0, height: 40, children: [box({ width: 100 })] })));
  assert.ok(!invisible(box({ width: 2, height: 2, style: { "overflow-y": "clip" } })));
});

test("outside: 辺が触れるだけでも外、1px でも重なれば中", () => {
  const area = { x: 0, y: 0, width: 390, height: 800 };
  assert.ok(outside({ x: 8, y: -45, width: 100, height: 45 }, area));
  assert.ok(!outside({ x: 8, y: -44, width: 100, height: 45 }, area));
  assert.ok(outside({ x: 390, y: 0, width: 10, height: 10 }, area));
  assert.ok(!outside({ x: 389, y: 0, width: 10, height: 10 }, area));
  assert.ok(outside({ x: -10, y: 0, width: 10, height: 10 }, area));
});

test("clips: overflow-x が hidden・clip のときだけ", () => {
  assert.ok(clips(box({ style: { "overflow-x": "hidden" } })));
  assert.ok(clips(box({ style: { "overflow-x": "clip" } })));
  assert.ok(!clips(box({ style: { "overflow-x": "auto" } })));
  assert.ok(!clips(box({})));
});

// ---- レビューで出た、取り込みすぎ・落としすぎにしない形 ----

const text = (t: string, x: number, y: number, width: number, extra: Partial<SnapshotBox> = {}): SnapshotBox =>
  box({ kind: "text", tag: "span", name: "span", text: t, x, y, width, height: 20, style: { "font-size": "16px" }, ...extra });
const body = (children: SnapshotBox[], extra: Partial<SnapshotBox> = {}): SnapshotBox => box({ tag: "body", name: "body", height: 800, viewportWidth: 390, viewportHeight: 800, children, ...extra });
const horizontalScrolls = (doc: JsonObject): JsonObject[] => nodes(doc).filter((n) => n.type === "scroll" && (n.props as JsonObject | undefined)?.axis === "horizontal");

test("縦に積む枠の少しはみ出す全幅の帯・真ん中で切り取る画像・body の overflow-x: hidden では、横の scroll にしない", () => {
  const section = box({ name: "section", height: 120, style: { "padding-left": "16px", "padding-right": "16px" }, children: [text("見出し", 16, 0, 200), box({ name: "div.band", x: -1, y: 40, width: 392, height: 40, style: { "background-color": "rgb(0, 0, 0)" }, children: [text("帯", 0, 50, 40)] })] });
  const hero = box({ name: "div.hero", y: 120, height: 200, style: { "overflow-x": "hidden", "overflow-y": "hidden" }, children: [box({ tag: "img", name: "img", x: -39, y: 120, width: 468, height: 200, src: "https://example.com/hero.jpg" })] });
  const wide = box({ name: "div.wide", y: 320, width: 420, height: 40, children: [text("はみ出す", 0, 330, 80)] });
  const { document } = htmlToDocument(body([section, hero, wide], { style: { "overflow-x": "hidden" } }));
  assert.deepEqual(horizontalScrolls(document), []);
  assert.ok(!JSON.stringify(document).includes('"width":200'), "見出しの幅を固定しない");
});

test("はみ出す横並びが親より狭くても、描いた幅に決めて横の scroll にする", () => {
  const cards = [0, 1, 2].map((i) => box({ name: "div.card", x: 16 + i * 168, y: 0, width: 160, height: 80, children: [text(`カード${i + 1}`, 16 + i * 168, 10, 80)] }));
  const menu = box({ name: "div.menu", x: 16, width: 300, height: 80, style: { display: "flex" }, children: cards });
  const { document } = htmlToDocument(body([box({ name: "div.wrap", height: 80, style: { "padding-left": "16px", "padding-right": "16px" }, children: [menu] })]));
  const [scroll] = horizontalScrolls(document);
  assert.ok(scroll !== undefined);
  assert.equal((scroll.props as JsonObject).width, 300);
  assert.deepEqual(nodes(scroll).filter((n) => n.type === "column").map((n) => (n.props as JsonObject).width), [160, 160, 160]);
});

test("高さ 0 の absolute の器でも中身が見えていれば残し、body の高さより下の absolute も残す", () => {
  const header = box({ name: "header", height: 0, style: { position: "absolute" }, children: [box({ tag: "img", name: "img.logo", x: 16, y: 10, width: 60, height: 24, src: "https://example.com/logo.png", style: { position: "absolute" } })] });
  const card = box({ name: "div.card", y: 1400, height: 200, style: { position: "relative" }, children: [text("商品", 0, 1410, 100), text("新着", 300, 1510, 40, { style: { "font-size": "12px", position: "absolute" } })] });
  // html, body { height: 100% } の形: body は窓と同じ高さで、中身はその下へ続く。
  const { document, warnings } = htmlToDocument(body([header, card], { height: 800 }));
  assert.ok(JSON.stringify(document).includes("https://example.com/logo.png"));
  assert.ok(nodes(document).some((n) => n.type === "text" && textOf(n) === "新着"));
  assert.ok(!warnings.some((w) => w.message.startsWith("画面の外")));
});

test("font-size: 0 の親でも、中で大きさを戻した部分は残す", () => {
  const runs = [
    { text: "税込 ", fontSize: "12px", fontWeight: "400", color: "rgb(0, 0, 0)" },
    { text: "1,980円", fontSize: "20px", fontWeight: "700", color: "rgb(0, 0, 0)" },
  ];
  const price = box({ kind: "text", tag: "p", name: "p.price", text: "税込 1,980円", height: 24, style: { "font-size": "0px" }, mixed: true, runs });
  const { document } = htmlToDocument(body([price]));
  assert.ok(nodes(document).some((n) => n.type === "text" && textOf(n) === "税込 1,980円"));
});

test("画面の外でも visibility: hidden の要素は知らせずに飛ばし、要素ごとのリンクの // も https にする", () => {
  const off = box({ name: "div.drawer", x: 400, width: 300, style: { position: "fixed", visibility: "hidden" }, children: [text("メニュー", 400, 10, 80)] });
  const link = text("会場へ", 0, 0, 80, { tag: "a", name: "a", href: "//shop.example.com/fair" });
  const { document, warnings } = htmlToDocument(body([off, link]));
  assert.deepEqual(warnings, []);
  assert.ok(JSON.stringify(document).includes('"url":"https://shop.example.com/fair"'));
});

test("invisible: clip は相手の向きを変えないので、高さ 0 で overflow-x だけ clip の枠は見える", () => {
  assert.ok(!invisible(box({ width: 100, height: 0, style: { "overflow-x": "clip" }, children: [box({ width: 100, height: 20 })] })));
  assert.ok(invisible(box({ width: 100, height: 0, style: { "overflow-x": "hidden" }, children: [box({ width: 100, height: 20 })] })));
});

test("読み上げ用に 1px 四方で切り取った文字は取り込まず、SVG の画像の URL は残して知らせる", () => {
  const hidden = text("12/7 23:59まで", 100, 0, 1, { width: 1, height: 1, style: { "font-size": "12px", position: "absolute", "overflow-x": "hidden", "overflow-y": "hidden" } });
  const logo = box({ tag: "img", name: "img.logo", y: 30, width: 100, height: 24, src: "https://example.com/logo.svg?v=1" });
  const { document, warnings } = htmlToDocument(body([text("終了まで", 0, 0, 60), hidden, logo]));
  assert.ok(!JSON.stringify(document).includes("23:59"));
  assert.ok(JSON.stringify(document).includes("https://example.com/logo.svg?v=1"));
  assert.deepEqual(warnings.map((w) => w.path), ["body / img.logo"]);
  assert.ok(invisible(box({ width: 1, height: 1, style: { "overflow-x": "hidden" } })));
  assert.ok(!invisible(box({ width: 2, height: 1, style: { "overflow-x": "hidden" } })));
});

test("中身に合わせる幅の枠の中の、親と同じ幅の子は描いた幅に決める（端末で横の幅を全部取らない）", () => {
  // ヘッダー: [ロゴを包む div（中の画像は div と同じ幅）] ……… [ログイン]
  const logo = box({ name: "div.logo", x: 16, y: 0, width: 90, height: 20, children: [box({ tag: "img", name: "img", x: 16, y: 0, width: 90, height: 20, src: "https://example.com/logo.png" })] });
  const login = text("ログイン", 300, 0, 74, { style: { "font-size": "12px" } });
  const header = box({ name: "header", height: 20, style: { display: "flex", "justify-content": "space-between", "padding-left": "16px", "padding-right": "16px" }, children: [logo, login] });
  const { document } = htmlToDocument(body([header]));
  const image = nodes(document).find((n) => n.type === "image");
  assert.equal((image?.props as JsonObject | undefined)?.width, 90);
  // 画像を包む枠は fill を持つ子を持たない（どの HUG の枠の子にも fill が無い）。
  const fillInHug = (n: JsonObject): boolean => {
    const props = (n.props ?? {}) as JsonObject;
    const kids = (n.children ?? []) as JsonObject[];
    const hug = props.width === undefined && (n.type === "row" || n.type === "column");
    return (hug && kids.some((k) => ((k.props ?? {}) as JsonObject).width === "fill")) || kids.some(fillInHug);
  };
  assert.ok(!fillInHug(document.body as JsonObject), JSON.stringify(document.body));
});

const fillOf = (doc: JsonObject, pick: (n: JsonObject) => boolean): unknown => ((nodes(doc).find(pick)?.props ?? {}) as JsonObject).width;

test("横並びの中で、幅いっぱいの文字を持つ中身に合わせる枠は、幅いっぱいにする（隣の部品を押し込まない）", () => {
  // [アイコン 40] [見出しと説明（div と同じ幅の段落 2 つ）]
  const icon = box({ tag: "img", name: "img.icon", x: 16, y: 0, width: 40, height: 40, src: "https://example.com/icon.png" });
  const texts = box({ name: "div.texts", x: 68, y: 0, width: 306, height: 44, children: [text("見出し", 68, 0, 306, { tag: "p", name: "p" }), text("説明の文", 68, 24, 306, { tag: "p", name: "p" })] });
  const item = box({ name: "div.item", height: 44, style: { display: "flex", "column-gap": "12px", "padding-left": "16px", "padding-right": "16px" }, children: [icon, texts] });
  const { document } = htmlToDocument(body([item]));
  const row = nodes(document).find((n) => n.type === "row" && JSON.stringify(n).includes("icon.png"));
  const column = ((row?.children ?? []) as JsonObject[]).find((n) => n.type === "column");
  assert.equal((column?.props as JsonObject | undefined)?.width, "fill");
  assert.equal(fillOf(document, (n) => n.type === "image"), 40);
});

test("折り返す横並びのロゴは、包む枠を描いた幅に決めて折り返す row に流す（中の画像は枠の幅いっぱい）", () => {
  // 幅のそろわないロゴ（等分のグリッドではない）が 2 行に折り返す。
  const cell = (x: number, y: number, width: number): SnapshotBox =>
    box({ name: "div.logo", x, y, width, height: 30, children: [box({ tag: "img", name: "img", x, y, width, height: 30, src: `https://example.com/logo${x}-${y}.png` })] });
  const grid = box({ name: "div.grid", height: 70, style: { display: "flex", "flex-wrap": "wrap", "padding-left": "16px", "padding-right": "16px" }, children: [cell(16, 0, 100), cell(128, 0, 80), cell(220, 0, 120), cell(16, 40, 90)] });
  const { document } = htmlToDocument(body([grid]));
  const row = nodes(document).find((n) => n.type === "row" && (n.props as JsonObject | undefined)?.wrap === true);
  assert.ok(row !== undefined);
  assert.deepEqual(((row.children ?? []) as JsonObject[]).map((n) => (n.props as JsonObject).width), [100, 80, 120, 90]);
  assert.ok(nodes(document).filter((n) => n.type === "image").every((n) => (n.props as JsonObject).width === "fill"));
});

test("縦に積む枠の中の、中身に合わせる枠の幅いっぱいの文字は、そのまま（端末の幅に合わせて伸びる）", () => {
  const card = box({ name: "div.card", x: 45, width: 300, height: 44, children: [text("案内", 45, 0, 300, { tag: "p", name: "p" }), text("説明の文", 45, 24, 300, { tag: "p", name: "p" })] });
  const { document } = htmlToDocument(body([card]));
  assert.ok(nodes(document).filter((n) => n.type === "text").every((n) => (n.props as JsonObject).width === "fill"));
});

test("横の scroll の中の文字は描いた幅に決めない（端末の字が少し広くても 2 行に折れない）", () => {
  const links = ["モバイルバッテリー", "充電器", "ケーブル", "スピーカー / 録音機", "その他のカテゴリー"].map((t, i) => text(t, 16 + i * 110, 0, 100, { tag: "a", name: "a", href: "https://shop.example.com/" }));
  const nav = box({ name: "nav", height: 20, style: { display: "flex", "overflow-x": "auto", "padding-left": "16px" }, children: links });
  const { document } = htmlToDocument(body([nav]));
  const [scroll] = horizontalScrolls(document);
  assert.ok(scroll !== undefined);
  assert.deepEqual(nodes(scroll).filter((n) => n.type === "text").map((n) => (n.props as JsonObject).width), [undefined, undefined, undefined, undefined, undefined]);
});

test("取り込んだ画面の見た目はライトに決める（端末がダークでも、入力欄の文字が白い地で読める）", () => {
  const { document } = htmlToDocument(body([text("見出し", 0, 0, 80)]));
  assert.deepEqual(document.navigation, { appearance: "light" });
  assert.deepEqual(validate(document), []);
});

test("グリッドで左の枠が 2 行にまたがり、右に見出しと一覧を縦に積んだ形は、右の 2 つを 1 つの列にまとめる", () => {
  const card = box({ name: "div.card", x: 20, y: 0, width: 136, height: 146, style: { "background-color": "rgb(255, 255, 255)" }, children: [text("認証を取得", 30, 60, 100)] });
  const head = text("受賞の一覧", 164, 0, 206, { tag: "p", name: "p" });
  const list = box({ name: "div.list", x: 164, y: 29, width: 206, height: 117, children: [box({ tag: "img", name: "img", x: 164, y: 29, width: 100, height: 100, src: "https://example.com/award.png" })] });
  const grid = box({ name: "div.grid", height: 146, style: { display: "grid", "padding-left": "20px", "padding-right": "20px" }, children: [head, card, list] });
  const { document } = htmlToDocument(body([grid]));
  const row = nodes(document).find((n) => n.type === "row" && JSON.stringify(n).includes("award.png"));
  const kids = (row?.children ?? []) as JsonObject[];
  assert.equal(kids.length, 2, JSON.stringify(row));
  assert.equal(kids[1]?.type, "column");
  assert.deepEqual(((kids[1]?.children ?? []) as JsonObject[]).map((n) => n.type), ["text", "column"]);
});

test("取り込めない飾りだけを包んだ absolute の枠は、空の層として重ねない（端末で中身が縮んだときに空白を残さない）", () => {
  const mesh = box({ name: "div.mesh", height: 2000, style: { position: "absolute", "background-image": "radial-gradient(circle, red, blue)" } });
  const band = box({ name: "div.band", height: 2000, style: { position: "relative", "background-color": "rgb(0, 0, 0)" }, children: [mesh, text("中身", 0, 10, 80)] });
  const { document } = htmlToDocument(body([band], { height: 2000 }));
  assert.ok(!JSON.stringify(document).includes('"height":2000'), JSON.stringify(document));
});

test("本文を font-size: 0 で隠して疑似要素で見せる文字は、見えている文字（疑似要素の文字）を取り込む。アイコンのフォントの字は取り込まない", () => {
  const { document } = htmlToDocument(pitfalls);
  const all = nodes(document).filter((n) => n.type === "text").map(textOf);
  assert.ok(all.includes("500ポイント付与"), all.join(" | "));
  assert.ok(!all.some((t) => t.includes("読み上げ用")));
  assert.ok(all.includes("お気に入り"));
  assert.ok(!all.some((t) => /[\uE000-\uF8FF]/.test(t)));
  // 疑似要素の部分は、その見た目（大きさ・太さ）の部分になる。
  const miles = nodes(document).find((n) => textOf(n) === "500ポイント付与")!;
  const spans = (miles.props as JsonObject).spans as JsonObject[];
  assert.deepEqual(spans.map((sp) => [sp.text, sp.fontSize ?? null, sp.fontWeight ?? null]), [["500", null, null], ["ポイント", 12, 700], ["付与", 10, null]]);
});

test("下に貼りつく fixed の帯の高さだけ、スクロールの中身の下に余白を足す（いちばん下の中身が隠れない）", () => {
  const { document } = htmlToDocument(pitfalls);
  const scroll = (document.body as JsonObject).children as JsonObject[];
  const content = (scroll[0]!.children as JsonObject[])[0]!;
  assert.equal(((content.props as JsonObject).padding as JsonObject).bottom, 60);
});

test("bottomBarInset: 下の端に届き、下半分から始まり、幅が半分以上の帯だけ。はみ出した帯は高さ、複数はいちばん高いもの", () => {
  const vp = { width: 390, height: 800 };
  const r = (y: number, height: number, width = 390) => ({ x: 0, y, width, height });
  assert.equal(bottomBarInset([], vp), 0);
  assert.equal(bottomBarInset([r(740, 60)], vp), 60);
  // 下の端から 1.5px 以内は届いたとみなす（1.6px 離れると帯でない）。
  assert.equal(bottomBarInset([r(738.5, 60)], vp), 62);
  assert.equal(bottomBarInset([r(738.4, 60)], vp), 0);
  // 窓の下へはみ出した帯（スクロールで出す帯）は、帯の高さ。
  assert.equal(bottomBarInset([r(804, 86)], vp), 86);
  // 上半分から始まる箱（窓いっぱいの飾りなど）・幅が半分未満の箱（右下のボタンなど）は帯でない。
  assert.equal(bottomBarInset([r(0, 800)], vp), 0);
  assert.equal(bottomBarInset([r(740, 60, 194)], vp), 0);
  assert.equal(bottomBarInset([r(740, 60, 195)], vp), 60);
  assert.equal(bottomBarInset([r(740, 60), r(700, 100)], vp), 100);
  assert.equal(bottomBarInset([r(740, 0)], vp), 0);
});
