// 重ねた文字の寄せる辺（html-stretch.ts の textSide）。実在のページを一括で取り込んで、写真のカードの下に左 15px・右 2px で張った
// absolute の名前の札が、近い辺（右）に寄せられて左揃えの文字がカードの右の端まで動いていたもの。
import assert from "node:assert/strict";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";

type Out = { type?: string; props?: Record<string, unknown>; children?: Out[] };
const box = (p: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 200, height: 200, style: { display: "block" }, children: [], ...p });

/** 幅 200 のカード（relative）の下に、左 15・右 2 で張った幅 183 の札。文字は幅 60。 */
function page(align: string | undefined): SnapshotBox {
  const style: Record<string, string> = { display: "block", position: "absolute", "font-size": "15px" };
  if (align !== undefined) style["text-align"] = align;
  const label = box({ kind: "text", name: "div.label", text: "なまえ", x: 15, y: 170, width: 183, height: 20, textWidth: 60, style });
  const card = box({ name: "a.card", style: { display: "block", position: "relative", "background-color": "rgb(240, 240, 240)" }, children: [label] });
  return box({ tag: "body", name: "body", width: 390, viewportWidth: 390, viewportHeight: 800, children: [card] });
}

/** 札の文字を包む重ねの層（stack）。 */
function layerOf(root: SnapshotBox): Out {
  const find = (n: Out): Out | undefined =>
    n.type === "stack" && (n.children ?? []).some((c) => c.type === "text" && c.props?.text === "なまえ") ? n : (n.children ?? []).map(find).find((x) => x !== undefined);
  const layer = find(htmlToDocument(root).document.body as unknown as Out);
  assert.ok(layer !== undefined, "札の層が無い");
  return layer;
}

test("左揃えの文字より広い札は、近い右の辺でなく左の辺に寄せる", () => {
  const props = layerOf(page("left")).props ?? {};
  assert.equal(props.alignment, "bottomStart");
  assert.deepEqual(props.padding, { start: 15, bottom: 10 });
});

test("右揃えの札は右の辺に寄せる", () => {
  const props = layerOf(page("right")).props ?? {};
  assert.equal(props.alignment, "bottomEnd");
  assert.deepEqual(props.padding, { end: 2, bottom: 10 });
});
