// 画面の外へ引っ込めた fixed・absolute の要素（開く前のメニューの引き出しなど）の見分け方。実在のページを一括で取り込んで、
// 左の外に置いた引き出しの中の、横に並んだ 2 段目の板が窓に重なるため「画面の中」とみなされ、白い板が本文を覆っていたもの。
import assert from "node:assert/strict";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";

const box = (partial: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 390, height: 100, style: {}, children: [], ...partial });
const text = (t: string, x: number, y: number): SnapshotBox => box({ kind: "text", tag: "span", name: "span", text: t, x, y, width: 200, height: 20, style: { "font-size": "16px" } });
const body = (children: SnapshotBox[]): SnapshotBox => box({ tag: "body", name: "body", height: 800, viewportWidth: 390, viewportHeight: 800, children });

/** 左の外（x = -390）に置いた引き出し。中の 2 段目の板（x = 0）は、overflow で切り取る枠の中にある。 */
function drawer(overflow: Record<string, string>): SnapshotBox {
  const tier2 = box({ name: "div.tier-2", x: 0, y: 80, height: 700, style: { "background-color": "rgb(255, 255, 255)" }, children: [text("2 段目のメニュー", 16, 100)] });
  const tier1 = box({ name: "div.tier-1", x: -390, y: 80, height: 700, children: [text("1 段目のメニュー", -374, 100)] });
  const tiers = box({ name: "div.tiers", x: -390, y: 80, height: 700, style: { display: "flex", ...overflow }, children: [tier1, tier2] });
  return box({ name: "div.drawer", x: -390, y: 0, height: 800, style: { position: "fixed", "background-color": "rgb(255, 255, 255)" }, children: [tiers] });
}

const texts = (doc: unknown): string[] => [...JSON.stringify(doc).matchAll(/"text":"([^"]*)"/g)].map((m) => m[1]!);

test("切り取る枠の中だけが窓に重なる、画面の外の引き出しは取り込まない", () => {
  for (const overflow of [{ "overflow-x": "hidden", "overflow-y": "hidden" } as Record<string, string>, { "overflow-x": "hidden" }, { "overflow-y": "scroll" }, { "overflow-x": "clip" }]) {
    const { document, warnings } = htmlToDocument(body([text("本文", 16, 200), drawer(overflow)]));
    assert.deepEqual(texts(document), ["本文"], JSON.stringify(overflow));
    assert.ok(warnings.some((w) => w.path === "body / div.drawer" && w.message.startsWith("画面の外に置いた fixed")), JSON.stringify(overflow));
  }
});

test("切り取らない枠なら、窓に重なる子は見えているので取り込む", () => {
  for (const overflow of [{} as Record<string, string>, { "overflow-x": "visible", "overflow-y": "visible" }, { "overflow-y": "clip" }]) {
    const { document } = htmlToDocument(body([text("本文", 16, 200), drawer(overflow)]));
    assert.ok(texts(document).includes("2 段目のメニュー"), JSON.stringify(overflow));
  }
});
