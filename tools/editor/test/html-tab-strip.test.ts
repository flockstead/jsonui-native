// 横に並べた札をタブの板と読まない（html-tab-strip.ts）。実在のページを一括で取り込んで、カルーセルの部品がページ送りの点を
// role="tab"、札を role="tabpanel" にしていたため、横に送る帯の札が「選ばれたタブのときだけ出す」条件で 1 枚を残して消えていたもの。
import assert from "node:assert/strict";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";
import { sideBySide, untabStrips } from "../src/html-tab-strip.ts";
import type { JsonObject } from "../src/json.ts";

const box = (partial: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 390, height: 100, style: { display: "block" }, children: [], ...partial });
const text = (t: string, x: number, y: number): SnapshotBox => box({ kind: "text", tag: "p", name: "p", text: t, x, y, width: 100, height: 20, style: { display: "block", "font-size": "16px" } });

/** 点（タブ）3 つと、板 3 枚。`row` なら板を横に並べた帯（overflow-x: auto の窓の中）、そうでなければ縦に積んだ板。 */
function page(row: boolean): SnapshotBox {
  const panels = [0, 1, 2].map((i) =>
    box({ name: `li.panel-${i}`, x: row ? 16 + i * 236 : 0, y: row ? 100 : 100 + i * 120, width: row ? 220 : 390, height: 100, panel: { group: 0, index: i }, style: { display: "block", "background-color": "rgb(240, 240, 240)" }, children: [text(`板 ${i + 1}`, row ? 26 + i * 236 : 10, row ? 110 : 110 + i * 120)] }),
  );
  const holder = row
    ? box({ name: "div.window", x: 0, y: 100, width: 390, height: 100, style: { display: "block", "overflow-x": "auto" }, children: [box({ name: "ul.list", x: 0, y: 100, width: 390, height: 100, style: { display: "flex", "column-gap": "16px", "padding-left": "16px" }, children: panels })] })
    : box({ name: "div.panels", x: 0, y: 100, width: 390, height: 360, children: panels });
  const tabs = [0, 1, 2].map((i) => box({ kind: "text", tag: "button", name: "button", text: `タブ ${i + 1}`, x: 10 + i * 120, y: 40, width: 100, height: 30, tab: { group: 0, index: i, selected: i === 0 }, style: { display: "block", "font-size": "14px" } }));
  const list = box({ name: "div.tabs", x: 0, y: 40, width: 390, height: 30, style: { display: "flex" }, children: tabs });
  return box({ tag: "body", name: "body", height: 800, viewportWidth: 390, viewportHeight: 800, children: [list, holder] });
}

/** 文書の中の、出す条件（visible）の付いた枠の数。 */
function conditioned(root: SnapshotBox): number {
  let n = 0;
  (function walk(node: JsonObject): void {
    if (typeof node.visible === "string") n++;
    for (const child of (node.children ?? []) as JsonObject[]) walk(child);
  })(htmlToDocument(root).document.body as JsonObject);
  return n;
}

test("横に重ならずに同じ高さで並ぶ板は帯の札：タブの印を外し、札に出す条件を付けない", () => {
  assert.equal(conditioned(page(true)), 0);
  const out = untabStrips(page(true));
  assert.equal(JSON.stringify(out).includes('"panel"'), false);
  assert.equal(JSON.stringify(out).includes('"tab"'), false);
});

test("縦に積んだ板（本当のタブ）は今までどおり、板ごとに出す条件を付ける", () => {
  assert.equal(conditioned(page(false)), 3);
  const root = page(false);
  assert.equal(untabStrips(root), root, "変えなければ同じオブジェクト");
});

test("sideBySide の境目：重なり 1.5px・高さの差 1.5px までは並び、1 枚だけ・空は並びでない", () => {
  const at = (x: number, y = 0, width = 100) => ({ x, y, width });
  assert.equal(sideBySide([at(0), at(98.5)]), true, "1.5px 重なる");
  assert.equal(sideBySide([at(0), at(98.4)]), false, "1.6px 重なる");
  assert.equal(sideBySide([at(0), at(120, 1.5)]), true, "高さの差 1.5px");
  assert.equal(sideBySide([at(0), at(120, 1.6)]), false, "高さの差 1.6px");
  assert.equal(sideBySide([at(240), at(0), at(120)]), true, "順が入れ替わっていても並べ替えて見る");
  assert.equal(sideBySide([at(0)]), false);
  assert.equal(sideBySide([]), false);
});
