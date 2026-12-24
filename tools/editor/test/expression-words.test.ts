import assert from "node:assert/strict";
import { test } from "node:test";

import { isAutoValue, conditionNote, expressionNote, expressionWords, readableText } from "../src/expression-words.ts";

test("式が何を読むかを、運営の人の言葉で言う", () => {
  assert.equal(expressionWords("${item.name}"), "一覧の各行の名前");
  assert.equal(expressionWords("${env.cartCount > 0}"), "カートの数");
  assert.equal(expressionWords("${data.products.value.items}"), "読み込んだ中身");
  assert.equal(expressionWords("${data.product.value.price}"), "読み込んだ中身の値段");
  assert.equal(expressionWords("${args.title} 🎄"), "この部品に渡す「見出し」");
  assert.equal(expressionWords("${env.route.handle}"), "開いたときに渡された商品・コレクション");
  assert.equal(expressionWords("${state.page.scrolled && state.page.direction != 'down'}"), "中身がスクロールされたか・上と下のどちらへスクロールしたか");
  assert.equal(expressionWords("${state.open}"), "画面の様子（open）");
  assert.equal(expressionWords("¥${item.price} / ${index + 1} 番目"), "一覧の各行の値段・一覧の何番目か");
  assert.equal(expressionWords("${item.aaa}${item.bbb}${item.ccc}${item.ddd}"), "一覧の各行の「aaa」・一覧の各行の「bbb」・一覧の各行の「ccc」 など");
  assert.equal(expressionWords("${item.a}"), "一覧の各行");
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
  const left = "timestamp('2026-12-31T23:59:00+09:00') - env.now";
  assert.equal(readableText(`\${durationParts(${left}).days}日 \${formatDuration((${left}) % 86400000, 'HH')}:\${formatDuration((${left}) % 3600000, 'mm')}`), "‹残り時間›");
  assert.equal(readableText(`あと\${durationParts(${left}).days}日で終了`), "あと‹残り時間›で終了");
  assert.equal(readableText("${args.title}"), "‹見出し›");
  assert.equal(readableText("${args.zzz}"), "‹渡す値›");
  assert.equal(readableText("カートに ${env.cartCount ?? 0} 点"), "カートに ‹カートの数› 点");
  assert.equal(readableText("${env.zzz}"), "‹読み込む中身›");
  assert.equal(readableText("${data.screen.value.zzz} 点"), "‹読み込む中身› 点");
  assert.equal(readableText("${item.price}・${1 + 1}"), "‹値段›・‹読み込む中身›");
});

test("公開期間のほかに出す条件があれば、何しだいで出るかを言う。いつも出すもの・期間だけなら言わない", () => {
  assert.equal(conditionNote(undefined), null);
  assert.equal(conditionNote(true), null);
  assert.equal(conditionNote("${env.now >= timestamp('2027-01-10T00:00:00+09:00')}"), null);
  assert.equal(conditionNote(false), "今は、いつも出さない設定です。");
  assert.match(conditionNote("${env.now >= timestamp('2027-01-10T00:00:00+09:00') && (data.orders.value.loggedIn == true)}") ?? "", /「読み込んだ中身のログインの有無」で決まります/);
  assert.match(conditionNote("${env.customer == null}") ?? "", /「ログインしているお客さん」/);
  assert.equal(conditionNote("${1 > 0}"), "開発する人が付けた条件に合うときだけ出ます。");
});

test("アプリで入る値だけの式と、決まった文字を含む式を見分ける", () => {
  for (const value of ["${data.cart.value.subtotal}", " ${item.handle} ", "-${item.discount}%", "${(isEmpty(item.a) ? '' : item.a + '・') + '× ' + item.n}"]) assert.equal(isAutoValue(value), true, value);
  for (const value of ["${item.name} の商品", "${state.on ? '春 🌸' : '冬'}", "春", "", "${読めない", "${a}と${b}", 3, undefined]) assert.equal(isAutoValue(value), false, String(value));
});
