// 文字を描いた幅まで縮んだ札（fit-content のボタン・flex の子）を中身なりにする（html-geometry.ts の snugText、読み取りの textWidth）。
// 伸ばす縦 flex の中の fit-content のボタンが描いた幅に決まり、Web の書体の無い端末・プレビューの少し広い字で 2 行に折れていた。
// test/html/snug-text.html を Chromium で描いた結果（snug-text.snapshot.json）で確かめる。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";

type Node = { type?: string; props?: Record<string, unknown>; children?: Node[] };
const snapshot = JSON.parse(readFileSync(join(import.meta.dirname, "html", "snug-text.snapshot.json"), "utf8")) as SnapshotBox;

/** 文字 `t` を包む枠の幅（外から順）。 */
function widths(node: Node, t: string, out: unknown[] = []): unknown[] {
  if (node.type !== "text" && JSON.stringify(node).includes(t) && (node.children ?? []).length === 1) out.push(node.props?.width);
  for (const c of node.children ?? []) if (JSON.stringify(c).includes(t)) widths(c, t, out);
  return out;
}

test("文字を描いた幅まで縮んだボタンは、中身なり（幅を書かない）", () => {
  const body = htmlToDocument(snapshot).document.body as unknown as Node;
  const around = widths(body, "Cookie settings");
  assert.ok(around.length > 0, JSON.stringify(body));
  assert.ok(!around.some((w) => typeof w === "number" && Math.abs(w - 82) < 2), JSON.stringify(around));
});

test("文字より広く幅を決めたボタンは、描いた幅のまま", () => {
  const body = htmlToDocument(snapshot).document.body as unknown as Node;
  assert.ok(widths(body, "Wide button").includes(200), JSON.stringify(widths(body, "Wide button")));
});

test("折り返す横並びの中で描いた幅に決めた札も、文字を描いた幅まで縮んでいれば中身なり（フッターのリンクの並び）", () => {
  const body = htmlToDocument(snapshot).document.body as unknown as Node;
  const around = widths(body, "Cookie Preferences");
  assert.ok(around.length > 0, JSON.stringify(body));
  assert.ok(!around.some((w) => typeof w === "number"), JSON.stringify(around));
});

test("余白を中の枠が持つボタンも、外の枠から中の余白を引いて文字の幅と比べ、中身なりにする", () => {
  const body = htmlToDocument(snapshot).document.body as unknown as Node;
  const around = widths(body, "Shop the look");
  // 300 は外の列（width: 300px）。ボタンの包みは幅を書かない。
  assert.deepEqual(around.filter((w) => typeof w === "number"), [300], JSON.stringify(around));
});
