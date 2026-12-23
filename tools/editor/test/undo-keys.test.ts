import assert from "node:assert/strict";
import { test } from "node:test";
import { hasOwnUndo, TypedField, type UndoField } from "../src/undo-keys.ts";

const input = (type: string, value = ""): { tagName: string; type: string; value: string } => ({ tagName: "INPUT", type, value });

test("ブラウザの取り消しがあるのは、文字を打つ欄だけ", () => {
  for (const type of ["text", "search", "number"]) assert.equal(hasOwnUndo(input(type)), true, type);
  for (const type of ["color", "checkbox", "radio", "range", "datetime-local", "file"]) assert.equal(hasOwnUndo(input(type)), false, type);
  assert.equal(hasOwnUndo({ tagName: "TEXTAREA" }), true);
  assert.equal(hasOwnUndo({ tagName: "SELECT" }), false);
  assert.equal(hasOwnUndo({ tagName: "DIV", isContentEditable: true }), true);
});

test("色・選ぶ欄・チェックにいるときの ⌘Z は、いつもエディタの取り消し", () => {
  const typed = new TypedField();
  for (const field of [input("color", "#ff0000"), input("checkbox"), { tagName: "SELECT", value: "fill" } as UndoField]) {
    typed.beforeInput(field);
    assert.equal(typed.keepsUndo(field), false);
  }
});

test("文字の欄: 打った文字があるうちは欄に任せ、打つ前に戻ったらエディタの取り消し", () => {
  const typed = new TypedField();
  const field = input("text", "ログイン");
  assert.equal(typed.keepsUndo(field), false, "まだ打っていない");
  typed.beforeInput(field);
  field.value = "ログインか\u3099❤️";
  typed.beforeInput(field);
  assert.equal(typed.keepsUndo(field), true);
  field.value = "ログイン";
  assert.equal(typed.keepsUndo(field), false, "打つ前に戻った");
});

test("Enter で決めた・欄を出た後と、別の欄では、エディタの取り消し", () => {
  const typed = new TypedField();
  const field = input("text", "10");
  typed.beforeInput(field);
  field.value = "105";
  assert.equal(typed.keepsUndo(input("text", "x")), false);
  typed.settle();
  assert.equal(typed.keepsUndo(field), false);
  typed.beforeInput(field);
  field.value = "10";
  assert.equal(typed.keepsUndo(field), true, "決めた値から数え直す");
});
