// CSS の背景の画像（background-image: url(…)）を、枠の後ろに敷く image の層にする（#838）。
// test/html/bg-photo.html を Chromium で描いた結果（bg-photo.snapshot.json。描き直しは scripts/html-snapshots.ts）で確かめる。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { backgroundPhoto } from "../src/html-background.ts";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";

type Node = { type: string; props?: Record<string, unknown>; children?: Node[] };
const snapshot = JSON.parse(readFileSync(join(import.meta.dirname, "html", "bg-photo.snapshot.json"), "utf8")) as SnapshotBox;
const result = htmlToDocument(snapshot);
const column = ((result.document.body as unknown as Node).children![0]!).children!;

test("写真の上に文字のある枠は、写真を後ろの層・上のグラデーションを枠の背景にする", () => {
  const hero = column[0]!;
  assert.equal(hero.type, "stack");
  const [photo, flow] = hero.children!;
  assert.deepEqual(photo!.children![0], { type: "image", props: { url: "https://example.com/shop/img/hero.jpg", contentMode: "fill", height: 240, width: "fill" } });
  assert.deepEqual(flow!.props!.background, { linear: { colors: ["#00000066", "#00000066"] } });
  assert.deepEqual(flow!.children!.map((c) => c.props!.text), ["春の新作", "白い文字は写真の上に乗る"]);
});

test("子の無い枠の写真（サムネイル）は、角丸ごと image にする", () => {
  assert.deepEqual(column[1], { type: "image", props: { url: "https://cdn.example.com/t.jpg", contentMode: "fill", width: 58, height: 58, cornerRadius: 8 } });
});

test("contain は全体を入れ、下の地の色は写真の後ろの層にする（枠の塗りは外す）", () => {
  const logo = column[2]!;
  const [color, photo, flow] = logo.children!;
  assert.equal(color!.children![0]!.props!.background, "#F0E0D0");
  assert.equal(photo!.children![0]!.props!.contentMode, "fit");
  assert.equal(flow!.props!.background, undefined);
});

test("背景の写真のあるリンクの文字（ボタン・カード）も、写真を後ろに敷いて押せるままにする", () => {
  const card = column[5]!;
  assert.equal(card.type, "stack");
  assert.equal(card.children![0]!.children![0]!.props!.url, "https://example.com/shop/img/card.jpg");
  assert.equal(card.children![1]!.children![0]!.props!.text, "写真の上のリンク");
  assert.deepEqual((card as { onTap?: unknown }).onTap, { type: "openURL", url: "https://example.com/shop/new" });
});

test("大きさを px で決めた画像・何枚も重ねた画像は飛ばして知らせる", () => {
  assert.deepEqual(
    result.warnings.map((w) => w.path),
    ["body / div.icon", "body / div.two"],
  );
  assert.match(result.warnings[0]!.message, /30px 810px/);
});

test("背景の層を読む: 大きさ・層の順・URL の書き方", () => {
  assert.equal(backgroundPhoto("linear-gradient(red, blue)", undefined), null);
  assert.equal(backgroundPhoto("none", undefined), null);
  assert.deepEqual(backgroundPhoto('url("a b.jpg")', "cover"), { ok: true, value: { url: "a b.jpg", contentMode: "fill" } });
  assert.deepEqual(backgroundPhoto("url('写真.jpg')", "100% 100%"), { ok: true, value: { url: "写真.jpg", contentMode: "fill" } });
  assert.deepEqual(backgroundPhoto("url(x.png)", "contain"), { ok: true, value: { url: "x.png", contentMode: "fit" } });
  assert.deepEqual(backgroundPhoto('url("x\\"y.png")', "cover"), { ok: true, value: { url: 'x"y.png', contentMode: "fill" } });
  // 層ごとの大きさ（足りなければ頭から繰り返す）。
  assert.deepEqual(backgroundPhoto('linear-gradient(red, blue), url("p.jpg")', "auto, cover"), { ok: true, value: { url: "p.jpg", contentMode: "fill", gradient: "linear-gradient(red, blue)" } });
  assert.deepEqual(backgroundPhoto('linear-gradient(red, blue), url("p.jpg")', "cover"), { ok: true, value: { url: "p.jpg", contentMode: "fill", gradient: "linear-gradient(red, blue)" } });
  assert.equal(backgroundPhoto('url("p.jpg")', undefined)?.ok, false);
  assert.equal(backgroundPhoto('url("p.jpg")', "auto")?.ok, false);
  assert.equal(backgroundPhoto('url("p.jpg")', "100%")?.ok, false);
  assert.equal(backgroundPhoto('url("p.jpg"), linear-gradient(red, blue)', "cover")?.ok, false);
  assert.equal(backgroundPhoto('linear-gradient(red, blue), linear-gradient(red, blue), url("p.jpg")', "cover")?.ok, false);
  assert.equal(backgroundPhoto('url("")', "cover")?.ok, false);
});
