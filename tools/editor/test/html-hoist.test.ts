// absolute の要素を包含ブロックへ移す前処理（html-hoist.ts）のテスト（#790）。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { hoistAbsolutes } from "../src/html-hoist.ts";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";
import type { JsonObject } from "../src/json.ts";

const box = (partial: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 390, height: 100, style: {}, children: [], ...partial });
const names = (b: SnapshotBox): string[] => b.children.map((c) => c.name);

// ヒーロー：position: relative の枠の中に、0×0 の包み（static）に入れた absolute の動画と、文字の枠。
const video = box({ tag: "video", name: "video", x: 0, y: 0, width: 390, height: 400, style: { position: "absolute" }, src: "https://example.com/hero.mp4" } as Partial<SnapshotBox>);
const wrap = box({ name: "div.media", x: 0, y: 400, width: 0, height: 0, children: [box({ name: "div.inner", x: 0, y: 0, width: 390, height: 400, style: { position: "absolute" }, children: [video] })] });
const copy = box({ name: "div.content", x: 0, y: 300, width: 390, height: 100, children: [box({ tag: "h2", name: "h2", kind: "text", x: 16, y: 320, width: 200, height: 30, text: "見出し", style: { color: "rgb(255, 255, 255)" } } as Partial<SnapshotBox>)] });
const hero = box({ name: "div.hero", height: 400, style: { position: "relative", "background-color": "rgb(255, 255, 255)" }, children: [wrap, copy] });
const body = box({ tag: "body", name: "body", height: 800, viewportWidth: 390, viewportHeight: 800, children: [hero] } as Partial<SnapshotBox>);

test("static の 0×0 の包みからはみ出す absolute は、近い position 付きの祖先の子に移し、枝の頭にあれば枝のすぐ前に置く", () => {
  const out = hoistAbsolutes(body);
  assert.deepEqual(names(out.children[0]!), ["div.inner", "div.media", "div.content"]);
  assert.deepEqual(names(out.children[0]!.children[1]!), []);
  // 入力は変えない。
  assert.deepEqual(names(hero), ["div.media", "div.content"]);
  assert.equal(wrap.children.length, 1);
});

test("static の枠に収まる absolute・position 付きの枠の中の absolute・absolute の無い木は、そのまま（同じオブジェクト）", () => {
  const fits = box({ name: "div.static", height: 100, children: [box({ name: "span.badge", x: 10, y: 10, width: 20, height: 20, style: { position: "absolute" } })] });
  const positioned = box({ name: "div.rel", width: 20, height: 20, style: { position: "relative" }, children: [box({ name: "span.out", x: 0, y: 0, width: 50, height: 50, style: { position: "absolute" } })] });
  const plain = box({ name: "div.plain", children: [box({ name: "p" })] });
  const root = box({ tag: "body", name: "body", children: [fits, positioned, plain] });
  assert.equal(hoistAbsolutes(root), root);
  // transform のある枠も包含ブロック。
  const transformed = box({ name: "div.t", width: 20, height: 20, style: { transform: "matrix(1, 0, 0, 1, 0, 0)" }, children: [box({ name: "span.out", width: 50, height: 50, style: { position: "absolute" } })] });
  const root2 = box({ tag: "body", name: "body", children: [transformed] });
  assert.equal(hoistAbsolutes(root2), root2);
});

test("包含ブロックが無ければ、いちばん外（body）まで移す", () => {
  const deep = box({ name: "div.a", width: 0, height: 0, children: [box({ name: "div.b", width: 0, height: 0, children: [box({ name: "img.x", x: 0, y: 0, width: 100, height: 100, style: { position: "absolute" } })] })] });
  const root = box({ tag: "body", name: "body", children: [deep, box({ name: "p" })] });
  assert.deepEqual(names(hoistAbsolutes(root)), ["img.x", "div.a", "p"]);
});

