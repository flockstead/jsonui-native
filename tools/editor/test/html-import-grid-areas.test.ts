// grid の名前の領域（grid-template-areas）で、右の列の子が何行にもまたがる形の写し方。実在のページを一括で取り込んで、
// 右の列のバッジが左の列の 2 行（見出しと説明）にまたがるので 3 つが 1 行にまとまり、見出しと説明が横に並んでバッジが画面の外へ押し出されていた。
import assert from "node:assert/strict";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";

type Node = { type?: string; props?: Record<string, unknown>; children?: Node[] };
const box = (p: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 390, height: 100, style: { display: "block" }, children: [], ...p });
const text = (t: string, x: number, y: number, width: number, height: number): SnapshotBox =>
  box({ kind: "text", tag: "p", name: "p", text: t, x, y, width, height, style: { display: "block", "font-size": "14px", "line-height": "20px" } });

function card(): SnapshotBox {
  const badge = box({ name: "div.badge", x: 250, y: 50, width: 120, height: 90, style: { display: "block", "background-color": "rgb(240, 200, 0)" }, children: [text("認定", 260, 80, 40, 20)] });
  const grid = box({
    name: "div.info",
    x: 20,
    y: 0,
    width: 350,
    height: 200,
    style: { display: "grid", "column-gap": "4px", "row-gap": "10px" },
    children: [badge, text("いちおし", 20, 0, 80, 20), text("大きな見出し", 20, 30, 220, 60), text("短い説明の文", 20, 100, 150, 40), text("小さな札の並び", 20, 160, 350, 40)],
  });
  return box({ tag: "body", name: "body", height: 200, viewportWidth: 390, viewportHeight: 844, children: [grid] });
}

function find(node: Node, pred: (n: Node) => boolean, chain: Node[] = []): Node[] | null {
  const here = [...chain, node];
  if (pred(node)) return here;
  for (const c of node.children ?? []) {
    const found = find(c, pred, here);
    if (found !== null) return found;
  }
  return null;
}

test("同じ列に縦に積んだ子は、行の中で縦の枠にまとめ、またがる子をその横に置く", () => {
  const body = htmlToDocument(card()).document.body as unknown as Node;
  const title = find(body, (n) => n.props?.text === "大きな見出し")!;
  const lead = find(body, (n) => n.props?.text === "短い説明の文")!;
  const badge = find(body, (n) => n.props?.text === "認定")!;
  // 見出しと説明は同じ column の子（横に並べない）。
  const column = title[title.length - 2]!;
  assert.equal(column.type, "column", JSON.stringify(body));
  assert.ok(lead.includes(column));
  // その column とバッジは、同じ row に横に並ぶ。
  const row = title[title.length - 3]!;
  assert.equal(row.type, "row");
  assert.ok(badge.includes(row));
  assert.ok(!badge.includes(column));
});
