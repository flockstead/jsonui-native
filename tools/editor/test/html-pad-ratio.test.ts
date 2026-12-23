// 縦横比を padding で作る画像の枠（height: 0; padding-bottom）。入れ子の 2 段の枠が padding を持ち、前は画像の下に同じ高さの空きが 2 つ付いて、
// 画像の枠が 3 倍の高さになっていた。
import assert from "node:assert/strict";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";
import { overlayPaddedContent, paddingSized } from "../src/html-pad-ratio.ts";

const box = (partial: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 390, height: 100, style: {}, children: [], ...partial });
const body = (children: SnapshotBox[]): SnapshotBox => box({ tag: "body", name: "body", height: 800, viewportWidth: 390, viewportHeight: 800, children });

function frame(): SnapshotBox {
  const img = box({ tag: "img", name: "img", x: 0, y: 100, width: 230, height: 288, src: "https://example.com/a.png", style: { display: "block" } });
  const inner = box({ name: "div.ir", x: 0, y: 100, width: 230, height: 286, style: { position: "relative", "padding-bottom": "286px", "overflow-x": "hidden", "overflow-y": "hidden" }, children: [img] });
  const link = box({ tag: "a", name: "a.link", x: 0, y: 100, width: 230, height: 286, style: { display: "block", "padding-bottom": "286px", "overflow-x": "hidden", "overflow-y": "hidden" }, children: [inner] });
  return box({ name: "div.card", x: 0, y: 100, width: 230, height: 330, style: { display: "flex", "flex-direction": "column" }, children: [link, box({ kind: "text", tag: "p", name: "p", text: "商品名", x: 0, y: 396, width: 230, height: 20, style: { "font-size": "14px" } })] });
}

test("padding だけで高さを決め、流れの子がはみ出す枠を見分ける", () => {
  const link = frame().children[0]!;
  assert.equal(paddingSized(link), true);
  assert.equal(paddingSized({ ...link, style: { ...link.style, "padding-bottom": "10px" } }), false);
  assert.equal(paddingSized({ ...link, children: [] }), false);
});

test("その枠の流れの子は描いた位置に重ね、枠は位置指定の箱にする", () => {
  const card = overlayPaddedContent(body([frame()])).children[0]!;
  const link = card.children[0]!;
  assert.equal(link.style.position, "relative");
  assert.equal(link.children[0]!.style.position, "absolute");
  assert.equal(link.children[0]!.children[0]!.style.position, "absolute");
});

test("取り込みで、画像の下に padding の空きが付かない（padding の枠は描いた高さに決まり、画像はその上に重なる）", () => {
  const nodes: any[] = [];
  const walk = (n: any): void => {
    if (n === null || typeof n !== "object") return;
    nodes.push(n);
    for (const c of n.children ?? []) walk(c);
  };
  walk((htmlToDocument(body([frame()])).document as any).body);
  const padded = nodes.filter((n) => n.props?.padding?.bottom === 286);
  assert.ok(padded.length > 0);
  for (const n of padded) assert.equal(n.props.height, 286, JSON.stringify(n));
  // 画像は padding の枠の中に積まれない（padding の枠の子に画像が無い）。
  for (const n of padded) assert.ok(!JSON.stringify(n.children ?? []).includes('"image"'));
});

// 高さ 0 のリンクが画像を包み、画像（390）が縦横比の枠（307）の padding の上へはみ出す形（ヒーローのスライド）。
// 前はリンクの高さ 0 で枠を見分けられず、padding の空きと画像が積まれて枠が 697 に伸びていた。外の帯が切り取るので、画像は枠の下の端までに詰める。
function hero(clip: boolean): SnapshotBox {
  const img = box({ tag: "img", name: "img", x: 0, y: 100, width: 390, height: 390, src: "https://example.com/hero.png", style: { display: "block" } });
  const link = box({ tag: "a", name: "a", x: 0, y: 100, width: 390, height: 0, style: { display: "block" }, children: [img] });
  const ratio = box({ name: "div.ratio", x: 0, y: 100, width: 390, height: 307, style: { position: "relative", "padding-bottom": "307px" }, children: [link] });
  return box({ name: "div.swiper", x: 0, y: 100, width: 390, height: 307, style: clip ? { "overflow-x": "hidden" } : {}, children: [ratio] });
}

test("高さ 0 の流れの子の中ではみ出して描いた画像も、padding の枠の中身とみなして重ねる", () => {
  const ratio = overlayPaddedContent(body([hero(true)])).children[0]!.children[0]!;
  assert.equal(paddingSized(hero(true).children[0]!), true);
  assert.equal(ratio.children[0]!.style.position, "absolute");
});

test("外の枠が切り取るなら、はみ出した画像は枠の下の端までに詰める。切り取らなければそのまま", () => {
  const clipped = overlayPaddedContent(body([hero(true)])).children[0]!.children[0]!;
  assert.equal(clipped.children[0]!.children[0]!.height, 307);
  const open = overlayPaddedContent(body([hero(false)])).children[0]!.children[0]!;
  assert.equal(open.children[0]!.children[0]!.height, 390);
});

test("高さ 0 で中に描いたものも無い子だけの枠は見分けない", () => {
  const empty = box({ name: "div.ratio", height: 307, style: { "padding-bottom": "307px" }, children: [box({ tag: "a", name: "a", height: 0 })] });
  assert.equal(paddingSized(empty), false);
});
