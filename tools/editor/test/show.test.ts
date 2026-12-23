import assert from "node:assert/strict";
import { test } from "node:test";
import type { JsonObject } from "../src/json.ts";
import { conditionText, conditionValue, isCondition, transitionParts, transitionValue, transitionWorksIn, withShow } from "../src/show.ts";
import { parentOf } from "../src/tree.ts";

test("条件の欄は式の中身だけを出し、書くときに ${} で包む", () => {
  assert.equal(conditionText(undefined), "");
  assert.equal(conditionText("${state.open}"), "state.open");
  assert.equal(conditionText("${data.items.value.count > 0}"), "data.items.value.count > 0");
  assert.equal(conditionText(true), "true");
  assert.equal(conditionText(false), "false");
  assert.equal(conditionText(null), "null");
  // 2 つの式が並ぶもの・文字と混ざるものは、包みを外さない（外すと別の式に読める）。
  assert.equal(conditionText("${a} ${b}"), "${a} ${b}");
  assert.equal(conditionText("あ${a}"), "あ${a}");
  // 文字列リテラルの中の } で式が切れない。
  assert.equal(conditionText("${state.name == '}'}"), "state.name == '}'");

  assert.equal(conditionValue(""), undefined);
  assert.equal(conditionValue("   "), undefined);
  assert.equal(conditionValue("state.open"), "${state.open}");
  assert.equal(conditionValue(" state.open "), "${state.open}");
  assert.equal(conditionValue("true"), true);
  assert.equal(conditionValue("false"), false);
  assert.equal(conditionValue("${a} ${b}"), "${a} ${b}");
  assert.equal(conditionValue("state.name == 'こんにちは❤️'"), "${state.name == 'こんにちは❤️'}");
});

test("欄の文字と書く値は行き来しても変わらない", () => {
  for (const visible of ["${state.open}", "${!state.open}", "${state.tab == 'が'}", "${a} ${b}", true, false]) {
    assert.deepEqual(conditionValue(conditionText(visible)), visible);
  }
});

test("読めない式は書かない（打っている途中）", () => {
  assert.equal(isCondition(""), true);
  assert.equal(isCondition("state.open"), true);
  assert.equal(isCondition("!state.open && env.appVersion >= 120"), true);
  assert.equal(isCondition("isEmpty(data.orders.value.items)"), true);
  assert.equal(isCondition("true"), true);
  assert.equal(isCondition("state."), false);
  assert.equal(isCondition("state.open &&"), false);
  assert.equal(isCondition("(state.open"), false);
  assert.equal(isCondition("${a} ${state.}"), false);
  assert.equal(isCondition("x".repeat(2048)), true);
  assert.equal(isCondition("x".repeat(2049)), false);
});

test("出入りの動きを欄に分ける", () => {
  assert.equal(transitionParts(undefined), "none");
  assert.equal(transitionParts(null), "none");
  assert.deepEqual(transitionParts("fade"), { type: "fade" });
  assert.deepEqual(transitionParts({ type: "slide", edge: "start", duration: 200 }), { type: "slide", edge: "start", duration: 200 });
  assert.deepEqual(transitionParts({ type: "scale", curve: null }), { type: "scale" });
  // 欄で扱えないものは "other"（詳細の JSON で直す）。
  assert.equal(transitionParts("Fade"), "other");
  assert.equal(transitionParts("${state.t}"), "other");
  assert.equal(transitionParts({ edge: "top" }), "other");
  assert.equal(transitionParts({ type: "fade", delay: 1 }), "other");
  assert.equal(transitionParts(3), "other");
});

