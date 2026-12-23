// 親の余白の外へ（窓の端まで）張り出した横に送る列を、張り出したまま取り込む（html-bleed-scroll.ts）。
// test/html/bleed-scroll.html を Chromium で描いた結果（bleed-scroll.snapshot.json。描き直しは scripts/html-snapshots.ts）で確かめる。
// 実在のページを一括で取り込んで、margin で狭めた入れ物の中の負の margin の列と、余白の入れ物の中の left: 50% と translateX(-50%) の列が、
// 親の中身の幅に置かれて余白の分（20px）右へずれ、最初の札の左が空いていた。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";
import { liftBleedingScrolls } from "../src/html-bleed-scroll.ts";

const snapshot = JSON.parse(readFileSync(join(import.meta.dirname, "html", "bleed-scroll.snapshot.json"), "utf8")) as SnapshotBox;

type Node = { type: string; props?: Record<string, unknown>; children?: Node[] };

/** `text` を持つ `type` の部品のうち、いちばん深いものの左の端の位置（窓の左から。縦に積む枠の子は幅いっぱい、幅を決めた子は寄せ方で置く）。 */
function leftOf(doc: Node, text: string, type: string): number | undefined {
  const inset = (padding: unknown, key: "start" | "end"): number => {
    if (typeof padding === "number") return padding;
    if (typeof padding !== "object" || padding === null) return 0;
    const p = padding as Record<string, number>;
    return p[key] ?? p.horizontal ?? 0;
  };
  let found: number | undefined;
  const walk = (node: Node, x: number, width: number): void => {
    const props = node.props ?? {};
    if (node.type === type && JSON.stringify(node).includes(`"${text}"`)) found = x;
    const start = inset(props.padding, "start");
    const inner = width - start - inset(props.padding, "end");
    for (const child of node.children ?? []) {
      const own = typeof child.props?.width === "number" ? child.props.width : inner;
      const centred = node.type === "column" && props.alignment === "center";
      walk(child, x + start + (centred ? (inner - own) / 2 : 0), own);
    }
  };
  walk(doc, 0, 390);
  return found;
}

test("margin で狭めた入れ物の中で負の margin で張り出した横の列は、窓の左の端から始まる", () => {
  const body = htmlToDocument(snapshot).document.body as Node;
  assert.equal(leftOf(body, "Morning tea set", "scroll"), 0);
  // 見出しは入れ物の中身の位置のまま。
  assert.equal(leftOf(body, "Fresh arrivals", "text"), 20);
});

test("left: 50% と translateX(-50%) で窓の幅に出した横の列も、窓の左の端から始まる", () => {
  const body = htmlToDocument(snapshot).document.body as Node;
  assert.equal(leftOf(body, "Kitchen corner", "scroll"), 0);
  assert.equal(leftOf(body, "Shop by room", "text"), 20);
});

test("張り出した列の兄弟が地を描くときは、広げると見た目が変わるので動かさない", () => {
  const paint = (box: SnapshotBox): SnapshotBox => ({
    ...box,
    children: box.children.map((c) => (c.name === "div.stack" ? { ...c, children: c.children.map((k) => (k.kind === "text" ? { ...k, style: { ...k.style, "background-color": "rgb(255, 0, 0)" } } : k)) } : paint(c))),
  });
  const painted = paint(snapshot);
  const lifted = liftBleedingScrolls(painted);
  const stack = (root: SnapshotBox): SnapshotBox | undefined => {
    if (root.name === "div.stack") return root;
    for (const c of root.children) {
      const hit = stack(c);
      if (hit !== undefined) return hit;
    }
    return undefined;
  };
  assert.equal(stack(lifted)?.x, stack(painted)?.x);
  // 地が無ければ広げる（このテストが何もしない実装で通らないことの確かめ）。
  assert.equal(stack(liftBleedingScrolls(snapshot))?.x, 0);
});

test("同じ grid のセルに小さなボタンを先に重ね、下に真ん中寄せの棒を置いた列も、窓の左の端から始まる", () => {
  const result = htmlToDocument(snapshot);
  const body = result.document.body as Node;
  assert.equal(leftOf(body, "Picnic basket", "scroll"), 0);
  // 列は重ねる層（absolute）にならず、セルの流れに残る。
  assert.doesNotMatch(JSON.stringify(result.warnings), /div\.shelf[^"]*absolute/);
});

test("窓の外まで出た列は、窓の端までしか持ち上げない（兄弟の中身がずれない）", () => {
  const style = (extra: Record<string, string>): Record<string, string> => ({ display: "block", ...extra });
  const heading: SnapshotBox = { tag: "h2", name: "h2", kind: "text", text: "Fresh arrivals", x: 20, y: 0, width: 350, height: 24, style: style({}), children: [] };
  const card: SnapshotBox = { tag: "div", name: "div.card", kind: "element", x: -20, y: 36, width: 240, height: 160, style: style({ "background-color": "rgb(244, 243, 236)" }), children: [] };
  const shelf: SnapshotBox = { tag: "div", name: "div.shelf", kind: "element", x: -20, y: 36, width: 430, height: 160, style: { display: "flex", "overflow-x": "auto", "margin-left": "-40px", "margin-right": "-40px" }, children: [card] };
  const inner: SnapshotBox = { tag: "div", name: "div.inner", kind: "element", x: 20, y: 0, width: 350, height: 196, style: style({}), children: [heading, shelf] };
  const outer: SnapshotBox = { tag: "div", name: "div.padded", kind: "element", x: 0, y: 0, width: 390, height: 196, style: style({ "padding-left": "20px", "padding-right": "20px" }), children: [inner] };
  const root: SnapshotBox = { tag: "body", name: "body", kind: "element", x: 0, y: 0, width: 390, height: 196, viewportWidth: 390, viewportHeight: 800, style: style({}), children: [outer] };
  const lifted = liftBleedingScrolls(root);
  const find = (b: SnapshotBox, name: string): SnapshotBox | undefined => (b.name === name ? b : b.children.map((c) => find(c, name)).find((x) => x !== undefined));
  const pad = (b: SnapshotBox | undefined): number => Number.parseFloat(b?.style["padding-left"] ?? "0");
  // 入れ物は窓の左の端（0）までで止まり、見出しの中身は 20 のまま。
  assert.equal(find(lifted, "div.inner")?.x, 0);
  const h = find(lifted, "h2");
  assert.equal((h?.x ?? 0) + pad(h), 20);
});
