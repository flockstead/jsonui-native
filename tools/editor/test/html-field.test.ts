import assert from "node:assert/strict";
import { test } from "node:test";
import { fieldFrame, fieldLook } from "../src/html-field.ts";
import type { SnapshotBox } from "../src/html-import.ts";

const box = (style: Record<string, string>): SnapshotBox => ({ tag: "input", name: "input", kind: "element", x: 0, y: 0, width: 200, height: 20, style, children: [] }) as SnapshotBox;
const solid = (side: string, width: string, color: string) => ({ [`border-${side}-width`]: width, [`border-${side}-style`]: "solid", [`border-${side}-color`]: color });

test("入力欄の枠: 4 辺そろった実線は枠線に、余白は枠線の太さを含める", () => {
  const style = { "padding-top": "10px", "padding-left": "12px", "background-color": "rgb(255, 255, 255)", ...["top", "right", "bottom", "left"].reduce((a, s) => ({ ...a, ...solid(s, "1px", "rgb(33, 33, 33)") }), {}) };
  const node = fieldFrame(box(style), ["input"], { warnings: [] });
  assert.equal(node.strokeWeight, 1);
  assert.equal(node.paddingTop, 11);
  assert.equal(node.paddingLeft, 13);
  assert.equal(node.paddingRight, 1);
  assert.equal(node.fills?.length, 1);
});

test("入力欄の枠: 下の辺だけの線（下線の欄）は枠線にしない", () => {
  const node = fieldFrame(box({ ...solid("bottom", "1px", "rgb(0, 0, 0)") }), ["input"], { warnings: [] });
  assert.equal(node.strokes, undefined);
  assert.equal(node.paddingBottom, 1);
});

test("入力欄の文字: 色・大きさ・太さを写し、透明な色・既定の太さは書かない", () => {
  assert.deepEqual(fieldLook({ color: "rgb(33, 33, 33)", "font-size": "13.3333px", "font-weight": "600" }, new Set(), new Set()), { color: "#212121", fontSize: 13.33, fontWeight: 600 });
  assert.deepEqual(fieldLook({ color: "rgba(0, 0, 0, 0)", "font-weight": "400" }, new Set(), new Set()), {});
});

test("入力欄の枠: 高さで決めた 1 行の欄は、余りを上下の余白に分ける（複数行の欄は分けない）", () => {
  const tall = { ...box({ height: "50px", "font-size": "12px", "line-height": "20px" }), height: 50 } as SnapshotBox;
  const node = fieldFrame(tall, ["input"], { warnings: [] });
  assert.equal(node.paddingTop, 15);
  assert.equal(node.paddingBottom, 15);
  const area = fieldFrame({ ...tall, field: { type: "textarea" } } as SnapshotBox, ["textarea"], { warnings: [] });
  assert.equal(area.paddingTop, 0);
});
