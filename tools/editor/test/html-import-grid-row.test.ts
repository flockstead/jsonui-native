// 1 行だけの grid のセルの幅（html-import.ts の gridRow）。実在のページを一括で取り込んで、2 つに分けたボタンの組
// （grid-template-columns: 1fr 1fr）のセルが中身なりになり、ボタンが文字の幅まで縮んで左に寄っていた。
import assert from "node:assert/strict";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";
import type { JsonObject } from "../src/json.ts";

const box = (partial: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 390, height: 100, style: { display: "block" }, children: [], ...partial });
const body = (children: SnapshotBox[]): SnapshotBox => box({ tag: "body", name: "body", height: 800, viewportWidth: 390, viewportHeight: 800, children });
const button = (t: string, x: number, width: number): SnapshotBox =>
  box({ kind: "text", tag: "a", name: "a.button", text: t, x, y: 0, width, height: 34, style: { display: "block", "background-color": "rgb(0, 160, 200)", "padding-top": "8px", "padding-bottom": "8px", "font-size": "11px", "line-height": "18px", "text-align": "center" } });
const grid = (columns: string, children: SnapshotBox[], extra: Record<string, string> = {}): SnapshotBox =>
  box({ name: "div.cta", x: 20, y: 0, width: 200, height: 34, style: { display: "grid", "column-gap": "6px", "grid-template-columns": columns, ...extra } as SnapshotBox["style"], children });

function rowOf(document: unknown): JsonObject | undefined {
  let found: JsonObject | undefined;
  const walk = (n: unknown): void => {
    if (Array.isArray(n)) n.forEach(walk);
    else if (n !== null && typeof n === "object") {
      if ((n as JsonObject).type === "row" && found === undefined) found = n as JsonObject;
      Object.values(n as JsonObject).forEach(walk);
    }
  };
  walk(document);
  return found;
}
const widths = (document: unknown): unknown[] => ((rowOf(document)?.children as JsonObject[] | undefined) ?? []).map((c) => (c.props as JsonObject | undefined)?.width);

test("1 行の grid の同じ幅のセル（1fr 1fr）は、等分に伸ばす", () => {
  const { document } = htmlToDocument(body([grid("97px 97px", [button("カートへ", 20, 97), button("店で受け取る", 123, 97)])]));
  assert.deepEqual(widths(document), ["fill", "fill"]);
});

test("幅のそろわない 1 行の grid は、列の幅に固めて右の端まで届くセルだけ残りを取る", () => {
  const { document } = htmlToDocument(body([grid("60px 134px", [button("前へ", 20, 60), button("次の商品を見る", 86, 134)])]));
  assert.deepEqual(widths(document), [60, "fill"]);
});

test("右の端まで届かない同じ幅のセルは、伸ばさない", () => {
  const { document } = htmlToDocument(body([grid("60px 60px", [button("前へ", 20, 60), button("次へ", 86, 60)])]));
  assert.ok(!widths(document).every((w) => w === "fill"), JSON.stringify(widths(document)));
});

test("横に送る grid（はみ出して overflow-x: scroll）のセルは、描いた幅のまま", () => {
  const cards = [button("一つ目の特集", 20, 175), button("二つ目の特集", 205, 175), button("三つ目の特集", 390, 175)];
  const { document } = htmlToDocument(body([grid("175px 175px 175px", cards, { "overflow-x": "scroll" })]));
  assert.deepEqual(widths(document), [175, 175, 175]);
});
