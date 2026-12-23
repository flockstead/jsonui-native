// 実在の LP を取り込んで端末で崩れた所（#703）を、架空の箱で確かめる。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";
import type { Json, JsonObject } from "../src/json.ts";
import { createValidator } from "../src/validate.ts";

const repo = join(import.meta.dirname, "..", "..", "..");
const validate = createValidator(JSON.parse(readFileSync(join(repo, "schema", "jsonui.schema.json"), "utf8")) as Json);
const box = (partial: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 390, height: 100, style: {}, children: [], ...partial });
const text = (t: string, x: number, y: number, width: number, extra: Partial<SnapshotBox> = {}): SnapshotBox =>
  box({ kind: "text", tag: "span", name: "span", text: t, x, y, width, height: 20, style: { "font-size": "16px" }, ...extra });
const body = (children: SnapshotBox[]): SnapshotBox => box({ tag: "body", name: "body", height: 800, viewportWidth: 390, viewportHeight: 800, children });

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
const props = (n: JsonObject | undefined): JsonObject => (n?.props ?? {}) as JsonObject;
const textNode = (doc: JsonObject, t: string): JsonObject | undefined => nodes(doc).find((n) => n.type === "text" && props(n).text === t);

const GOLD = "linear-gradient(90deg, rgb(236, 208, 142) 0%, rgb(216, 178, 101) 50%, rgb(211, 172, 95) 100%)";

test("文字の形に切り抜いたグラデーション（background-clip: text）は、中身の無い色の板にせず、真ん中の色の文字にする", () => {
  // 金色の「50」: 背景のグラデーションを文字の形に切り抜き、文字そのものは透明。
  const fifty = text("50", 20, 0, 120, { height: 150, style: { "font-size": "200px", color: "rgba(0, 0, 0, 0)" } });
  const plate = box({ name: "div.num", x: 20, width: 120, height: 150, style: { "background-image": GOLD, "background-clip": "text" }, children: [fifty] });
  // 文字の要素が自分で切り抜くものと、-webkit-text-fill-color で透明にするもの。
  const off = text("%OFF", 150, 0, 80, { height: 40, style: { "font-size": "32px", color: "rgb(255, 255, 255)", "-webkit-text-fill-color": "rgba(0, 0, 0, 0)", "background-image": GOLD, "background-clip": "text" } });
  const hero = box({ name: "div.hero", height: 150, style: { display: "flex" }, children: [plate, off] });
  const { document, warnings } = htmlToDocument(body([hero]));
  assert.deepEqual(validate(document), []);
  assert.equal(props(textNode(document, "50")).color, "#D8B265");
  assert.equal(props(textNode(document, "%OFF")).color, "#D8B265");
  // 色の板（グラデーションの背景）は残さない。
  assert.ok(!JSON.stringify(document).includes('"linear"'), JSON.stringify(document));
  assert.ok(warnings.some((w) => w.message.includes("background-clip")));
});

test("横並びの中の、孫より深い幅いっぱいの文字を持つ枠は、中身より広く描いていれば描いた幅に決める（隣の見出しを縦に潰さない）", () => {
  // [認証の枠（中身に合わせる）: 画像・説明・（中身に合わせる枠の中の）幅いっぱいのリンク] [見出しと横に流れる賞の帯]
  const link = box({ name: "div.link", x: 41, y: 120, width: 100, height: 20, children: [text("認証とは？", 41, 120, 100, { tag: "p", name: "p" })] });
  const inner = box({ name: "div.more", x: 41, y: 110, width: 100, height: 40, style: { "padding-top": "10px" }, children: [link] });
  const badge = box({ name: "div.badge", x: 16, y: 0, width: 150, height: 150, style: { "padding-left": "13px", "padding-right": "13px" }, children: [box({ tag: "img", name: "img", x: 51, y: 0, width: 80, height: 60, src: "https://example.com/mark.png" }), text("初めて取得", 41, 70, 100), inner] });
  const heading = text("毎朝の焼きたて", 174, 0, 200, { tag: "p", name: "p", style: { "font-size": "14px" } });
  const strip = box({ name: "div.awards", x: 174, y: 30, width: 200, height: 100, style: { display: "flex", "overflow-x": "auto" }, children: [0, 1, 2].map((i) => box({ tag: "img", name: "img", x: 174 + i * 110, y: 30, width: 100, height: 100, src: `https://example.com/award${i}.png` })) });
  const awards = box({ name: "div.awards-box", x: 174, y: 0, width: 200, height: 130, children: [heading, strip] });
  const row = box({ name: "div.row", height: 150, style: { display: "flex", "column-gap": "8px", "padding-left": "16px", "padding-right": "16px" }, children: [badge, awards] });
  const { document } = htmlToDocument(body([row]));
  assert.deepEqual(validate(document), []);
  const outer = nodes(document).find((n) => n.type === "row" && JSON.stringify(n).includes("mark.png") && JSON.stringify(n).includes("毎朝の焼き"));
  const cells = (outer?.children ?? []) as JsonObject[];
  const first = cells.find((c) => JSON.stringify(c).includes("mark.png"));
  // 認証の枠は中身（100）より広い 150 に描いてあるので、描いた幅に決める。隣の賞の枠が残りを取る。
  assert.equal(props(first).width, 150, JSON.stringify(outer));
  assert.equal(props(cells.find((c) => JSON.stringify(c).includes("毎朝の焼き"))).width, "fill", JSON.stringify(outer));
});

test("折り返さない横並びでも、描いた位置で上下に分かれた子は縦に積む（金額を隣の文字で押し縮めて折り返さない）", () => {
  // 見出し「新規入会で」は横並びの最後の子だが、描いた位置は金額の上（負の margin などで動かしたもの）。
  const amount = box({ name: "div.amount", x: 16, y: 40, width: 358, height: 72, style: { display: "flex", "column-gap": "8px" }, children: [text("2,000", 16, 40, 180, { height: 72, style: { "font-size": "72px" } }), text("円OFF", 204, 40, 100, { height: 40, style: { "font-size": "28px" } })] });
  const lead = text("新規入会で", 200, 0, 174, { height: 20, style: { "font-size": "14px" } });
  const wrap = box({ name: "div.price", height: 120, style: { display: "flex", "padding-left": "16px", "padding-right": "16px" }, children: [amount, lead] });
  const { document } = htmlToDocument(body([wrap]));
  assert.deepEqual(validate(document), []);
  const parent = nodes(document).find((n) => ((n.children ?? []) as JsonObject[]).some((c) => props(c).text === "新規入会で"));
  assert.equal(parent?.type, "column", JSON.stringify(parent));
  // 上に描いた見出しが先。
  assert.equal(props(((parent?.children ?? []) as JsonObject[])[0]).text, "新規入会で");
});
