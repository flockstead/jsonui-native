// 中央に寄せる列の中の、中央揃えの 1 行の文字だけの包みは、描いた幅に決めない。決めると、端末・プレビューの字が
// ブラウザより少し広いだけで「ブラックフライ / デー」と折れる。test/html/center-text.html を Chromium で描いた結果で確かめる。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";

type Node = { type: string; props?: Record<string, unknown>; children?: Node[] };
const snapshot = JSON.parse(readFileSync(join(import.meta.dirname, "html", "center-text.snapshot.json"), "utf8")) as SnapshotBox;
const [card, longCard] = (htmlToDocument(snapshot).document.body as unknown as Node).children![0]!.children!;
const withText = (node: Node, text: string): Node => node.children!.find((c) => JSON.stringify(c).includes(text))!;

test("中央揃えの 1 行の文字を縦に積んだ包みは、中身なりのまま（幅を書かない）", () => {
  const lines = withText(card!, "年に一度の");
  assert.equal(lines.props?.width, undefined, JSON.stringify(lines));
});

test("地の色のある札は、今までどおり描いた幅に決める", () => {
  const tag = withText(card!, "新着");
  assert.equal(typeof tag.props?.width, "number");
});

test("何行にも折り返す文字の包みは、幅の上限（max-width）を書く（中身なりに伸ばすと折り返す所が変わる）", () => {
  const lines = withText(longCard!, "短い");
  assert.equal(lines.props?.width, "fill");
  assert.equal(lines.props?.maxWidth, 80);
});
