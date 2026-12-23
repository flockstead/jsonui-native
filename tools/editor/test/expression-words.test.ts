import assert from "node:assert/strict";
import { test } from "node:test";

import { expressionNote, expressionWords, readableText } from "../src/expression-words.ts";

test("式が何を読むかを、運営の人の言葉で言う", () => {
  assert.equal(expressionWords("${item.name}"), "一覧の各行の名前");
  assert.equal(expressionWords("${env.cartCount > 0}"), "カートの数");
  assert.equal(expressionWords("${data.products.value.items}"), "読み込んだ中身");
  assert.equal(expressionWords("${data.product.value.price}"), "読み込んだ中身の値段");
  assert.equal(expressionWords("${args.title} 🎄"), "この部品に渡す「見出し」");
  assert.equal(expressionWords("${env.route.handle}"), "開いたときに渡されたhandle");
  assert.equal(expressionWords("${state.open}"), "画面の様子（open）");
  assert.equal(expressionWords("¥${item.price} / ${index + 1} 番目"), "一覧の各行の値段・一覧の何番目か");
  assert.equal(expressionWords("${item.a}${item.b}${item.c}${item.d}"), "一覧の各行のa・一覧の各行のb・一覧の各行のc など");
});

test("式でない・読む物の無い式は null", () => {
  assert.equal(expressionWords("冬のセール"), null);
  assert.equal(expressionWords(true), null);
  assert.equal(expressionWords(undefined), null);
  assert.equal(expressionWords("${1 + 2}"), null);
  // 文字の中の item は読まない名前（文字列の一部・別の名前の一部）
  assert.equal(expressionWords("${myitem.x}"), null);
  assert.equal(expressionNote("${env.now}"), "今の日時で決まる（アプリで表示するときに入る）");
});

test("一覧に出す文字は、式を読む物の呼び名の目印にする。式が無ければそのまま", () => {
  assert.equal(readableText("冬の🎄"), "冬の🎄");
  assert.equal(readableText("${args.title}"), "‹見出し›");
  assert.equal(readableText("${args.zzz}"), "‹渡す値›");
  assert.equal(readableText("${data.screen.value.zzz} 点"), "‹読み込む中身› 点");
  assert.equal(readableText("${item.price}・${1 + 1}"), "‹値段›・‹読み込む中身›");
});