test("取り込み：ヒーローの動画が文字と同じ重ねる枠に入り、文字の後ろに重なる", () => {
  const { document } = htmlToDocument(body);
  const stacks: JsonObject[] = [];
  const walk = (v: unknown): void => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v !== null && typeof v === "object") {
      const o = v as JsonObject;
      if (o.type === "stack") stacks.push(o);
      Object.values(o).forEach(walk);
    }
  };
  walk(document.body);
  const holder = stacks.find((s) => JSON.stringify(s).includes("hero.mp4") && JSON.stringify(s).includes("見出し"));
  assert.ok(holder !== undefined, JSON.stringify(document.body));
  // 動画は 0×0 の枠の中に残らない。
  assert.ok(!stacks.some((s) => (s.props as JsonObject | undefined)?.width === 0 && JSON.stringify(s).includes("hero.mp4")));
});

// ヒーロー：切り取る relative の枠の中の static の包み（左右に余白）に、はみ出す写真の層・relative の文字の枠・押せる範囲の a。
const photo = box({ name: "div.photo", x: 0, y: 0, width: 390, height: 520, style: { position: "absolute", "background-color": "rgb(200, 80, 60)" } });
const words = box({ name: "div.words", x: 16, y: 0, width: 358, height: 520, style: { position: "relative", display: "flex" }, children: [box({ tag: "h1", name: "h1", kind: "text", x: 33, y: 200, width: 324, height: 53, text: "冬のセール", style: { color: "rgb(255, 255, 255)" } } as Partial<SnapshotBox>)] });
const cover = box({ tag: "a", name: "a.cover", x: 0, y: 0, width: 390, height: 520, style: { position: "absolute" }, href: "https://example.com/sale" } as Partial<SnapshotBox>);
const inset = box({ name: "div.inset", x: 16, y: 0, width: 358, height: 520, children: [photo, words, cover] });
const section = box({ tag: "section", name: "section", height: 520, style: { position: "relative", "overflow-x": "hidden", "overflow-y": "hidden" }, children: [inset] });
const page = box({ tag: "body", name: "body", height: 800, viewportWidth: 390, viewportHeight: 800, children: [section] } as Partial<SnapshotBox>);

test("流れの子より前に書いた absolute は枝のすぐ前、後に書いた absolute は枝のすぐ後ろに上げる", () => {
  const out = hoistAbsolutes(page);
  assert.deepEqual(names(out.children[0]!), ["div.photo", "div.inset", "a.cover"]);
  assert.deepEqual(names(out.children[0]!.children[1]!), ["div.words"]);
});

test("取り込み：包みの外へ上げた写真の層は、relative の文字の枠の後ろに敷く", () => {
  const { document } = htmlToDocument(page);
  const text = JSON.stringify(document);
  // 写真（地の色の箱）が文字より先（後ろ）に描かれる。
  assert.ok(text.indexOf("#C8503C") >= 0 && text.indexOf("#C8503C") < text.indexOf("冬のセール"), text);
});

// 上の形の前に、はみ出さない 0×0 の absolute の包み（狭い画面では使わない広い画面向けの写真）がある形（#790）。
const unused = box({ name: "div.wide-photo", x: 0, y: 0, width: 0, height: 0, style: { position: "absolute" } });
const insetWide = box({ ...inset, children: [unused, photo, words, cover] });
const pageWide = box({ ...page, children: [box({ ...section, children: [insetWide] })] });

test("残した absolute の子（0×0 の包み）は流れの子に数えず、その後ろの写真の層も枝のすぐ前に上げる", () => {
  const out = hoistAbsolutes(pageWide);
  assert.deepEqual(names(out.children[0]!), ["div.photo", "div.inset", "a.cover"]);
  assert.deepEqual(names(out.children[0]!.children[1]!), ["div.wide-photo", "div.words"]);
  const text = JSON.stringify(htmlToDocument(pageWide).document);
  assert.ok(text.indexOf("#C8503C") >= 0 && text.indexOf("#C8503C") < text.indexOf("冬のセール"), text);
});

