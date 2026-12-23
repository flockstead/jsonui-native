// 重ねて切り替えるスライド（フェードのカルーセル）。実在のページを一括で取り込んで、上の帯のお知らせが、札ごとの transform で
// 同じ位置に重ねた見えない札（opacity: 0）と窓の幅を分け合い、見えている札の文字が半分の幅に縮んで右へずれていた。
import assert from "node:assert/strict";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";
import { dropFadedSlides } from "../src/html-fade.ts";

type Node = { type?: string; props?: Record<string, unknown>; children?: Node[] };
const box = (p: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 390, height: 46, style: { display: "block" }, children: [], ...p });

function bar(firstOpacity: string): SnapshotBox {
  const slide = (t: string, shift: number, opacity?: string): SnapshotBox =>
    box({
      name: "div.slide",
      style: { display: "flex", position: "relative", "justify-content": "center", "padding-left": "32px", "padding-right": "32px", transform: `matrix(1, 0, 0, 1, ${shift}, 0)`, ...(opacity !== undefined ? { opacity } : {}) },
      children: [box({ kind: "text", tag: "p", name: "p", text: t, x: 87, y: 16, width: 216, height: 15, style: { display: "block", "text-align": "center", "font-size": "12px", color: "rgb(255, 255, 255)" } })],
    });
  const track = box({ name: "div.track", style: { display: "flex", position: "relative" }, children: [slide("冬のセール開催中", 0, firstOpacity), slide("送料無料のお知らせ", -390)] });
  const viewport = box({ name: "div.viewport", style: { display: "block", position: "relative", "overflow-x": "hidden" }, children: [track] });
  return box({ tag: "body", name: "body", height: 46, viewportWidth: 390, viewportHeight: 844, style: { display: "block", "background-color": "rgb(33, 33, 33)" }, children: [viewport] });
}

function texts(node: Node, out: string[] = []): string[] {
  if (node.type === "text" && typeof node.props?.text === "string") out.push(node.props.text);
  for (const c of node.children ?? []) texts(c, out);
  return out;
}

test("見えている札と重なる透明な札は落とす", () => {
  const body = htmlToDocument(bar("0")).document.body as unknown as Node;
  assert.deepEqual(texts(body), ["送料無料のお知らせ"]);
});

test("中身の長さで高さの違う透明な札も、左上と幅が重なれば落とす（札の高さが中身なりの部品）", () => {
  const root = bar("0");
  const track = root.children[0]!.children[0]!;
  const taller = { ...root, children: [{ ...root.children[0]!, children: [{ ...track, children: [{ ...track.children[0]!, height: 80 }, track.children[1]!] }] }] };
  assert.deepEqual(texts(htmlToDocument(taller).document.body as unknown as Node), ["送料無料のお知らせ"]);
  const wider = { ...root, children: [{ ...root.children[0]!, children: [{ ...track, children: [{ ...track.children[0]!, width: 300 }, track.children[1]!] }] }] };
  assert.equal(dropFadedSlides(wider).children[0]!.children[0]!.children.length, 2, "幅が違えば残す");
  const link = { ...root, children: [{ ...root.children[0]!, children: [{ ...track, children: [{ ...track.children[0]!, tag: "a", name: "a.cover", height: 80 }, track.children[1]!] }] }] };
  assert.equal(dropFadedSlides(link).children[0]!.children[0]!.children.length, 2, "高さの違う別の名前の透明な子（カードを覆うリンク）は残す");
});

test("透明でなければ重なっていても残す（どちらも見えている）", () => {
  const body = htmlToDocument(bar("1")).document.body as unknown as Node;
  assert.deepEqual(texts(body), ["冬のセール開催中", "送料無料のお知らせ"]);
});

test("重ならない透明な札は残す（見せる前の札・動きの途中）", () => {
  const root = bar("0");
  const track = root.children[0]!.children[0]!;
  const moved = { ...root, children: [{ ...root.children[0]!, children: [{ ...track, children: [{ ...track.children[0]!, x: 390 }, track.children[1]!] }] }] };
  const out = dropFadedSlides(moved);
  assert.equal(out.children[0]!.children[0]!.children.length, 2);
});

test("変わらない木は同じオブジェクトを返す", () => {
  const root = bar("1");
  assert.equal(dropFadedSlides(root), root);
});