test("出入りの動きを書く（種類だけなら名前）", () => {
  assert.equal(transitionValue(null), undefined);
  assert.equal(transitionValue({ type: "fade" }), "fade");
  assert.equal(transitionValue({ type: "slide", edge: undefined }), "slide");
  assert.deepEqual(transitionValue({ type: "slide", edge: "top" }), { type: "slide", edge: "top" });
  // slide でない種類に替えたら edge は書かない。
  assert.equal(transitionValue({ type: "fade", edge: "top" }), "fade");
  assert.deepEqual(transitionValue({ type: "scale", duration: 0, curve: "spring" }), { type: "scale", duration: 0, curve: "spring" });
  assert.deepEqual(transitionValue({ type: "slide", edge: "end", duration: 10000 }), { type: "slide", edge: "end", duration: 10000 });
});

test("visible・transition を差し替える（順を保ち、条件を外すと動きも外す）", () => {
  const node = { type: "text", props: { text: "在庫わずか" }, visible: "${state.low}", transition: "fade", onTap: [] } as JsonObject & { type: string };
  assert.deepEqual(Object.keys(withShow(node, { visible: "${state.few}" })), ["type", "props", "visible", "transition", "onTap"]);
  assert.deepEqual(withShow(node, { transition: undefined }), { type: "text", props: { text: "在庫わずか" }, visible: "${state.low}", onTap: [] });
  assert.deepEqual(withShow(node, { visible: undefined }), { type: "text", props: { text: "在庫わずか" }, onTap: [] });
  assert.deepEqual(Object.keys(withShow({ type: "text" }, { visible: true })), ["type", "visible"]);
  // 元のノードは変えない。
  assert.equal(node.visible, "${state.low}");
  assert.equal(node.transition, "fade");
});

test("出入りの動きが効く親か", () => {
  for (const type of ["column", "row", "stack", "scroll"]) assert.equal(transitionWorksIn(type, "children"), true);
  assert.equal(transitionWorksIn("marquee", "children"), false);
  assert.equal(transitionWorksIn("list", "template"), false);
  assert.equal(transitionWorksIn("async", "content"), false);
  assert.equal(transitionWorksIn(null, null), true);
});

test("親の種類と置き場所", () => {
  const root = { type: "column", children: [{ type: "list", template: { type: "text" } }] };
  assert.equal(parentOf(root, []), null);
  assert.deepEqual(parentOf(root, [{ slot: "children", index: 0 }]), { type: "column", slot: "children" });
  assert.deepEqual(parentOf(root, [{ slot: "children", index: 0 }, { slot: "template" }]), { type: "list", slot: "template" });
  assert.equal(parentOf(root, [{ slot: "children", index: 5 }, { slot: "template" }]), null);
});

test("appear を差し替える（条件を外しても残す。書き方は transition と同じ）", () => {
  const node = { type: "column", visible: "${state.open}", transition: "fade", appear: { type: "slide", duration: 600 } } as JsonObject & { type: string };
  assert.deepEqual(withShow(node, { visible: undefined }), { type: "column", appear: { type: "slide", duration: 600 } });
  assert.deepEqual(withShow(node, { appear: transitionValue({ type: "scale" }) }), { type: "column", visible: "${state.open}", transition: "fade", appear: "scale" });
  assert.deepEqual(withShow({ type: "text" }, { appear: transitionValue({ type: "slide", edge: "start" }) }), { type: "text", appear: { type: "slide", edge: "start" } });
  assert.deepEqual(withShow(node, { appear: undefined }), { type: "column", visible: "${state.open}", transition: "fade" });
  assert.deepEqual(transitionParts("せり上がり"), "other");
});

test("条件の欄: 式にならない文字（余分な }）は書かない（包むと「式 + 文字」の文字列になり、偽でも出る条件に化ける）", () => {
  // 'state.open}' を ${…} で包むと "${state.open}}" になり、評価すると文字列 "false}" で、visible は文字列なら偽にならない。
  assert.equal(isCondition("state.open}"), false);
  assert.equal(isCondition("state.open }"), false);
  // 文字列リテラルの中の } は式の一部（書ける）。
  assert.equal(isCondition("state.name == '}'"), true);
});
