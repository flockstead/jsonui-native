// 上下を切り取る枠（overflow-y: hidden・clip）の写し方。実在のページを一括で取り込んで、1 行ずつ縦に送るお知らせの帯の
// 隠れた行が全部縦に並び、40px の帯が 11 行の高い枠になっていたもの。
import assert from "node:assert/strict";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";

const box = (partial: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 390, height: 100, style: {}, children: [], ...partial });
const text = (t: string, y: number, style: Record<string, string> = {}): SnapshotBox => box({ kind: "text", tag: "span", name: "span", text: t, x: 20, y, width: 200, height: 20, style: { "font-size": "16px", ...style } });
const body = (children: SnapshotBox[]): SnapshotBox => box({ tag: "body", name: "body", height: 800, viewportWidth: 390, viewportHeight: 800, children });
const texts = (doc: unknown): string[] => [...JSON.stringify(doc).matchAll(/"text":"([^"]*)"/g)].map((m) => m[1]!);

/** 高さ 45 の帯の中で、5 行（1 行 40）の列を 2 行ぶん上へ送ったところ（3 行目が見えている）。行の高さが帯と違うので、縦に送る帯（pager にする。html-import-carousel）とはみなさない。 */
function ticker(overflowY: string | undefined, extra: Partial<SnapshotBox> = {}): SnapshotBox {
  const slides = [0, 1, 2, 3, 4].map((i) => box({ name: `div.slide-${i}`, y: 100 - 80 + i * 40, height: 40, children: [text(`お知らせ ${i}`, 100 - 80 + i * 40 + 10)] }));
  const track = box({ name: "div.track", y: 20, height: 200, children: slides });
  return box({ name: "div.ticker", y: 100, height: 45, style: overflowY === undefined ? {} : { "overflow-y": overflowY }, children: [track], ...extra });
}

test("上下を切り取る枠の外の子孫は取り込まず、知らせを 1 件出す", () => {
  for (const overflow of ["hidden", "clip"]) {
    const { document, warnings } = htmlToDocument(body([ticker(overflow), text("本文", 300)]));
    assert.deepEqual(texts(document), ["お知らせ 2", "本文"], overflow);
    assert.deepEqual(
      warnings.filter((w) => w.message.startsWith("枠の上下からはみ出して")).map((w) => w.path),
      ["body / div.ticker"],
    );
  }
});

test("切り取らない枠・送れる枠（scroll・auto・visible）は、窓の外の子も取り込む", () => {
  for (const overflow of [undefined, "visible", "scroll", "auto"]) {
    const { document } = htmlToDocument(body([ticker(overflow)]));
    assert.equal(texts(document).length, 5, String(overflow));
  }
});

test("窓の辺に少しでもかかる子は残す（辺に触れるだけの子は外）", () => {
  // 窓は y 100〜145。3 行目（100〜140）のほか、2 行目（60〜100）は辺に触れるだけ、12px 下へずらすと 2 行目の文字（82〜102）がかかるので残す。
  const t = ticker("hidden");
  const track = t.children[0]!;
  const shift = (dy: number): SnapshotBox => ({ ...t, children: [{ ...track, children: track.children.map((s) => ({ ...s, y: s.y + dy, children: s.children.map((c) => ({ ...c, y: c.y + dy })) })) }] });
  assert.deepEqual(texts(htmlToDocument(body([shift(0)])).document), ["お知らせ 2"]);
  assert.deepEqual(texts(htmlToDocument(body([shift(12)])).document), ["お知らせ 1", "お知らせ 2"]);
});

test("absolute の子孫は切り取る枠で確かめない（外の箱に対して置くことがある）", () => {
  const badge = box({ name: "div.badge", y: 300, height: 20, width: 60, style: { position: "absolute" }, children: [text("バッジ", 300)] });
  const { document } = htmlToDocument(body([ticker("hidden", { children: [ticker("hidden").children[0]!, badge] })]));
  assert.ok(texts(document).includes("バッジ"));
});

// 左右を切り取る枠（overflow-x: hidden・clip）。検索ボタンの中で text-indent で左へ追い出した読み上げ用の文字が、
// 50px の正方形のボタンに 1 字ずつ縦に並び、ボタンが縦に伸びて下の画面がずれていたもの。
function searchButton(overflowX: string | undefined): SnapshotBox {
  const label = text("サイトを検索", 18, {});
  label.x = -2200;
  label.width = 96;
  const icon = box({ name: "svg", tag: "svg", x: 300, y: 12, width: 26, height: 26 });
  return box({ tag: "button", name: "button", x: 290, y: 0, width: 50, height: 50, style: { "background-color": "rgb(210, 226, 241)", ...(overflowX === undefined ? {} : { "overflow-x": overflowX }) }, children: [label, icon] });
}

test("左右を切り取る枠の外へ追い出した文字は取り込まず、知らせを 1 件出す", () => {
  for (const overflow of ["hidden", "clip"]) {
    const { document, warnings } = htmlToDocument(body([searchButton(overflow), text("本文", 300)]));
    assert.deepEqual(texts(document), ["本文"], overflow);
    assert.equal(warnings.filter((w) => w.message.startsWith("枠の左右からはみ出して")).length, 1, overflow);
  }
});

test("左右を切り取らない枠なら、外へ出た文字も取り込む（見えている物を落とさない）", () => {
  const { document, warnings } = htmlToDocument(body([searchButton(undefined), text("本文", 300)]));
  assert.ok(texts(document).includes("サイトを検索"));
  assert.equal(warnings.filter((w) => w.message.startsWith("枠の左右からはみ出して")).length, 0);
});

test("窓に一部でも掛かる子は残す（境目は EPSILON の内側）", () => {
  const button = searchButton("hidden");
  const label = button.children[0]!;
  label.x = 290 - 96 + 3; // 右端が窓の左端より 3px 内側
  const { document } = htmlToDocument(body([button]));
  assert.ok(texts(document).includes("サイトを検索"));
  label.x = 290 - 96 + 1; // 1px だけ掛かるのは丸めのゆらぎとみなす
  assert.ok(!texts(htmlToDocument(body([button])).document).includes("サイトを検索"));
});

test("左右を切り取る枠の外にある要素（横に送るスライドの見えていない札）は残す", () => {
  const card = (i: number): SnapshotBox => box({ name: `div.card-${i}`, x: 20 + i * 200, y: 0, width: 180, height: 80, children: [text(`商品 ${i}`, 30)] });
  const track = box({ name: "div.track", x: 20, y: 0, width: 800, height: 80, style: { display: "flex" }, children: [0, 1, 2, 3].map(card) });
  const slider = box({ name: "div.slider", x: 0, y: 0, width: 390, height: 80, style: { "overflow-x": "hidden" }, children: [track] });
  const names = texts(htmlToDocument(body([slider])).document);
  assert.ok(names.includes("商品 3"), names.join(","));
});

test("右へ追い出した文字・ブロックの間のじかの文字（#text）も落とす", () => {
  const right = searchButton("hidden");
  right.children[0]!.x = 340 + 1.5; // 窓（290〜340）の右の外
  assert.ok(!texts(htmlToDocument(body([right])).document).includes("サイトを検索"));
  const loose = searchButton("hidden");
  loose.children[0] = { ...loose.children[0]!, kind: "#text", tag: "#text", name: "#text" };
  assert.ok(!texts(htmlToDocument(body([loose])).document).includes("サイトを検索"));
});
