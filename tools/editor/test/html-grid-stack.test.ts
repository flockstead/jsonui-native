// grid の同じセルに重ねた子（html-grid-stack.ts）。実在のページを一括で取り込んで、1 つのセルの grid に写真の枠と文字の枠を
// 同じ grid-area で重ねたヒーローの帯が、縦に積まれて白い見出しが白地に消え、帯の高さも倍になっていたもの。
import assert from "node:assert/strict";
import { test } from "node:test";
import { overlapRatio, stackGridCells } from "../src/html-grid-stack.ts";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";
import type { JsonObject } from "../src/json.ts";

const box = (partial: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 390, height: 100, style: { display: "block" }, children: [], ...partial });
const body = (children: SnapshotBox[]): SnapshotBox => box({ tag: "body", name: "body", height: 900, viewportWidth: 390, viewportHeight: 800, children });

/** 写真の枠と文字の枠を同じセルに重ねたヒーロー。 */
function hero(display = "grid"): SnapshotBox {
  const photo = box({ name: "div.photo", x: 0, y: 0, width: 390, height: 684, style: { display: "block", "background-color": "rgb(20, 30, 60)" } });
  const title = box({ tag: "p", name: "p", kind: "text", text: "見出し", x: 20, y: 300, width: 350, height: 60, style: { display: "block", "font-size": "48px", color: "rgb(255, 255, 255)" } });
  const copy = box({ name: "div.copy", x: 0, y: 0, width: 390, height: 684, style: { display: "flex", "align-items": "center" }, children: [title] });
  return box({ name: "div.hero", x: 0, y: 0, width: 390, height: 684, style: { display, position: "relative" }, children: [photo, copy] });
}

test("overlapRatio: 小さい方の箱に対する重なりの割合", () => {
  assert.equal(overlapRatio(box({ width: 100, height: 100 }), box({ x: 50, width: 100, height: 100 })), 0.5);
  assert.equal(overlapRatio(box({ width: 100, height: 100 }), box({ x: 100, width: 100, height: 100 })), 0, "辺が触れるだけ");
  assert.equal(overlapRatio(box({ width: 390, height: 684 }), box({ x: 20, y: 300, width: 350, height: 60 })), 1, "中に収まる箱");
});

test("grid の同じセルに重ねた流れの子は absolute にする（grid でなければ、離れていれば変えない）", () => {
  const out = stackGridCells(hero());
  assert.deepEqual(out.children.map((c) => c.style.position), [undefined, "absolute"]);
  const flex = hero("flex");
  assert.equal(stackGridCells(flex), flex, "grid でない枠は触らない");
  const apart = box({ style: { display: "grid" }, children: [box({ x: 0, width: 195 }), box({ x: 195, width: 195 })] });
  assert.equal(stackGridCells(apart), apart, "並んだセル");
});

test("取り込むと、文字の枠は写真の枠に重なる（縦に積まない）", () => {
  const document = htmlToDocument(body([hero()])).document;
  const json = JSON.stringify(document);
  // 写真の枠と文字の枠を縦に積む column にせず、重ねる stack にする（文字の枠は写真の枠の高さの層）。
  const stacks: JsonObject[] = [];
  const walk = (n: unknown): void => {
    if (Array.isArray(n)) n.forEach(walk);
    else if (n !== null && typeof n === "object") {
      const o = n as JsonObject;
      if (o.type === "stack" && ((o.children as JsonObject[] | undefined) ?? []).length === 2) stacks.push(o);
      Object.values(o).forEach(walk);
    }
  };
  walk((document as JsonObject).body);
  assert.equal(stacks.length, 1, json.slice(0, 600));
  assert.ok(json.includes("見出し"));
});

test("重なる子のうち、はっきり大きい子を流れに残す（先に小さなボタンを置いた一覧のセル）", () => {
  // 一覧の前に、一覧の上半分に重ねる前へのボタンを同じセルに置く。セルの大きさを決めるのは一覧なので、一覧を流れに残す。
  const button = box({ name: "button.prev", x: 20, y: 0, width: 350, height: 254 });
  const list = box({ name: "div.list", x: 0, y: 0, width: 390, height: 540, style: { display: "flex", "overflow-x": "auto" } });
  const next = box({ name: "button.next", x: 20, y: 0, width: 350, height: 254 });
  const cell = box({ style: { display: "grid" }, width: 350, height: 540, children: [button, list, next] });
  assert.deepEqual(stackGridCells(cell).children.map((c) => c.style.position), ["absolute", undefined, "absolute"]);
  // 1.2 倍までなら先の子を残す（面積 100×100 と 100×120 は先、100×121 は後）。
  const pair = (h: number, row = true): (string | undefined)[] =>
    stackGridCells(
      box({ style: { display: "grid" }, children: [box({ width: 100, height: 100 }), box({ width: 100, height: h, style: row ? { display: "flex", "overflow-x": "scroll" } : { display: "block" } })] }),
    ).children.map((c) => c.style.position);
  assert.deepEqual(pair(120), [undefined, "absolute"]);
  assert.deepEqual(pair(121), ["absolute", undefined]);
  // 横に送る列でなければ、大きくても先の子を残す（描く順を変えない）。
  assert.deepEqual(pair(400, false), [undefined, "absolute"]);
});

test("写真の枠の後に、写真より大きな文字の枠を重ねたヒーローは、写真を流れに残し文字を上に重ねる", () => {
  const photo = box({ name: "div.photo", x: 0, y: 0, width: 390, height: 300, style: { display: "block", "background-color": "rgb(20, 30, 60)" } });
  const title = box({ tag: "p", name: "p", kind: "text", text: "大きな見出し", x: 20, y: 120, width: 350, height: 60, style: { display: "block", "font-size": "48px", color: "rgb(255, 255, 255)" } });
  const copy = box({ name: "div.copy", x: 0, y: 0, width: 390, height: 400, style: { display: "flex", "align-items": "center" }, children: [title] });
  const heroBox = box({ name: "div.hero", width: 390, height: 400, style: { display: "grid" }, children: [photo, copy] });
  assert.deepEqual(stackGridCells(heroBox).children.map((c) => c.style.position), [undefined, "absolute"]);
});

test("列も行も 1 本の grid は、描いた箱が離れていても子を同じセルに重ねる（送る途中の札の切り替えの帯）", () => {
  const slide = (x: number, opacity?: string): SnapshotBox =>
    box({ tag: "p", name: "p", kind: "text", text: "お知らせ", x, y: 0, width: 262, height: 15, style: { display: "block", ...(opacity === undefined ? {} : { opacity }) } });
  const bar = (columns: string, rows: string): SnapshotBox =>
    box({ name: "div.bar", width: 262, height: 15, style: { display: "grid", "grid-template-columns": columns, "grid-template-rows": rows }, children: [slide(0), slide(300, "0")] });
  assert.deepEqual(stackGridCells(bar("262px", "15px")).children.map((c) => c.style.position), [undefined, "absolute"]);
  const two = bar("131px 131px", "15px");
  assert.equal(stackGridCells(two), two, "列が 2 本の grid は離れた子を並べたまま");
  const repeated = bar("repeat(2, 131px)", "15px");
  assert.equal(stackGridCells(repeated), repeated, "繰り返しは 1 本と読まない");
  const none = bar("262px", "none");
  assert.equal(stackGridCells(none), none, "行が無い（none）grid は離れた子を並べたまま");
});
