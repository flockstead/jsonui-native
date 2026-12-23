// 文字も子も無い要素が疑似要素・mask で見せるアイコン（ヘッダーのメニュー・検索・カート）を画像にする。
// test/html/pseudo-icon.html を Chromium で描いた結果（pseudo-icon.snapshot.json。描き直しは scripts/html-snapshots.ts）で確かめる。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";
import { iconBox, tintedSrc } from "../src/html-pseudo-icon.ts";

const snapshot = JSON.parse(readFileSync(join(import.meta.dirname, "html", "pseudo-icon.snapshot.json"), "utf8")) as SnapshotBox;
const find = (box: SnapshotBox, name: string): SnapshotBox | undefined => (box.name === name ? box : box.children.map((c) => find(c, name)).find((b) => b !== undefined));
type Out = { type?: string; props?: Record<string, unknown>; children?: Out[] };
const images = (node: Out): Out[] => [...(node.type === "image" ? [node] : []), ...(node.children ?? []).flatMap(images)];

test("読み取り: mask の絵と塗る色、疑似要素の背景の絵を icon にし、読み込んでいない書体の字・何も見せない箱には付けない", () => {
  assert.equal(find(snapshot, "a.mask")?.icon?.tint, "rgb(200, 0, 0)");
  assert.match(find(snapshot, "a.mask")?.icon?.src ?? "", /^data:image\/svg\+xml/);
  assert.match(find(snapshot, "i.bg")?.icon?.src ?? "", /^data:image\/gif/);
  assert.equal(find(snapshot, "i.glyph")?.icon, undefined);
  assert.equal(find(snapshot, "span.blank")?.icon, undefined);
});

test("取り込み: icon の箱は同じ大きさの image（fit）になり、mask の SVG は塗る色で描く", () => {
  const { document } = htmlToDocument(snapshot);
  const found = images(document.body as unknown as Out);
  assert.equal(found.length, 4); // メニュー・背景の絵・小さなボタンの中の絵・カート
  const urls = found.map((n) => String(n.props?.url));
  assert.ok(urls.some((u) => decodeURIComponent(u).includes("fill='rgb(200, 0, 0)'")), urls.join("\n"));
  assert.ok(urls.some((u) => u.startsWith("data:image/gif")));
  assert.ok(found.slice(0, 2).every((n) => n.props?.contentMode === "fit"));
});

test("取り込み: 箱より小さく描いたアイコンは、箱の大きさの真ん中寄せの枠の中に絵の大きさで置く", () => {
  const icon = find(snapshot, "button.small")?.icon;
  assert.deepEqual([icon?.width, icon?.height], [20, 20]);
  const { document } = htmlToDocument(snapshot);
  const row = (document.body as unknown as Out).children?.[0]?.children?.[0];
  const holder = row?.children?.find((c) => c.children?.[0]?.type === "image");
  assert.equal(holder?.props?.width, 44);
  assert.equal(holder?.props?.alignment, "center");
  assert.deepEqual([holder?.children?.[0]?.props?.width, holder?.children?.[0]?.props?.height], [20, 20]);
  assert.ok(decodeURIComponent(String(holder?.children?.[0]?.props?.url)).includes("rgb(0, 0, 200)"));
});

test("tintedSrc: none の塗りは残し、style の塗りも書き換え、塗りの無い根に色を付ける。外の URL・透明は書き換えない", () => {
  const svg = (s: string): string => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(s)}`;
  const out = (s: string): string => decodeURIComponent(tintedSrc(svg(s), "rgb(1, 2, 3)").split(",").slice(1).join(","));
  assert.equal(out(`<svg><path fill="none" stroke="#000"/></svg>`), `<svg fill="rgb(1, 2, 3)"><path fill="none" stroke="rgb(1, 2, 3)"/></svg>`);
  assert.equal(out(`<svg fill="red"><path style="fill:#000;stroke:none"/></svg>`), `<svg fill="rgb(1, 2, 3)"><path style="fill:rgb(1, 2, 3);stroke:none"/></svg>`);
  assert.equal(decodeURIComponent(tintedSrc(`data:image/svg+xml;base64,${btoa("<svg/>")}`, "red").split(",")[1] ?? ""), `<svg fill="red"/>`);
  assert.equal(tintedSrc("https://example.com/a.svg", "red"), "https://example.com/a.svg");
  assert.equal(tintedSrc(svg("<svg/>"), "rgba(0, 0, 0, 0)"), svg("<svg/>"));
});

test("iconBox: 子か文字があれば画像にしない", () => {
  const base = find(snapshot, "i.bg");
  assert.ok(base !== undefined);
  assert.ok(iconBox(base) !== undefined);
  assert.equal(iconBox({ ...base, text: "a" }), undefined);
  assert.equal(iconBox({ ...base, children: [base] }), undefined);
});

test("読み取り・取り込み: 位置指定の要素の疑似要素の単色の棒（ハンバーガー）を子の形にし、はみ出す分まで包む", () => {
  const burger = find(snapshot, "span.burger-inner");
  assert.ok(burger !== undefined);
  assert.equal(burger.style["background-color"], undefined);
  assert.deepEqual(burger.children.map((c) => [c.name, c.y - burger.y, c.height]), [
    ["span.burger-inner::self", 6, 2],
    ["span.burger-inner::before", 0, 2],
    ["span.burger-inner::after", 12, 2],
  ]);
  assert.equal(burger.height, 14);
  const { document } = htmlToDocument(snapshot);
  const bars = JSON.stringify(document.body).match(/"height":2,"background":"#000000"/g) ?? [];
  assert.equal(bars.length, 3);
});

test("読み取り: 子を持つ要素（開閉の見出し）の疑似要素の小さな棒も子の形にし、translate の分だけ動かす", () => {
  const head = find(snapshot, "summary");
  assert.ok(head !== undefined);
  const marks = head.children.filter((c) => c.name.includes("::"));
  assert.deepEqual(marks.map((c) => [c.name, Math.round(c.x + c.width - (head.x + head.width)), c.y - head.y, c.width, c.height]), [
    ["summary::before", 0, 28, 12, 2],
    ["summary::after", -5, 23, 2, 12],
  ]);
  // ::before は文字の前、::after は後ろ。
  assert.equal(head.children[0]!.name, "summary::before");
  assert.equal(head.children.at(-1)!.name, "summary::after");
});

test("読み取り: 読み上げだけの文字しか持たないリンクの疑似要素の絵（ヘッダーのカート）を icon にする", () => {
  const cart = find(snapshot, "a.cart");
  assert.ok(cart !== undefined);
  assert.ok(cart.icon?.src.startsWith("data:image/svg+xml"));
  assert.equal(cart.icon?.tint, "rgb(255, 255, 255)");
});
