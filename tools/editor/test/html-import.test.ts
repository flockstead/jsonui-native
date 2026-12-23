import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { alignedColumns, crossAlign, gapOf, htmlToDocument, isHtmlFile, mergeWarnings, parseColor, px, splitRows, type SnapshotBox, type SnapshotRun } from "../src/html-import.ts";
import type { Json, JsonObject } from "../src/json.ts";
import { createValidator } from "../src/validate.ts";

const repo = join(import.meta.dirname, "..", "..", "..");
const validate = createValidator(JSON.parse(readFileSync(join(repo, "schema", "jsonui.schema.json"), "utf8")) as Json);
const snapshot = (name: string): SnapshotBox => JSON.parse(readFileSync(join(import.meta.dirname, "html", `${name}.snapshot.json`), "utf8")) as SnapshotBox;

/** 木の中のノードを上から順に全部並べる。 */
function nodes(value: unknown): JsonObject[] {
  const out: JsonObject[] = [];
  const walk = (v: unknown): void => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v !== null && typeof v === "object") {
      const o = v as JsonObject;
      if (typeof o.type === "string" && (o.props !== undefined || o.children !== undefined || o.onTap !== undefined)) out.push(o);
      Object.values(o).forEach(walk);
    }
  };
  walk(value);
  return out;
}
const texts = (doc: JsonObject): string[] => nodes(doc).filter((n) => n.type === "text").map((n) => (n.props as JsonObject).text as string);

const box = (partial: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 390, height: 100, style: {}, children: [], ...partial });

test("見本の HTML 3 件は、どれもスキーマに合う画面ドキュメントになる", () => {
  for (const name of ["sale", "app", "event"]) {
    const { document } = htmlToDocument(snapshot(name));
    assert.deepEqual(validate(document), [], name);
    // fixed の要素がある画面は、スクロールを stack で包んで重ねる。
    const body = document.body as JsonObject;
    assert.equal(body.type === "stack" ? (body.children as JsonObject[])[0]!.type : body.type, "scroll", name);
  }
});

test("セール: グリッドは 2 列の行に組み直し、ボタンのようなリンクは押すと URL を開く", () => {
  const { document, warnings } = htmlToDocument(snapshot("sale"));
  const all = nodes(document);
  const rows = all.filter((n) => n.type === "row" && (n.children as JsonObject[]).length === 2 && (n.children as JsonObject[]).every((c) => c.type === "column" || c.type === "stack"));
  assert.equal(rows.length, 2);
  for (const row of rows) for (const cell of row.children as JsonObject[]) assert.equal((cell.props as JsonObject).width, "fill");
  // バッジを重ねたカードは stack で包み、中のカードも幅いっぱい。
  const badged = (rows[0]!.children as JsonObject[])[0]!;
  assert.equal(badged.type, "stack");
  assert.equal((((badged.children as JsonObject[])[0]!).props as JsonObject).width, "fill");
  const cta = all.find((n) => n.onTap !== undefined);
  assert.deepEqual(cta?.onTap, { type: "openURL", url: "https://example.com/sale" });
  assert.equal((cta?.props as JsonObject).background, "#C0392B");
  assert.ok(texts(document).includes("秋のまとめ買いセール"));
  assert.ok(texts(document).includes("11 月 30 日まで"));
  const images = all.filter((n) => n.type === "image").map((n) => (n.props as JsonObject).url);
  assert.deepEqual(images, ["https://example.com/images/cookie.jpg", "https://example.com/images/madeleine.jpg", null, "https://example.com/images/pie.jpg"]);
  // 文の中の太字とリンクは spans にし、リンクは押すと URL を開く。
  const note = all.find((n) => Array.isArray((n.props as JsonObject | undefined)?.spans))!;
  const spans = (note.props as JsonObject).spans as JsonObject[];
  assert.equal((note.props as JsonObject).text, undefined);
  assert.deepEqual(spans.map((sp) => sp.text), ["価格は税込みです。", "数に限り", "があります。詳しくは", "ご利用条件", "をご覧ください。"]);
  assert.equal(spans[1]!.fontWeight, 700);
  assert.equal(spans[3]!.link, "https://example.com/terms");
  assert.deepEqual(note.onLink, { type: "openURL", url: "${link}" });
  // 黙って落とさない: 相対の画像は知らせる。影は shadow に写すので知らせない。
  const messages = warnings.map((w) => w.message).join("\n");
  assert.match(messages, /images\/scone\.jpg/);
  assert.doesNotMatch(messages, /影/);
  assert.match(JSON.stringify(document), /"shadow":\{"color":"#00000033","blur":8,"x":0,"y":2\}/);
  assert.doesNotMatch(messages, /文の中のリンク/);
  // Figma のレイヤーに向けた言い方は出さない。
  assert.doesNotMatch(messages, /レイヤー名/);
});

