import assert from "node:assert/strict";
import { test } from "node:test";
import type { JsonObject } from "../src/json.ts";
import { editSelection, movedSelection, shortcutOf, type KeyPress } from "../src/shortcuts.ts";
import type { Path } from "../src/tree.ts";
import type { Selection } from "../src/workspace.ts";

const at = (...indices: number[]): Path => indices.map((index) => ({ slot: "children", index }));
const t = (text: string): JsonObject => ({ type: "text", props: { text } });
// column [ 見出し, row [ a, が ] ]
const root = (): JsonObject => ({ type: "column", children: [t("見出し ❤️"), { type: "row", children: [t("a"), t("が")] }] });

const press = (key: string, mods: Partial<KeyPress> = {}): KeyPress => ({ key, code: "", metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, repeat: false, ...mods });
const part = (path: Path, others?: Path[]): Selection => ({ kind: "part", screen: "home", path, ...(others === undefined ? {} : { others }) });
const screen: Selection = { kind: "screen", screen: "home" };
const canvas = { onCanvas: true, hosted: true };

test("取り消し・やり直しは ⌘ でも Ctrl でも、何を選んでいてもよい", () => {
  assert.deepEqual(shortcutOf(press("z", { metaKey: true }), null, canvas), { kind: "undo" });
  assert.deepEqual(shortcutOf(press("Z", { ctrlKey: true, shiftKey: true }), null, canvas), { kind: "redo" });
  assert.deepEqual(shortcutOf(press("y", { ctrlKey: true }), part(at(0)), canvas), { kind: "redo" });
  assert.equal(shortcutOf(press("z"), null, canvas), null);
});

test("Shift+A で包み、⌥⇧A（key が変わるので code で見る）で外す。部品を選んでいなければ何もしない", () => {
  assert.deepEqual(shortcutOf(press("A", { shiftKey: true }), part(at(0)), canvas), { kind: "group", type: "auto", repeat: false });
  assert.deepEqual(shortcutOf(press("Å", { shiftKey: true, altKey: true, code: "KeyA" }), part(at(0)), canvas), { kind: "group", type: null, repeat: false });
  assert.deepEqual(shortcutOf(press("A", { shiftKey: true, repeat: true }), part(at(0)), canvas), { kind: "group", type: "auto", repeat: true });
  assert.equal(shortcutOf(press("A", { shiftKey: true }), screen, canvas), null);
  assert.equal(shortcutOf(press("a", { shiftKey: true, metaKey: true }), part(at(0)), canvas), null);
});

test("Enter・Tab で選ぶ部品を動かすのはキャンバスの上だけ", () => {
  assert.deepEqual(shortcutOf(press("Enter"), part(at(1)), canvas), { kind: "move", move: "child" });
  assert.deepEqual(shortcutOf(press("Enter", { shiftKey: true }), part(at(1)), canvas), { kind: "move", move: "parent" });
  assert.deepEqual(shortcutOf(press("Tab"), part(at(1)), canvas), { kind: "move", move: "next" });
  assert.deepEqual(shortcutOf(press("Tab", { shiftKey: true }), part(at(1)), canvas), { kind: "move", move: "previous" });
  assert.equal(shortcutOf(press("Tab"), part(at(1)), { onCanvas: false, hosted: true }), null);
  assert.equal(shortcutOf(press("Enter"), screen, canvas), null);
  // キャンバスの外では、ほかの操作にも当たらずブラウザに任せる。
  assert.equal(shortcutOf(press("Enter", { shiftKey: true }), part(at(1)), { onCanvas: false, hosted: true }), null);
});

