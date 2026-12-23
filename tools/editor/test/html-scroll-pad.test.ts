// 横を切る枠の左右の余白に次の札を覗かせるカルーセル（html-scroll-pad.ts）。実在のページを一括で取り込んで、余白の内側の幅（257px）の
// 横の scroll になり、右の余白（116px）に見えていた 3 枚目から先の札が切れて見えなくなっていたもの。
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";
import { createValidator } from "../src/validate.ts";

type Out = { type?: string; props?: Record<string, unknown>; children?: Out[] };
const box = (p: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 390, height: 200, style: { display: "block" }, children: [], ...p });
const card = (i: number): SnapshotBox =>
  box({ kind: "text", tag: "li", name: "li.card", text: `商品 ${i}`, x: 16 + i * 133, width: 125, style: { display: "list-item", "font-size": "14px", "background-color": "rgb(240, 240, 240)" } });

function page(overflow: string, listStyle: SnapshotBox["style"] = {}, band: Partial<SnapshotBox> = {}, trackStyle: SnapshotBox["style"] = {}): SnapshotBox {
  const list = box({ tag: "ul", name: "ul.list", x: 16, width: 257.5, style: { display: "flex", "column-gap": "8px", ...listStyle }, children: Array.from({ length: 6 }, (_, i) => card(i)), ...band });
  const track = box({ name: "div.track", style: { display: "block", "overflow-x": overflow, "padding-left": "16px", "padding-right": "116.5px", ...trackStyle }, children: [list] });
  return box({ tag: "body", name: "body", viewportWidth: 390, viewportHeight: 800, children: [track] });
}

function all(node: Out, out: Out[] = []): Out[] {
  out.push(node);
  for (const c of node.children ?? []) all(c, out);
  return out;
}

test("横を切る枠の左右の余白は、中の横の scroll の中身の余白に移す（scroll は枠の幅いっぱい）", () => {
  const nodes = all(htmlToDocument(page("hidden")).document.body as unknown as Out);
  const scroll = nodes.find((n) => n.type === "scroll" && n.props?.axis === "horizontal");
  assert.ok(scroll, "横の scroll が無い");
  assert.equal(scroll.props?.width, "fill");
  assert.deepEqual(scroll.children?.[0]?.props?.padding, { start: 16, end: 116.5 });
  const holder = nodes.find((n) => n.children?.includes(scroll));
  assert.equal(holder?.props?.padding, undefined, JSON.stringify(holder?.props));
});

test("帯が中身より狭くても、scroll は枠の幅いっぱいにし、スキーマに通る", () => {
  const { document } = htmlToDocument(page("hidden", {}, { width: 200 }));
  const scroll = all(document.body as unknown as Out).find((n) => n.type === "scroll" && n.props?.axis === "horizontal");
  assert.equal(scroll?.props?.width, "fill");
  const validate = createValidator(JSON.parse(readFileSync(new URL("../../../schema/sdui.schema.json", import.meta.url), "utf8")));
  assert.deepEqual(validate(document), []);
});

const KEPT: Array<[string, SnapshotBox]> = [
  ["枠が横を切らない", page("visible")],
  ["帯が地の色を描く", page("hidden", { "background-color": "rgb(255, 0, 0)" })],
  ["帯がグラデーションを描く", page("hidden", { "background-image": "linear-gradient(rgb(255, 0, 0), rgb(0, 0, 255))" })],
  ["帯が自分で横に送る", page("hidden", { "overflow-x": "auto" })],
  ["帯が自分で横を切る", page("hidden", { "overflow-x": "hidden" })],
  ["帯を真ん中に寄せた", page("hidden", {}, { x: 95, width: 200 }, { display: "flex", "justify-content": "center" })],
];
for (const [name, snapshot] of KEPT) {
  test(`余白を枠に残す: ${name}`, () => {
    const scroll = all(htmlToDocument(snapshot).document.body as unknown as Out).find((n) => n.type === "scroll" && n.props?.axis === "horizontal");
    const padding = scroll?.children?.[0]?.props?.padding as { start?: number } | undefined;
    assert.equal(padding?.start, undefined);
  });
}
