// タグ・札の幅の写し方（html-geometry.ts の hugSingleLineTexts）。実在のページを一括で取り込んで、横に並ぶタグ（地の色のある札の中に 1 行の文字）
// が描いた幅に決まり、プレビュー・端末の字がブラウザより少し広いだけで札の中で 1 字ずつ折れていた（「Pytho / n」）。
import assert from "node:assert/strict";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";
import type { JsonObject } from "../src/json.ts";
import type { FigmaNode } from "../../figma-plugin/src/figma-tree.ts";
import { hugSingleLineTexts } from "../src/html-geometry.ts";

const box = (partial: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 390, height: 100, style: { display: "block" }, children: [], ...partial });
const body = (children: SnapshotBox[]): SnapshotBox => box({ tag: "body", name: "body", height: 800, viewportWidth: 390, viewportHeight: 800, children });
const label = (t: string, x: number, y: number, width: number, height = 21): SnapshotBox =>
  box({ kind: "text", tag: "span", name: "span", text: t, x, y, width, height, style: { display: "block", "font-size": "14px", "line-height": "21px" } });

/** 地の色（`background`）のある札。外の枠（幅を持つ）→ 札（幅いっぱい・地の色・余白 6）→ 文字。 */
function chip(t: string, x: number, y: number, width: number, background = "rgb(237, 238, 238)"): SnapshotBox {
  const inner = box({ name: "div.chip", x, y, width, height: 21, style: { display: "block", "background-color": background, "padding-left": "6px", "padding-right": "6px" }, children: [label(t, x + 6, y, width - 12)] });
  return box({ tag: "a", name: "a.tag", x, y, width, height: 21, style: { display: "block" }, children: [inner] });
}

function nodes(value: unknown): JsonObject[] {
  const out: JsonObject[] = [];
  const walk = (n: unknown): void => {
    if (Array.isArray(n)) n.forEach(walk);
    else if (n !== null && typeof n === "object") {
      out.push(n as JsonObject);
      Object.values(n as JsonObject).forEach(walk);
    }
  };
  walk(value);
  return out;
}
const props = (n: JsonObject | undefined): JsonObject => (n?.props as JsonObject | undefined) ?? {};
/** `t` の文字を子孫に持つ枠の幅を、外から順に。 */
function widthsAround(document: unknown, t: string): unknown[] {
  return nodes(document).filter((n) => n.type === "column" && JSON.stringify(n).includes(`"text":"${t}"`) && !JSON.stringify(n).includes('"type":"row"')).map((n) => props(n).width);
}

test("横並びのタグ（地の色の札に 1 行の文字）は、描いた幅に決めず中身なりにする", () => {
  const tags = [chip("Python", 32, 0, 60), chip("AWS", 96, 0, 41), chip("ClaudeCode", 141, 0, 91)];
  const row = box({ name: "div.tags", x: 32, y: 0, width: 326, height: 21, style: { display: "flex", "column-gap": "4px" }, children: tags });
  const { document } = htmlToDocument(body([row]));
  for (const t of ["Python", "AWS", "ClaudeCode"]) assert.ok(!widthsAround(document, t).some((w) => typeof w === "number"), `${t}: ${JSON.stringify(widthsAround(document, t))}`);
});

test("折り返す横並びのタグも、中身なりにする", () => {
  const tags = [chip("初心者", 32, 0, 54), chip("初心者エンジニア", 90, 0, 124), chip("誰でも参加OK", 218, 0, 96), chip("AWS", 32, 25, 41)];
  const row = box({ name: "div.tags", x: 32, y: 0, width: 326, height: 46, style: { display: "flex", "flex-wrap": "wrap", "column-gap": "4px", "row-gap": "4px" }, children: tags });
  const { document } = htmlToDocument(body([row]));
  assert.ok(nodes(document).some((n) => n.type === "row" && props(n).wrap === true));
  for (const t of ["初心者エンジニア", "誰でも参加OK"]) assert.ok(!widthsAround(document, t).some((w) => typeof w === "number"), t);
});

test("地の色の無い枠・2 行の文字・文字が 2 つの札は、変えない", () => {
  const text = (height = 21): FigmaNode => ({ type: "TEXT", name: "t", width: 60, height, fontSize: 14, layoutSizingHorizontal: "FILL" }) as FigmaNode;
  const frame = (children: FigmaNode[], fills: FigmaNode["fills"] = [{ type: "SOLID", color: { r: 0.9, g: 0.9, b: 0.9 } }]): FigmaNode =>
    ({ type: "FRAME", name: "chip", width: 72, height: 21, layoutMode: "VERTICAL", layoutSizingHorizontal: "HUG", fills, children }) as FigmaNode;
  const plain = frame([text()], []);
  const twoLines = frame([text(42)]);
  const pair = frame([text(), text()]);
  for (const node of [plain, twoLines, pair]) {
    assert.equal(hugSingleLineTexts(node), false);
    assert.ok(node.children!.every((k) => k.layoutSizingHorizontal === "FILL"));
  }
  const ok = frame([text()]);
  assert.equal(hugSingleLineTexts(ok), true);
  assert.equal(ok.children![0]!.layoutSizingHorizontal, "HUG");
});

test("中央に揃えた文字の札（幅をそろえたボタンの列）は、描いた幅のまま", () => {
  const button = (t: string, x: number): SnapshotBox => {
    const b = chip(t, x, 0, 80);
    b.children[0]!.children[0]!.style["text-align"] = "center";
    return b;
  };
  const row = box({ name: "div.buttons", x: 32, y: 0, width: 326, height: 21, style: { display: "flex", "column-gap": "4px" }, children: [button("戻る", 32), button("次へ", 116), button("閉じる", 200)] });
  const { document } = htmlToDocument(body([row]));
  for (const t of ["戻る", "次へ", "閉じる"]) assert.ok(widthsAround(document, t).includes(80), `${t}: ${JSON.stringify(widthsAround(document, t))}`);
});