test("アプリ紹介: 表の列は行をまたいでそろえ、CSS の動きは終わった形で読む", () => {
  const { document, warnings } = htmlToDocument(snapshot("app"));
  const all = nodes(document);
  assert.ok(!all.some((n) => (n.props as JsonObject | undefined)?.opacity === 0), "fade の途中の不透明度 0 を写さない");
  const tableRows = all.filter((n) => n.type === "row" && JSON.stringify(n).includes("円"));
  assert.equal(tableRows.length, 2);
  const widths = tableRows.map((r) => (r.children as JsonObject[]).map((c) => (c.props as JsonObject).width));
  assert.equal(typeof widths[0]![0], "number");
  assert.deepEqual(widths[0], widths[1]);
  assert.equal(widths[0]![1], "fill");
  const messages = warnings.map((w) => w.message).join("\n");
  for (const pattern of [/fixed/, /animation/, /#price/]) assert.match(messages, pattern);
  // インラインの svg は data: URL の画像にするので知らせない。
  assert.doesNotMatch(messages, /svg/);
  assert.equal(nodes(document).filter((n) => n.type === "image" && String((n.props as JsonObject).url).startsWith("data:image/svg+xml")).length, 2);
  // セルの下の辺だけの線は、知らせずに divider にする（html-edges.ts）。
  assert.doesNotMatch(messages, /辺ごとに違う枠線/);
  assert.ok(nodes(document).filter((n) => n.type === "divider").length >= 6);
});

test("イベント: iframe・入力欄・フォームの送信は知らせて飛ばし、斜体と絵文字はそのまま残す", () => {
  const { document, warnings } = htmlToDocument(snapshot("event"));
  const messages = warnings.map((w) => w.message).join("\n");
  for (const pattern of [/iframe/, /入力欄/, /フォームの送信/, /文字の影/]) assert.match(messages, pattern);
  const italic = nodes(document).find((n) => n.type === "text" && (n.props as JsonObject).italic === true);
  assert.equal((italic?.props as JsonObject).text, "当日の様子は、あとで写真で紹介します 🌙✨");
  assert.ok(texts(document).includes("望遠鏡の貸し出しあり"));
});

test("空の body でも落ちずに、スキーマに合うドキュメントを返す", () => {
  const { document } = htmlToDocument(box({ tag: "body", name: "body" }));
  assert.deepEqual(validate(document), []);
});

test("深すぎる入れ子でも落ちずに、読める深さで切って知らせる", () => {
  let inner: SnapshotBox = box({ kind: "text", tag: "p", name: "p", text: "が❤️", height: 20 });
  for (let i = 0; i < 400; i++) inner = box({ children: [inner] });
  const { document, warnings } = htmlToDocument(box({ tag: "body", name: "body", children: [inner] }));
  assert.deepEqual(validate(document), []);
  assert.ok(warnings.some((w) => w.message.includes("深すぎ")));
});

test("文字は ${ を式にせず、結合文字・異体字セレクタ・全角もそのまま写す", () => {
  const body = box({ tag: "body", name: "body", children: [box({ kind: "text", tag: "p", name: "p", text: "${state.x} が ❤️ ＡＢＣ", height: 20 })] });
  const { document } = htmlToDocument(body);
  assert.deepEqual(texts(document), ["$${state.x} が ❤️ ＡＢＣ"]);
});

test("リンク先が http・https・mailto・tel でなければ、タップしたときの動きを付けずに知らせる", () => {
  const link = (href: string): SnapshotBox => box({ tag: "a", name: "a", kind: "text", text: "開く", href, width: 40, height: 20 });
  const { document, warnings } = htmlToDocument(box({ tag: "body", name: "body", children: [link("javascript:alert(1)"), link("tel:0000")] }));
  const taps = nodes(document).filter((n) => n.onTap !== undefined).map((n) => n.onTap);
  assert.deepEqual(taps, [{ type: "openURL", url: "tel:0000" }]);
  assert.ok(warnings.some((w) => w.message.includes("javascript:alert(1)")));
});

test("読めない色（知らない色空間など）は飛ばして知らせる", () => {
  const { warnings } = htmlToDocument(box({ tag: "body", name: "body", style: { "background-color": "color(rec2020 0.7 0.1 0.2)" } }));
  assert.ok(warnings.some((w) => w.message.includes("rec2020")));
});

test("parseColor: rgb・rgba・空白区切り・透明", () => {
  assert.deepEqual(parseColor("rgb(255, 0, 0)"), { r: 1, g: 0, b: 0, a: 1 });
  assert.deepEqual(parseColor("rgba(0, 0, 255, 0.5)"), { r: 0, g: 0, b: 1, a: 0.5 });
  assert.deepEqual(parseColor("rgb(0 255 0 / 25%)"), { r: 0, g: 1, b: 0, a: 0.25 });
  assert.deepEqual(parseColor("transparent"), { r: 0, g: 0, b: 0, a: 0 });
  // CSS Color 4 の color(srgb …) も読む（html-color.test.ts）。知らない色空間は読まない。
  assert.deepEqual(parseColor("color(srgb 1 0 0)"), { r: 1, g: 0, b: 0, a: 1 });
  assert.equal(parseColor("color(rec2020 1 0 0)"), undefined);
  assert.equal(parseColor(undefined), undefined);
});

test("px: px だけを読む", () => {
  assert.equal(px("12px"), 12);
  assert.equal(px("0.5px"), 0.5);
  assert.equal(px("1em"), undefined);
  assert.equal(px(""), undefined);
});

test("splitRows: 縦に重なる箱は同じ行。境は前の行の下端（低い方の高さの 2 割、1.5〜4px の重なりを許す）", () => {
  const item = (x: number, y: number, h = 10) => ({ box: { x, y, width: 10, height: h } });
  assert.deepEqual(splitRows([]), []);
  assert.equal(splitRows([item(0, 0), item(20, 0)]).length, 1);
  // 高さ 10 同士は 2px まで：下端ちょうど・許しの内（8.1）は次の行、超えて重なる（7.9）と同じ行。
  assert.equal(splitRows([item(0, 0), item(0, 10)]).length, 2);
  assert.equal(splitRows([item(0, 0), item(0, 8.1)]).length, 2);
  assert.equal(splitRows([item(0, 0), item(0, 7.9)]).length, 1);
  // 低い箱では 1.5px が下限（高さ 5 なら 1px でなく 1.5px）。
  assert.equal(splitRows([item(0, 0, 5), item(0, 3.6, 5)]).length, 2);
  assert.equal(splitRows([item(0, 0, 5), item(0, 3.4, 5)]).length, 1);
  // 高い箱では 4px が上限（高さ 100 なら 20px でなく 4px）。
  assert.equal(splitRows([item(0, 0, 100), item(0, 96.1, 100)]).length, 2);
  assert.equal(splitRows([item(0, 0, 100), item(0, 95.9, 100)]).length, 1);
  // 実在の LP の形：1 行の文（高さ 19.6）の下に、大きな数字（高さ 72）が行の高さのはみ出しで 1.6px 重なる → 別の行。
  assert.equal(splitRows([item(112, 1933, 19.6), item(54, 1951, 72)]).length, 2);
  // 商品名（16.9）の下に値段（20.4）が 3.1px 重なる → 別の行。横に並ぶ箱（同じ y）は同じ行のまま。
  assert.equal(splitRows([item(50, 5158.1, 16.9), item(63, 5171.9, 20.4), item(210, 5158.1, 16.9)]).map((r) => r.length).join(), "2,1");
});

test("gapOf: いちばん多いすき間。同じ数なら小さい方。負は 0", () => {
  const at = (y: number) => ({ x: 0, y, width: 10, height: 10 });
  assert.equal(gapOf([], "y"), 0);
  assert.equal(gapOf([at(0)], "y"), 0);
  assert.equal(gapOf([at(0), at(18), at(36), at(60)], "y"), 8);
  assert.equal(gapOf([at(0), at(18), at(42)], "y"), 8);
  assert.equal(gapOf([at(0), at(5)], "y"), 0);
});

test("crossAlign: 子がみな中央なら CENTER、みな末尾なら MAX、いっぱいの子は数えない", () => {
  const parent = box({ width: 100, style: { "padding-left": "10px", "padding-right": "10px" } });
  const at = (x: number, width = 20) => ({ x, y: 0, width, height: 10 });
  assert.equal(crossAlign([], parent, "x"), "MIN");
  assert.equal(crossAlign([at(10), at(10, 40)], parent, "x"), "MIN");
  assert.equal(crossAlign([at(40), at(30, 40)], parent, "x"), "CENTER");
  assert.equal(crossAlign([at(70), at(50, 40)], parent, "x"), "MAX");
  assert.equal(crossAlign([at(10, 80)], parent, "x"), "MIN");
});

test("alignedColumns: 行が 2 つ以上で、列の左端と幅がそろうときだけ", () => {
  const cell = (x: number, width: number) => ({ x, y: 0, width, height: 10 });
  assert.equal(alignedColumns([]), false);
  assert.equal(alignedColumns([[cell(0, 50), cell(50, 100)]]), false);
  assert.equal(alignedColumns([[cell(0, 50), cell(50, 100)], [cell(0, 50), cell(50, 100)]]), true);
  assert.equal(alignedColumns([[cell(0, 50), cell(50, 100)], [cell(0, 60), cell(60, 90)]]), false);
  assert.equal(alignedColumns([[cell(0, 50), cell(50, 100)], [cell(0, 50)]]), false);
});

test("mergeWarnings: 同じ場所・同じ中身は数を添えて 1 つに", () => {
  const w = (path: string, message: string) => ({ path, message });
  assert.deepEqual(mergeWarnings([w("a", "x"), w("b", "x"), w("a", "x"), w("a", "y")]), [w("a", "x（2 か所）"), w("b", "x"), w("a", "y")]);
  assert.deepEqual(mergeWarnings([]), []);
});

test("isHtmlFile: 拡張子か MIME の型で HTML と見る", () => {
  assert.equal(isHtmlFile({ name: "lp.html", type: "" }), true);
  assert.equal(isHtmlFile({ name: "LP.HTM", type: "" }), true);
  assert.equal(isHtmlFile({ name: "page", type: "text/html" }), true);
  assert.equal(isHtmlFile({ name: "screen.json", type: "application/json" }), false);
  assert.equal(isHtmlFile({ name: "html.json", type: "" }), false);
});

test("中身の無い枠は描いた高さを残し、中身より高く作った枠は空きを余白にする", () => {
  const band = box({ height: 40, style: { "background-color": "rgb(255, 0, 0)" } });
  const hero = box({ y: 40, height: 400, children: [box({ kind: "text", tag: "h1", name: "h1", text: "見出し", y: 40, height: 30 })] });
  const tight = box({ y: 500, height: 30, children: [box({ kind: "text", tag: "p", name: "p", text: "文", y: 500, height: 30 })] });
  const { document } = htmlToDocument(box({ tag: "body", name: "body", height: 900, children: [band, hero, tight] }));
  const column = ((document.body as JsonObject).children as JsonObject[])[0]!;
  const props = (column.children as JsonObject[]).map((c) => (c.props as JsonObject | undefined) ?? {});
  // hero と tight の間の 60 は、高さの決まった空の枠で空ける（band と hero はくっついている）。
  assert.deepEqual(props.map((p) => p.height), [40, undefined, 60, undefined]);
  assert.deepEqual(props[1]!.padding, { bottom: 370 });
  assert.equal(props[3]!.padding, undefined);
});

test("縦のすき間がそろわないときは、間隔を 0 にして空の枠で空ける（くっついた開閉が離れない）。そろっていれば間隔で書く", () => {
  const p = (y: number): SnapshotBox => box({ kind: "text", tag: "p", name: "p", text: "文", y, height: 20 });
  const uneven = htmlToDocument(box({ tag: "body", name: "body", height: 300, children: [p(0), p(36), p(56), p(76)] }));
  const column = ((uneven.document.body as JsonObject).children as JsonObject[])[0]!;
  assert.equal((column.props as JsonObject).spacing, undefined);
  assert.deepEqual((column.children as JsonObject[]).map((c) => c.type), ["text", "stack", "text", "text", "text"]);
  assert.deepEqual((column.children as JsonObject[])[1], { type: "stack", props: { height: 16 } });
  // 差が 2 px までなら、そろっているとみなす。
  const even = htmlToDocument(box({ tag: "body", name: "body", height: 300, children: [p(0), p(36), p(70), p(106)] }));
  const evenColumn = ((even.document.body as JsonObject).children as JsonObject[])[0]!;
  assert.equal((evenColumn.props as JsonObject).spacing, 16);
  assert.equal((evenColumn.children as JsonObject[]).length, 4);
});

test("地の色の無いページは白い地にし、地の色があればそれを使う", () => {
  const bare = htmlToDocument(box({ tag: "body", name: "body", children: [box({ kind: "text", tag: "p", name: "p", text: "文", height: 20 })] }));
  assert.equal(((bare.document.body as JsonObject).props as JsonObject).background, "#FFFFFF");
  const dark = htmlToDocument(box({ tag: "body", name: "body", style: { "background-color": "rgb(16, 20, 40)" }, children: [box({ kind: "text", tag: "p", name: "p", text: "文", height: 20 })] }));
  assert.equal(((dark.document.body as JsonObject).props as JsonObject).background, "#101428");
});

test("角ごとに違う角丸は角ごとに書き（#826）、実線でない枠線・辺ごとに違う色は知らせる", () => {
  const card = box({
    width: 200,
    style: {
      "border-top-left-radius": "12px", "border-top-right-radius": "12px",
      "border-top-width": "1px", "border-right-width": "1px", "border-bottom-width": "1px", "border-left-width": "1px",
      "border-top-style": "dashed", "border-right-style": "dashed", "border-bottom-style": "dashed", "border-left-style": "dashed",
      "border-top-color": "rgb(0, 0, 0)", "border-right-color": "rgb(0, 0, 0)", "border-bottom-color": "rgb(255, 0, 0)", "border-left-color": "rgb(0, 0, 0)",
    },
    children: [box({ kind: "text", tag: "p", name: "p", text: "文", width: 50, height: 20 })],
  });
  const { document, warnings } = htmlToDocument(box({ tag: "body", name: "body", children: [card] }));
  const messages = warnings.map((w) => w.message).join("\n");
  for (const pattern of [/実線でない/, /違う色の枠線/]) assert.match(messages, pattern);
  assert.doesNotMatch(messages, /角ごとに違う角丸/);
  const out = nodes(document).find((n) => (n.props as JsonObject | undefined)?.cornerRadius !== undefined);
  assert.deepEqual((out?.props as JsonObject).cornerRadius, { topStart: 12, topEnd: 12 });
});

test("文字と画像の不透明度・行の高さ・字間を写し、画像の影は知らせる", () => {
  const faded = box({ kind: "text", tag: "p", name: "p", text: "薄い文", width: 100, height: 24, style: { opacity: "0.3", "line-height": "24px", "letter-spacing": "0.5px" } });
  const photo = box({ tag: "img", name: "img", src: "https://example.com/a.jpg", width: 100, height: 60, y: 30, style: { opacity: "0.5", "box-shadow": "rgba(0, 0, 0, 0.2) 0px 2px 8px 0px" } });
  const { document, warnings } = htmlToDocument(box({ tag: "body", name: "body", children: [faded, photo] }));
  const text = nodes(document).find((n) => n.type === "text")!;
  assert.deepEqual([(text.props as JsonObject).opacity, (text.props as JsonObject).lineHeight, (text.props as JsonObject).letterSpacing], [0.3, 24, 0.5]);
  const image = nodes(document).find((n) => n.type === "image")!;
  assert.equal((image.props as JsonObject).opacity, 0.5);
  assert.ok(warnings.some((w) => w.path.endsWith("img") && w.message.includes("影")));
  assert.deepEqual(validate(document), []);
});

test("大きさ 0 の要素でも、子があれば落とさない", () => {
  const wrapper = box({ width: 0, height: 0, children: [box({ kind: "text", tag: "p", name: "p", text: "中身", height: 20 })] });
  const { document } = htmlToDocument(box({ tag: "body", name: "body", children: [wrapper] }));
  assert.deepEqual(texts(document), ["中身"]);
});

test("イベント: details は state と onTap・visible で開閉し、入力欄は textField にする", () => {
  const { document, warnings } = htmlToDocument(snapshot("event"));
  assert.deepEqual(document.state, { details1: false, details2: true, details3: false, details4: false, form: { city: "東京", kids: false } });
  const all = nodes(document);
  const heads = all.filter((n) => (n.onTap as JsonObject | undefined)?.type === "setState");
  assert.deepEqual(heads.map((n) => (n.onTap as JsonObject).path), ["details1", "details2", "details3", "details4"]);
  assert.deepEqual(heads[0]!.onTap, { type: "setState", path: "details1", value: "${!state.details1}" });
  // 開閉の印は state で切り替える文字として頭に足す。
  assert.equal((heads[0]!.props as JsonObject).text, "${state.details1 ? '▼' : '▶'} 持ち物");
  assert.deepEqual(all.filter((n) => n.visible !== undefined).map((n) => n.visible), ["${state.details1}", "${state.details2}", "${state.details3}", "${state.details4}"]);
  // 閉じたときに中身の高さが残らない（高さを決めない）。
  const details = all.filter((n) => (n.children as JsonObject[] | undefined)?.some((c) => (c.onTap as JsonObject | undefined)?.type === "setState"));
  assert.equal(details.length, 4);
  for (const d of details) assert.equal((d.props as JsonObject | undefined)?.height, undefined);
  const LOOK = new Set(["color", "fontSize", "fontFamily", "padding", "background", "border", "cornerRadius"]);
  const fields = all.filter((n) => n.type === "textField").map((n) => Object.fromEntries(Object.entries(n.props as JsonObject).filter(([k]) => !LOOK.has(k))));
  // 素の欄（両 OS とも枠も地も無い）に、ページが描いた地の色・枠線・角丸・余白・文字の見た目を写す。
  const first = all.find((n) => n.type === "textField")!.props as JsonObject;
  assert.deepEqual(
    { background: first.background, border: first.border, cornerRadius: first.cornerRadius, padding: first.padding, color: first.color, fontSize: first.fontSize },
    { background: "#FFFFFF", border: { color: "#44507A" }, cornerRadius: 6, padding: 9, color: "#000000", fontSize: 13.33 },
  );
  assert.deepEqual(fields, [
    { bind: "form.name", placeholder: "お名前", contentType: "name", width: "fill" },
    { bind: "form.mail", placeholder: "メールアドレス", keyboard: "email", width: "fill" },
    { bind: "form.city", width: "fill" },
    // 知らない type はブラウザと同じく文字の欄。disabled は写す。
    { bind: "form.other", disabled: true, width: "fill" },
    { bind: "form.note", placeholder: "ひとこと", minRows: 3, maxRows: 3, width: "fill" },
  ]);
  const messages = warnings.map((w) => w.message).join("\n");
  // チェックボックスは toggle の checkbox にする（html-checkbox.test.ts）。
  assert.deepEqual(all.filter((n) => n.type === "toggle").map((n) => n.props), [{ bind: "form.kids", variant: "checkbox", label: "子ども連れ", color: "#E6E9F5", fontSize: 16, fontFamily: "serif" }]);
  for (const pattern of [/type="date".*datePicker/, /readonly/, /日本語の斜体/]) assert.match(messages, pattern);
  // 全角の空白は残し、受け継がない下線（a の中の b）・一部だけの下線・印（mark）も部分にする。
  const mix = all.find((n) => JSON.stringify((n.props as JsonObject | undefined)?.spans ?? "").includes("東京"))!;
  assert.deepEqual((mix.props as JsonObject).spans, [
    { text: "東京　大阪の" },
    { text: "下線", textDecoration: "underline" },
    { text: "と" },
    { text: "印", color: "#000000", backgroundColor: "#FFFF00" },
    { text: "、" },
    { text: "太字のリンク", fontWeight: 700, color: "#0000EE", textDecoration: "underline", link: "https://example.com/x" },
  ]);
  // white-space: pre-line の改行は改行の部分にする。
  const lines = all.find((n) => JSON.stringify((n.props as JsonObject | undefined)?.spans ?? "").includes("一行目"))!;
  assert.deepEqual(((lines.props as JsonObject).spans as JsonObject[]).map((sp) => sp.text), ["一行目", "\n", "二行目", "　全角の空白"]);
  // 文の中の斜体・改行・リンク。
  const faq = all.find((n) => JSON.stringify((n.props as JsonObject | undefined)?.spans ?? "").includes("faq"))!;
  assert.deepEqual(((faq.props as JsonObject).spans as JsonObject[]).map((sp) => sp.text), ["暖かい服と、手元を照らす", "赤い", "ライト。", "\n", "詳しくは", "よくある質問", "へ。"]);
});

test("spans: 同じ見た目の隣はつなぎ、開けないリンクは押せない文字にして知らせる、上限 1000 を超えたら文全体の見た目", () => {
  const run = (text: string, extra: Partial<SnapshotRun> = {}): SnapshotRun => ({ text, fontWeight: "400", color: "rgb(0, 0, 0)", fontStyle: "normal", fontSize: "16px", decoration: "none", ...extra });
  const para = (runs: SnapshotRun[]): SnapshotBox => box({ kind: "text", tag: "p", name: "p", text: runs.map((r) => r.text).join(""), mixed: true, runs, height: 20, style: { color: "rgb(0, 0, 0)", "font-size": "16px" } });
  const merged = htmlToDocument(box({ tag: "body", name: "body", children: [para([run("か\u3099"), run("❤️"), run("${x}", { fontWeight: "700" }), run("開く", { href: "javascript:void(0)" }), run("a$"), run("{y}")])] }));
  const text = nodes(merged.document).find((n) => n.type === "text")!;
  // つないでから ${ を文字にする（"a$" と "{y}" をつないでも式にならない）。
  assert.deepEqual((text.props as JsonObject).spans, [{ text: "か\u3099❤️" }, { text: "$${x}", fontWeight: 700 }, { text: "開くa$${y}" }]);
  assert.equal(text.onLink, undefined);
  assert.ok(merged.warnings.some((w) => w.message.includes("javascript:void(0)")));
  assert.deepEqual(validate(merged.document), []);
  // 見た目が交互に変わる 1000 個はそのまま、1001 個は spans にしない。
  const alternating = (n: number): SnapshotRun[] => Array.from({ length: n }, (_, i) => run("字", i % 2 === 0 ? {} : { fontWeight: "700" }));
  const atCap = htmlToDocument(box({ tag: "body", name: "body", children: [para(alternating(1000))] }));
  assert.equal(((nodes(atCap.document).find((n) => n.type === "text")!.props as JsonObject).spans as unknown[]).length, 1000);
  assert.deepEqual(validate(atCap.document), []);
  const over = htmlToDocument(box({ tag: "body", name: "body", children: [para(alternating(1001))] }));
  const plain = nodes(over.document).find((n) => n.type === "text")!;
  assert.equal((plain.props as JsonObject).spans, undefined);
  assert.equal(typeof (plain.props as JsonObject).text, "string");
  assert.ok(over.warnings.some((w) => w.message.includes("1000")));
});

test("入力欄: 名前の無い欄・同じ名前の欄も重ならない bind にし、password は secure、maxlength は 10000 まで", () => {
  const input = (field: Record<string, string>, y: number): SnapshotBox => box({ tag: "input", name: "input", field, y, height: 30 });
  const { document } = htmlToDocument(box({ tag: "body", name: "body", height: 300, children: [
    input({ type: "text" }, 0), input({ type: "text" }, 40), input({ type: "password", name: "pw", maxlength: "99999" }, 80), input({ type: "text", name: "pw" }, 120), input({ type: "text", name: "a.b" }, 160),
  ] }));
  const fields = nodes(document).filter((n) => n.type === "textField").map((n) => n.props as JsonObject);
  assert.deepEqual(fields.map((f) => f.bind), ["form.field", "form.field2", "form.pw", "form.pw2", "form.a_b"]);
  assert.equal(fields[2]!.secure, true);
  assert.equal(fields[2]!.maxLength, 10000);
  assert.deepEqual(validate(document), []);
});

test("重ねて置いた要素: absolute は枠の上に寄せて重ね、fixed は画面のスクロールの外に重ねる", () => {
  const sale = htmlToDocument(snapshot("sale"));
  assert.deepEqual(validate(sale.document), []);
  const badge = nodes(sale.document).find((n) => n.type === "stack" && (n.props as JsonObject | undefined)?.alignment === "topEnd")!;
  assert.deepEqual(badge.props, { width: "fill", height: 175, alignment: "topEnd", padding: { end: 9, top: 9 } });
  assert.ok(JSON.stringify(badge).includes("NEW"));
  const app = htmlToDocument(snapshot("app"));
  assert.deepEqual(validate(app.document), []);
  const body = app.document.body as JsonObject;
  assert.equal(body.type, "stack");
  assert.deepEqual(body.props, { width: "fill", height: "fill" });
  const [scroll, layer] = body.children as JsonObject[];
  assert.equal(scroll!.type, "scroll");
  assert.deepEqual(layer!.props, { width: "fill", height: "fill", alignment: "bottomEnd", padding: { end: 16, bottom: 16 } });
  // グラデーションの背景は background の linear・radial に写す。
  assert.ok(JSON.stringify(app.document).includes('"linear":{"colors":["#EEF3FF","#FFFFFF"]}'));
  assert.ok(JSON.stringify(sale.document).includes('"radial":{"colors":["#F4F1EC","#E8DCCB"],"stops":[0,0.8],"center":{"x":0,"y":0},"radius":1.41}'));
});

test("body 直下の absolute はスクロールの中身に重ね（一緒にスクロールする）、幅が中身なりの枠の層は枠の幅にする", () => {
  const text = (t: string, x: number, y: number, width: number): SnapshotBox => box({ kind: "text", tag: "span", name: "span", text: t, x, y, width, height: 20 });
  const pinned = box({ tag: "div", name: "div.pin", x: 300, y: 1500, width: 60, height: 30, style: { position: "absolute" }, children: [text("印", 300, 1505, 20)] });
  const chip = box({ tag: "span", name: "span.chip", x: 0, y: 0, width: 80, height: 30, style: { position: "relative" }, children: [text("チップ", 0, 5, 60), box({ tag: "b", name: "b.dot", kind: "text", text: "●", x: 70, y: 0, width: 10, height: 10, style: { position: "absolute" } })] });
  const row = box({ tag: "div", name: "div.row", width: 390, height: 30, style: { display: "flex" }, children: [chip, text("ほか", 90, 5, 40)] });
  const { document } = htmlToDocument(box({ tag: "body", name: "body", height: 2000, viewportWidth: 390, viewportHeight: 844, children: [row, pinned] }));
  assert.deepEqual(validate(document), []);
  const body = document.body as JsonObject;
  assert.equal(body.type, "scroll");
  const inner = (body.children as JsonObject[])[0]!;
  assert.equal(inner.type, "stack");
  const layer = (inner.children as JsonObject[])[1]!;
  assert.deepEqual(layer.props, { width: "fill", height: 2000, alignment: "bottomEnd", padding: { end: 30, bottom: 470 } });
  const dot = nodes(document).find((n) => n.type === "stack" && (n.props as JsonObject | undefined)?.alignment === "topEnd")!;
  // 層は枠いっぱいに重ね、枠（中身の文字 60 より広く描いたチップ）は描いた幅 80 に決める。
  assert.equal((dot.props as JsonObject).width, "fill");
  const frame = nodes(document).find((n) => n.type === "stack" && (n.children as JsonObject[] | undefined)?.includes(dot))!;
  assert.equal((frame.props as JsonObject).width, 80);
});