test("大きさのある absolute の子（バッジ）が先にあれば数え、後の写真の層は枝の後ろに上げる（CSS は書いた順に描く）", () => {
  const badge = box({ name: "span.badge", x: 20, y: 20, width: 40, height: 20, style: { position: "absolute" } });
  const withBadge = box({ ...page, children: [box({ ...section, children: [box({ ...inset, children: [badge, photo, words, cover] })] })] });
  assert.deepEqual(names(hoistAbsolutes(withBadge).children[0]!), ["div.inset", "div.photo", "a.cover"]);
});

// 流れの中の幅 0 の relative の枠（入力欄の横）から、left を負にして出した送信のボタン。CSS では枠が包含ブロックだが、取り込みは
// 幅 0 の層に重ね、ボタンの文字が 1 字ずつ縦に折れていた。test/html/signup-form.html を Chromium で描いた結果で確かめる。
const signup = JSON.parse(readFileSync(join(import.meta.dirname, "html", "signup-form.snapshot.json"), "utf8")) as SnapshotBox;

test("流れの中の幅か高さが 0 の position 付きの枠からはみ出す absolute は、外の包含ブロックへ移す", () => {
  const slot = box({ name: "div.slot", x: 374, y: 0, width: 0, height: 36, style: { position: "relative", display: "flex" }, children: [box({ tag: "button", name: "button", x: 298, y: 4, width: 72, height: 28, style: { position: "absolute" } })] });
  const line = box({ name: "div.line", height: 36, style: { position: "relative", display: "flex" }, children: [box({ tag: "input", name: "input", width: 358, height: 36 }), slot] });
  assert.deepEqual(names(hoistAbsolutes(box({ tag: "body", name: "body", children: [line] })).children[0]!), ["input", "button", "div.slot"]);
  // 高さ 0 の枠も同じ。
  const flat = box({ ...slot, width: 40, height: 0 });
  assert.deepEqual(names(hoistAbsolutes(box({ tag: "body", name: "body", children: [box({ ...line, children: [flat] })] })).children[0]!), ["button", "div.slot"]);
  // はみ出しを切る枠（子は描かれない）・absolute の枠（html-zero-box.ts が広げる）・大きさのある枠は、そのまま。
  for (const keep of [box({ ...slot, style: { ...slot.style, "overflow-x": "hidden", "overflow-y": "hidden" } }), box({ ...slot, style: { position: "absolute" } }), box({ ...slot, x: 290, width: 84 })]) {
    const root = box({ tag: "body", name: "body", children: [box({ ...line, children: [keep] })] });
    assert.equal(hoistAbsolutes(root), root);
  }
});

test("取り込み：幅 0 の枠から出した送信のボタンは、描いた幅のまま入力欄の行に重ねる", () => {
  const { document } = htmlToDocument(signup);
  const nodes: JsonObject[] = [];
  const walk = (v: unknown, path: JsonObject[]): void => {
    if (Array.isArray(v)) v.forEach((c) => walk(c, path));
    else if (v !== null && typeof v === "object") {
      const o = v as JsonObject;
      if (typeof o.type === "string") {
        if ((o.props as JsonObject | undefined)?.text === "登録する") nodes.push(...path, o);
        Object.values(o).forEach((c) => walk(c, [...path, o]));
      } else Object.values(o).forEach((c) => walk(c, path));
    }
  };
  walk(document.body, []);
  assert.ok(nodes.length > 0, JSON.stringify(document.body));
  // 文字の祖先に幅 0 の枠が無く、ボタンは描いた幅（72）で、行の右の辺から 4 の所に寄せる。
  assert.ok(!nodes.some((n) => (n.props as JsonObject | undefined)?.width === 0), JSON.stringify(document.body));
  const button = nodes.find((n) => n.type === "column" && (n.props as JsonObject).background === "#2D4A3E");
  assert.equal((button?.props as JsonObject).width, 72);
  const layer = nodes[nodes.indexOf(button!) - 1]!;
  assert.deepEqual(layer.props, { width: "fill", height: 36, alignment: "end", padding: { end: 4 } });
});
