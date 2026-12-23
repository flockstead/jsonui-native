// 横並びの主軸の揃え（justify-content）の写し方。架空の HTML の総当たり（カードの台と見出しの列）で、両端揃え・末尾揃えの形が崩れたもの。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { mainAlign } from "../src/html-geometry.ts";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";
import type { Json, JsonObject } from "../src/json.ts";
import { createValidator } from "../src/validate.ts";

const repo = join(import.meta.dirname, "..", "..", "..");
const validate = createValidator(JSON.parse(readFileSync(join(repo, "schema", "jsonui.schema.json"), "utf8")) as Json);
const box = (partial: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 390, height: 100, style: {}, children: [], ...partial });
const text = (t: string, x: number, width: number): SnapshotBox => box({ kind: "text", tag: "h3", name: "h3", text: t, x, width, height: 40, style: { "font-size": "15px" } });
const body = (children: SnapshotBox[]): SnapshotBox => box({ tag: "body", name: "body", height: 800, viewportWidth: 390, viewportHeight: 800, children });
const props = (n: JsonObject | undefined): JsonObject => (n?.props ?? {}) as JsonObject;

/** 幅 76 の台と見出しの列を、枠（左右の余白 14、中身 362）の中に描いた位置で並べる。 */
function card(justify: string, column: { x: number; width: number; grow?: boolean }, thumbX = 14): JsonObject {
  const thumb = box({ name: "div.thumb", x: thumbX, width: 76, height: 76, style: { "background-color": "rgb(238, 238, 238)" } });
  const title = box({ name: "div.title", x: column.x, width: column.width, height: 40, style: column.grow ? { "flex-grow": "1" } : {}, children: [text("雨の日に読む本の棚を作ってみた話", column.x, column.width)] });
  const article = box({ tag: "article", name: "article", x: 14, width: 362, height: 76, style: { display: "flex", "justify-content": justify, "column-gap": "12px", "align-items": "flex-start" }, children: [thumb, title] });
  const { document } = htmlToDocument(body([box({ name: "div.list", height: 76, style: { "padding-left": "14px", "padding-right": "14px" }, children: [article] })]));
  assert.deepEqual(validate(document), []);
  const find = (v: unknown): JsonObject | undefined => {
    if (v === null || typeof v !== "object") return undefined;
    const o = v as JsonObject;
    if (o.type === "row") return o;
    for (const c of (o.children as JsonObject[] | undefined) ?? []) {
      const r = find(c);
      if (r !== undefined) return r;
    }
    return find(o.body);
  };
  const row = find(document);
  assert.ok(row !== undefined, JSON.stringify(document));
  return row;
}
const types = (row: JsonObject): string[] => (row.children as JsonObject[]).map((k) => k.type as string);

test("両端揃えでも伸びる子が残りを取れば、揃えは効かないので子の間の間隔を残す（間隔が消えて見出しが左へ寄らない）", () => {
  const row = card("space-between", { x: 102, width: 274, grow: true });
  assert.equal(props(row).spacing, 12, JSON.stringify(row));
  assert.deepEqual(types(row), ["column", "column"]);
  assert.equal(props((row.children as JsonObject[])[1]).width, "fill");
});

test("両端揃えで幅の決まった列が右の端に寄っただけなら、列は描いた幅のまま、間に spacer を置く（幅いっぱいに広げない）", () => {
  const row = card("space-between", { x: 176, width: 200 });
  assert.deepEqual(types(row), ["column", "spacer", "column"], JSON.stringify(row));
  assert.equal(props((row.children as JsonObject[])[2]).width, 200);
});

test("両端揃えで子の間が CSS の間隔のまま端まで届いていれば、今までどおり文字の列が残りを取る", () => {
  const row = card("space-between", { x: 102, width: 274 });
  assert.equal(props((row.children as JsonObject[]).at(-1)).width, "fill", JSON.stringify(row));
});

for (const justify of ["flex-end", "flow-end", "end", "safe flex-end"]) {
  test(`末尾揃え（${justify}）は、先頭に spacer を置いて右に寄せる`, () => {
    const row = card(justify, { x: 176, width: 200 }, 88);
    assert.equal(types(row)[0], "spacer", JSON.stringify(row));
    // 子の間の間隔は、子をまとめた枠に移る（spacer との間を 0 にする）。
    const group = (row.children as JsonObject[])[1]!;
    assert.equal(props(group).spacing, 12, JSON.stringify(row));
    assert.equal(props((group.children as JsonObject[])[1]).width, 200);
  });
}

test("主軸の揃えの読み方：safe・unsafe を外し、Chromium の flow-end も末尾", () => {
  assert.equal(mainAlign("flow-end"), "MAX");
  assert.equal(mainAlign("unsafe center"), "CENTER");
  assert.equal(mainAlign("safe space-between"), "SPACE_BETWEEN");
  assert.equal(mainAlign("normal"), "MIN");
  assert.equal(mainAlign(undefined), "MIN");
});

test("逆向きの並び（*-reverse）では、flex-start・flex-end と既定が主軸の向きで逆になる（start・end・left・right は変わらない）", () => {
  assert.equal(mainAlign("flex-start", true), "MAX");
  assert.equal(mainAlign("normal", true), "MAX");
  assert.equal(mainAlign(undefined, true), "MAX");
  assert.equal(mainAlign("flex-end", true), "MIN");
  assert.equal(mainAlign("flow-end", true), "MIN");
  assert.equal(mainAlign("start", true), "MIN");
  assert.equal(mainAlign("end", true), "MAX");
  assert.equal(mainAlign("left", true), "MIN");
  assert.equal(mainAlign("right", true), "MAX");
  assert.equal(mainAlign("center", true), "CENTER");
  assert.equal(mainAlign("flex-start"), "MIN");
});
