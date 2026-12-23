// ヒーローの写真・地の上の文字の地を崩さない取り込みのテスト（#790）。
import assert from "node:assert/strict";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";
import type { JsonObject } from "../src/json.ts";

const box = (partial: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 390, height: 100, style: {}, children: [], ...partial });
const page = (...children: SnapshotBox[]): SnapshotBox => box({ tag: "body", name: "body", height: 800, viewportWidth: 390, viewportHeight: 800, children } as Partial<SnapshotBox>);
const heading = (text: string, y: number): SnapshotBox => box({ tag: "h2", name: "h2", kind: "text", x: 16, y, width: 300, height: 40, text, style: { color: "rgb(255, 255, 255)" } } as Partial<SnapshotBox>);

/** 木の中で条件に合うノード。 */
function find(value: unknown, match: (node: JsonObject) => boolean): JsonObject[] {
  const out: JsonObject[] = [];
  const walk = (v: unknown): void => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v !== null && typeof v === "object") {
      const o = v as JsonObject;
      if (match(o)) out.push(o);
      Object.values(o).forEach(walk);
    }
  };
  walk(value);
  return out;
}

test("重ねたグラデーションの地（透ける放射＋不透明な斜め）は、不透明な層を地にして白い文字が白い地に乗らない", () => {
  const hero = box({
    name: "section.hero",
    height: 400,
    style: {
      "background-image": "radial-gradient(120% 60% at 50% 0%, rgba(255, 255, 255, 0.1), rgba(0, 0, 0, 0) 62%), linear-gradient(135deg, rgb(60, 5, 8) 0%, rgb(180, 22, 30) 100%)",
      "background-size": "auto, auto",
      "background-color": "rgb(20, 0, 0)",
      color: "rgb(255, 255, 255)",
    },
    children: [heading("冬のギフト", 40)],
  });
  const { document, warnings } = htmlToDocument(page(hero));
  const grounds = find(document.body, (n) => JSON.stringify((n.props as JsonObject | undefined)?.background ?? null).includes("#3C0508"));
  assert.equal(grounds.length, 1, JSON.stringify(document.body));
  assert.ok(JSON.stringify(grounds[0]).includes("冬のギフト"));
  assert.ok(warnings.some((w) => w.message.includes("グラデーション 1 枚")), JSON.stringify(warnings));
  // 描いた層は不透明なので、下の単色が描けないという知らせは出さない（単色は見えない）。
  assert.ok(!warnings.some((w) => w.message.includes("下の単色")), JSON.stringify(warnings));
  assert.ok(!warnings.some((w) => w.message.includes("重ねた背景（複数")), JSON.stringify(warnings));
});

test("透明（opacity: 0）のインラインの svg は、透明のまま写す（地の色が写真と文字を覆わない）", () => {
  const markup = '<svg xmlns="http://www.w3.org/2000/svg" style="background-color: rgb(254, 255, 245)" width="190" height="240"><path d="" /></svg>';
  const area = box({ tag: "svg", name: "svg.element_area", x: 0, y: 0, width: 190, height: 240, style: { opacity: "0", "background-color": "rgb(254, 255, 245)" }, svg: markup } as Partial<SnapshotBox>);
  const visible = box({ tag: "svg", name: "svg.icon", x: 0, y: 250, width: 24, height: 24, style: { opacity: "0.5" }, svg: '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><path d="M0 0h24v24H0z" /></svg>' } as Partial<SnapshotBox>);
  const solid = box({ tag: "svg", name: "svg.solid", x: 0, y: 280, width: 24, height: 24, svg: '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><path d="M0 0h24v24H0z" /></svg>' } as Partial<SnapshotBox>);
  const { document } = htmlToDocument(page(box({ name: "div.cards", height: 320, children: [area, visible, solid] })));
  const images = find(document.body, (n) => n.type === "image" && String((n.props as JsonObject).url ?? "").startsWith("data:image/svg+xml"));
  assert.deepEqual(images.map((n) => (n.props as JsonObject).opacity ?? null), [0, 0.5, null], JSON.stringify(images));
});