test("Delete・Backspace は ⌘ を押していても消す。複製は ⌘D・Ctrl+D だけ（#402）", () => {
  assert.deepEqual(shortcutOf(press("Delete"), part(at(0)), canvas), { kind: "remove" });
  assert.deepEqual(shortcutOf(press("Backspace"), part(at(0)), canvas), { kind: "remove" });
  assert.deepEqual(shortcutOf(press("Backspace", { metaKey: true }), part(at(0)), canvas), { kind: "remove" });
  assert.deepEqual(shortcutOf(press("Delete", { ctrlKey: true }), part(at(0)), canvas), { kind: "remove" });
  assert.deepEqual(shortcutOf(press("d", { metaKey: true }), part(at(0)), canvas), { kind: "duplicate" });
  assert.deepEqual(shortcutOf(press("D", { ctrlKey: true }), part(at(0)), canvas), { kind: "duplicate" });
  assert.equal(shortcutOf(press("d"), part(at(0)), canvas), null);
});

test("画面を選んで Delete なら、サーバに届くときだけ画面を消す", () => {
  assert.deepEqual(shortcutOf(press("Delete"), screen, canvas), { kind: "deleteScreen" });
  assert.equal(shortcutOf(press("Delete"), screen, { onCanvas: true, hosted: false }), null);
  assert.equal(shortcutOf(press("Backspace", { metaKey: true }), screen, canvas), null);
});

test("Esc はいつでも選ぶのをやめる。ほかのキーはブラウザに任せる", () => {
  assert.deepEqual(shortcutOf(press("Escape"), part(at(0)), canvas), { kind: "deselect" });
  assert.deepEqual(shortcutOf(press("Escape"), null, canvas), { kind: "deselect" });
  assert.equal(shortcutOf(press("x"), part(at(0)), canvas), null);
  assert.equal(shortcutOf(press("あ"), part(at(0)), canvas), null);
});

test("選ぶ部品を動かす: 内側・親・兄弟。いちばん外の親は画面、行き先が無ければ null", () => {
  const sel = { kind: "part", screen: "home", path: at(1) } as const;
  assert.deepEqual(movedSelection(root(), sel, "child"), part(at(1, 0)));
  assert.deepEqual(movedSelection(root(), sel, "previous"), part(at(0)));
  assert.deepEqual(movedSelection(root(), { ...sel, path: at(1, 1) }, "parent"), part(at(1)));
  assert.deepEqual(movedSelection(root(), { ...sel, path: [] }, "parent"), screen);
  assert.equal(movedSelection(root(), { ...sel, path: at(0) }, "child"), null);
});

test("消すと親（いちばん外なら画面）を選び、複製すると複製を選ぶ", () => {
  const removed = editSelection(root(), { kind: "part", screen: "home", path: at(1, 1) }, "remove");
  assert.equal(removed?.kind, "changed");
  if (removed?.kind !== "changed") return;
  assert.deepEqual(removed.root, { type: "column", children: [t("見出し ❤️"), { type: "row", children: [t("a")] }] });
  assert.deepEqual(removed.selection, part(at(1)));

  const top = editSelection(root(), { kind: "part", screen: "home", path: at(0) }, "remove");
  assert.deepEqual(top?.kind === "changed" ? top.selection : null, screen);

  const copied = editSelection(root(), { kind: "part", screen: "home", path: at(0) }, "duplicate");
  assert.equal(copied?.kind, "changed");
  if (copied?.kind !== "changed") return;
  assert.deepEqual((copied.root.children as JsonObject[]).length, 3);
  assert.deepEqual(copied.selection, part(at(1)));
});

test("いくつも選んでいれば、まとめて消して画面を選ぶ。複製は 1 つずつと知らせる", () => {
  const sel = { kind: "part", screen: "home", path: at(1, 1), others: [at(0)] } as const;
  const removed = editSelection(root(), sel, "remove");
  assert.equal(removed?.kind, "changed");
  if (removed?.kind !== "changed") return;
  assert.deepEqual(removed.root, { type: "column", children: [{ type: "row", children: [t("a")] }] });
  assert.deepEqual(removed.selection, screen);
  assert.deepEqual(editSelection(root(), sel, "duplicate"), { kind: "notice", message: "複製は 1 つずつ（部品を 1 つだけ選ぶ）" });
});

test("根は消せない（木が変わらないので null）", () => {
  assert.equal(editSelection(root(), { kind: "part", screen: "home", path: [] }, "remove"), null);
});
