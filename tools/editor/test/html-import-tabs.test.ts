// JS のタブ（role="tab" と aria-controls で指す role="tabpanel"）を、画面の state・setState・visible に写す（#786）。
// test/html/tabs.html を Chromium で描いた結果（tabs.snapshot.json。描き直しは scripts/html-snapshots.ts）を取り込む。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";
import type { Json, JsonObject } from "../src/json.ts";
import { createValidator } from "../src/validate.ts";

const validate = createValidator(JSON.parse(readFileSync(join(import.meta.dirname, "..", "..", "..", "schema", "jsonui.schema.json"), "utf8")) as Json);
const snapshot = (): SnapshotBox => JSON.parse(readFileSync(join(import.meta.dirname, "html", "tabs.snapshot.json"), "utf8")) as SnapshotBox;

/** 文字（text の props.text）を持つノードと、その祖先の列を、文字から引けるようにする。 */
function byText(doc: unknown): Map<string, JsonObject[]> {
  const found = new Map<string, JsonObject[]>();
  const walk = (v: unknown, chain: JsonObject[]): void => {
    if (Array.isArray(v)) v.forEach((x) => walk(x, chain));
    else if (v !== null && typeof v === "object") {
      const o = v as JsonObject;
      const next = typeof o.type === "string" ? [...chain, o] : chain;
      const t = (o.props as JsonObject | undefined)?.text;
      if (typeof t === "string") found.set(t, next);
      for (const [k, x] of Object.entries(o)) if (k !== "props") walk(x, next);
    }
  };
  walk(doc, []);
  return found;
}
const onTapOf = (chain: JsonObject[] | undefined): Json | undefined => [...(chain ?? [])].reverse().find((n) => n.onTap !== undefined)?.onTap;
const visibleOf = (chain: JsonObject[] | undefined): Json[] => (chain ?? []).flatMap((n) => (n.visible === undefined ? [] : [n.visible]));

test("タブは押すと state に番号を書き、板は番号が合うときだけ出す。初めの値は選ばれていたタブ", () => {
  const { document, warnings } = htmlToDocument(snapshot());
  assert.deepEqual(validate(document), []);
  assert.deepEqual((document.state as JsonObject).tab1, 1);
  const nodes = byText(document);
  assert.deepEqual(onTapOf(nodes.get("新着")), { type: "setState", path: "tab1", value: 0 });
  assert.deepEqual(onTapOf(nodes.get("人気")), { type: "setState", path: "tab1", value: 1 });
  assert.deepEqual(onTapOf(nodes.get("セール")), { type: "setState", path: "tab1", value: 2 });
  // 隠れていた板（hidden・display:none のクラス）も出して読み、どれも条件付きで入る。
  assert.deepEqual(visibleOf(nodes.get("新着の中身")), ["${state.tab1 == 0}"]);
  assert.deepEqual(visibleOf(nodes.get("人気の中身")), ["${state.tab1 == 1}"]);
  assert.deepEqual(visibleOf(nodes.get("セールの中身")), ["${state.tab1 == 2}"]);
  assert.ok(warnings.some((w) => w.message.startsWith("タブは押すと板を切り替える state にした")), JSON.stringify(warnings));
});

test("指す板が無いタブ・ほかの組と同じ板を指すタブの組は、タブにしない", () => {
  const { document } = htmlToDocument(snapshot());
  const nodes = byText(document);
  assert.equal(onTapOf(nodes.get("指す板が無い")), undefined);
  assert.equal(onTapOf(nodes.get("人気をもう一度")), undefined);
  assert.equal((document.state as JsonObject).tab2, undefined);
  assert.deepEqual(visibleOf(nodes.get("本文")), []);
});

test("選ばれたタブが無ければ初めの値は 0", () => {
  const tab = (index: number): SnapshotBox => ({ tag: "button", name: "button", kind: "text", text: `タブ ${index}`, x: 16 + index * 80, y: 16, width: 70, height: 30, style: { "font-size": "14px" }, children: [], tab: { group: 0, index, selected: false } });
  const panel = (index: number): SnapshotBox => ({ tag: "div", name: `div.p${index}`, kind: "element", x: 0, y: 60 + index * 40, width: 390, height: 40, style: {}, children: [{ tag: "p", name: "p", kind: "text", text: `板 ${index}`, x: 16, y: 70 + index * 40, width: 100, height: 20, style: { "font-size": "14px" }, children: [] }], panel: { group: 0, index } });
  const list: SnapshotBox = { tag: "div", name: "div.tabs", kind: "element", x: 0, y: 16, width: 390, height: 30, style: { display: "flex" }, children: [tab(0), tab(1)] };
  const body: SnapshotBox = { tag: "body", name: "body", kind: "element", x: 0, y: 0, width: 390, height: 800, viewportWidth: 390, viewportHeight: 800, style: {}, children: [list, panel(0), panel(1)] };
  const { document } = htmlToDocument(body);
  assert.deepEqual(validate(document), []);
  assert.deepEqual((document.state as JsonObject).tab1, 0);
  assert.deepEqual(visibleOf(byText(document).get("板 1")), ["${state.tab1 == 1}"]);
});
