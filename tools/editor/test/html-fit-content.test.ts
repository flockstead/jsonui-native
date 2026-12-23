// 中身なりの幅に縮んだ横並び（html-fit-content.ts）。実在のページを一括で取り込んで、真ん中に寄せた列の中の「女性向け・男性向け」の
// ボタンの組が、組の幅いっぱいに並んでいたので広いほうのボタンが残りを取る幅になり、端末・プレビューの字が少し広いだけで 2 行に折れていたもの。
import assert from "node:assert/strict";
import { test } from "node:test";
import { fitsContent } from "../src/html-fit-content.ts";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";
import type { JsonObject } from "../src/json.ts";

const box = (partial: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 390, height: 100, style: { display: "block" }, children: [], ...partial });
const body = (children: SnapshotBox[]): SnapshotBox => box({ tag: "body", name: "body", height: 800, viewportWidth: 390, viewportHeight: 800, children });

/** 地の色のある 1 行の文字のボタン（a の中の span）。 */
const button = (t: string, x: number, width: number): SnapshotBox =>
  box({
    tag: "a",
    name: "a",
    x,
    y: 20,
    width,
    height: 39,
    style: { display: "block" },
    children: [box({ tag: "span", name: "span", kind: "text", text: t, x, y: 20, width, height: 39, style: { display: "block", "padding-top": "10px", "padding-bottom": "10px", "padding-left": "16px", "padding-right": "16px", "background-color": "rgb(255, 255, 255)", "font-size": "16px", "line-height": "19px", "text-align": "center" } })],
  });
const pair = (): SnapshotBox => box({ x: 71, y: 20, width: 247, height: 39, style: { display: "flex", "justify-content": "center", "column-gap": "8px" }, children: [button("Shop Women", 71, 132), button("Shop Men", 211, 107)] });
const column = (align: string, children: SnapshotBox[]): SnapshotBox => box({ x: 5, y: 0, width: 380, height: 80, style: { display: "flex", "flex-direction": "column", "align-items": align }, children });

test("fitsContent: 縦に積む flex の子で、伸ばさない揃えで親の中身より狭く描いた枠だけ", () => {
  const row = pair();
  assert.equal(fitsContent(row, column("center", [row])), true);
  assert.equal(fitsContent(row, column("flex-start", [row])), true);
  assert.equal(fitsContent(row, column("stretch", [row])), false, "伸ばす揃え");
  assert.equal(fitsContent(row, column("normal", [row])), false, "既定（伸ばす）");
  assert.equal(fitsContent({ ...row, style: { ...row.style, "align-self": "stretch" } as SnapshotBox["style"] }, column("center", [row])), false, "align-self が勝つ");
  assert.equal(fitsContent({ ...row, x: 5, width: 380 }, column("center", [row])), false, "親の中身いっぱい");
  assert.equal(fitsContent(row, { ...column("center", [row]), style: { display: "block" } }), false, "flex でない親");
  assert.equal(fitsContent(row, null), false);
});

test("取り込むと、中身なりに縮んだボタンの組のボタンは、どれも残りを取る幅にしない", () => {
  const widths: unknown[] = [];
  const walk = (n: unknown): void => {
    if (Array.isArray(n)) n.forEach(walk);
    else if (n !== null && typeof n === "object") {
      const o = n as JsonObject;
      if (o.type === "row") widths.push(...((o.children as JsonObject[] | undefined) ?? []).map((k) => (k.props as JsonObject | undefined)?.width ?? "hug"));
      Object.values(o).forEach(walk);
    }
  };
  walk(htmlToDocument(body([column("center", [pair()])])));
  assert.ok(widths.length === 2 && !widths.includes("fill"), JSON.stringify(widths));
});
