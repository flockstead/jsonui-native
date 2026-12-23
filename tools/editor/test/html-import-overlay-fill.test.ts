// 幅いっぱいに重ねた枠（absolute）が、さらに absolute の子を持つときの写し方。実在のページを一括で取り込んで、写真の上に重ねた
// 「真ん中に置いた見出し＋下に貼りつくボタン」の枠で、見出しの列が中身なりの幅のまま左上に置かれ、見出しが左に寄っていた。
import assert from "node:assert/strict";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";

type Node = { type?: string; props?: Record<string, unknown>; children?: Node[] };
const box = (p: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 390, height: 100, style: { display: "block" }, children: [], ...p });

function hero(withButtons: boolean): SnapshotBox {
  const h2 = box({ kind: "text", tag: "h2", name: "h2", text: "冬の新作", x: 135, y: 241, width: 120, height: 45, style: { display: "block", "text-align": "center", "font-size": "30px", "line-height": "45px", color: "rgb(255, 255, 255)" } });
  const title = box({ name: "div.title", x: 135, y: 241, width: 120, height: 45, style: { display: "flex", "flex-direction": "column", "text-align": "center" }, children: [h2] });
  const button = (t: string, x: number): SnapshotBox =>
    box({ kind: "text", tag: "a", name: "a.btn", text: t, x, y: 485, width: 170, height: 33, style: { display: "flex", "justify-content": "center", "align-items": "center", "text-align": "center", "font-size": "12px", "background-color": "rgb(255, 255, 255)" } });
  const buttons = box({ name: "div.buttons", x: 20, y: 485, width: 350, height: 33, style: { display: "flex", position: "absolute", "column-gap": "10px" }, children: [button("見る", 20), button("買う", 200)] });
  const layer = box({ name: "div.layer", x: 10, y: 0, width: 370, height: 529, style: { display: "flex", position: "absolute", "flex-direction": "column", "justify-content": "center", "align-items": "center" }, children: withButtons ? [title, buttons] : [title] });
  const photo = box({ tag: "img", name: "img", src: "https://example.com/a.jpg", x: 10, y: 0, width: 370, height: 529, style: { display: "block", "object-fit": "cover" } });
  const group = box({ name: "div.group", x: 10, y: 0, width: 370, height: 529, style: { display: "block", position: "relative" }, children: [photo, layer] });
  return box({ tag: "body", name: "body", height: 600, viewportWidth: 390, viewportHeight: 844, style: { display: "block", "padding-left": "10px", "padding-right": "10px" }, children: [group] });
}

/** `text` の見出しまでの道のり（外から順）。 */
function pathTo(node: Node, text: string, chain: Node[] = []): Node[] | null {
  const here = [...chain, node];
  if (node.type === "text" && node.props?.text === text) return here;
  for (const c of node.children ?? []) {
    const found = pathTo(c, text, here);
    if (found !== null) return found;
  }
  return null;
}

for (const withButtons of [false, true]) {
  test(`重ねた枠の真ん中の見出しは、枠の幅いっぱいの列の中に置く（ボタン${withButtons ? "あり" : "なし"}）`, () => {
    const body = htmlToDocument(hero(withButtons)).document.body as unknown as Node;
    const chain = pathTo(body, "冬の新作");
    assert.ok(chain !== null);
    // 真ん中に揃える列（alignment: center）が、幅いっぱいであること。
    const centered = chain.find((n) => n.type === "column" && n.props?.alignment === "center");
    assert.ok(centered !== undefined, JSON.stringify(body));
    assert.equal(centered.props?.width, "fill", JSON.stringify(body));
    // 列を包む stack はどれも幅いっぱい（中身なりの stack の左上に置かない）。
    const inner = chain.slice(chain.indexOf(centered) - 2, chain.indexOf(centered));
    for (const n of inner) if (n.type === "stack") assert.equal(n.props?.width, "fill", JSON.stringify(n.props));
  });
}

/**
 * 写真の右下に重ねた丸いボタン（absolute の包み 40px → 右下に余白 8px の包み → 32px の丸いボタン）。実在のページを一括で取り込んで、
 * 中身なりの層の中の幅いっぱいの包みの幅が決まらず、ボタンが余白だけの幅（16px）に潰れていたもの。
 */
function card(): SnapshotBox {
  const icon = box({ tag: "img", name: "img", src: "https://example.com/bag.svg", x: 162, y: 168, width: 16, height: 16, style: { display: "block" } });
  const button = box({ tag: "button", name: "button", x: 154, y: 160, width: 32, height: 32, style: { display: "flex", "justify-content": "center", "align-items": "center", "padding-top": "8px", "padding-right": "8px", "padding-bottom": "8px", "padding-left": "8px", "background-color": "rgb(255, 255, 255)" }, children: [icon] });
  const pad = box({ name: "div.pad", x: 154, y: 160, width: 40, height: 40, style: { display: "block", "padding-right": "8px", "padding-bottom": "8px" }, children: [button] });
  const layer = box({ name: "div.layer", x: 154, y: 160, width: 40, height: 40, style: { display: "block", position: "absolute" }, children: [pad] });
  const photo = box({ tag: "img", name: "img", src: "https://example.com/a.jpg", x: 0, y: 0, width: 200, height: 200, style: { display: "block" } });
  const group = box({ name: "div.group", x: 0, y: 0, width: 200, height: 200, style: { display: "block", position: "relative" }, children: [photo, layer] });
  return box({ tag: "body", name: "body", height: 400, viewportWidth: 390, viewportHeight: 844, children: [group] });
}

/** 画像 `src` までの道のり（外から順）。 */
function pathToImage(node: Node, src: string, chain: Node[] = []): Node[] | null {
  const here = [...chain, node];
  if (node.type === "image" && node.props?.url === src) return here;
  for (const c of node.children ?? []) {
    const found = pathToImage(c, src, here);
    if (found !== null) return found;
  }
  return null;
}

test("中身なりの重ねた層の中に幅いっぱいの子があれば、層を描いた幅に決める（丸いボタンが潰れない）", () => {
  const body = htmlToDocument(card()).document.body as unknown as Node;
  const chain = pathToImage(body, "https://example.com/bag.svg");
  assert.ok(chain !== null, JSON.stringify(body));
  const layer = [...chain].reverse().find((n) => n.type === "stack");
  const top = layer?.children?.[0];
  assert.equal(top?.props?.width, 40, JSON.stringify(layer));
  assert.equal(chain[chain.length - 2]?.props?.width, "fill", "包みの中のボタンは包みの中身いっぱい（32px）");
});

