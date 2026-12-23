// 1 行で描いた文字を、端末の書体の字の幅で折らずに縮めて 1 行に収める（#873 の minimumScaleFactor。html-fit.ts）。
// test/html/fit-text.html を Chromium で描いた結果（fit-text.snapshot.json）で確かめる。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";
import { FIT_SCALE } from "../src/html-fit.ts";

type Node = { type: string; props?: Record<string, unknown>; children?: Node[] };
const snapshot = JSON.parse(readFileSync(join(import.meta.dirname, "html", "fit-text.snapshot.json"), "utf8")) as SnapshotBox;
const [heading, body, nowrap, cut, wrapped, sale] = (htmlToDocument(snapshot).document.body as unknown as Node).children![0]!.children!;

test("1 行で描いた大きな見出しは、1 行に限って縮めてよくする", () => {
  assert.equal(heading!.props?.maxLines, 1);
  assert.equal(heading!.props?.minimumScaleFactor, FIT_SCALE);
});

test("本文の大きさの文字は縮めない（端末の文字の設定で折り返す）", () => {
  assert.equal(body!.props?.maxLines, undefined);
  assert.equal(body!.props?.minimumScaleFactor, undefined);
});

test("折り返さない文字は、「…」で切る前に縮める", () => {
  assert.equal(nowrap!.props?.maxLines, 1);
  assert.equal(nowrap!.props?.minimumScaleFactor, FIT_SCALE);
});

test("「…」で切る文字と 2 行の文字は縮めない", () => {
  assert.equal(cut!.props?.minimumScaleFactor, undefined);
  assert.equal(wrapped!.props?.maxLines, undefined);
  assert.equal(wrapped!.props?.minimumScaleFactor, undefined);
});

test("空きの無い横並びの大きな数字は残りを取り、並びは描いた幅に決める（幅が無いと縮まない）", () => {
  assert.equal(sale!.type, "row");
  assert.equal(sale!.props?.width, 270);
  const num = sale!.children![0]!;
  assert.equal(num.props?.text, "50");
  assert.equal(num.props?.width, "fill");
  assert.equal(num.props?.minimumScaleFactor, FIT_SCALE);
});
