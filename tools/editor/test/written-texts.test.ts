import assert from "node:assert/strict";
import { test } from "node:test";
import { readableText } from "../src/expression-words.ts";
import { MAX_LENGTH, resolve } from "../src/sample.ts";
import { allTexts, skeletonOf, withWrittenText, writtenTexts, type WrittenText } from "../src/written-texts.ts";

const texts = (value: string) => writtenTexts(value).map((written) => written.text);

test("場合によって変わる文字から、お客さんに見える文字だけを抜き出す", () => {
  assert.deepEqual(texts("${state.fav ? 'お気に入りから外す' : 'お気に入りに入れる'}"), ["お気に入りから外す", "お気に入りに入れる"]);
  assert.deepEqual(texts("${(env.cartCount ?? 0) >= 3 ? '30% OFF がかかります' : 'あと ' + formatNumber(3 - (env.cartCount ?? 0)) + ' 点で 30% OFF'}"), ["30% OFF がかかります", "あと ", " 点で 30% OFF"]);
  assert.deepEqual(texts("${env.route.title ?? 'すべての商品'}"), ["すべての商品"]);
  assert.deepEqual(texts("全部で ${data.a.value.total} 件"), ["全部で ", " 件"]);
});

test("比べる相手・関数に渡す文字・名前・区切りの記号は出さない", () => {
  assert.deepEqual(texts("${item.kind == 'sale' ? '割引' : '通常'}"), ["割引", "通常"]);
  assert.deepEqual(texts("${contains(item.tags, '新作') ? item['名前'] : ''}"), []);
  assert.deepEqual(texts("${item.a + ' / ' + item.b}"), []);
  assert.deepEqual(texts("${uppercase('か\u3099')}"), []);
});

test("式が無い・読めない・閉じていない・文字でない値からは何も出さない", () => {
  for (const value of ["", "ふつうの文字", "$${そのまま}", "${", "${'閉じない}", "${a b}", "${'\\x'}"]) assert.deepEqual(texts(value), [], value);
  assert.deepEqual(writtenTexts(undefined), []);
  assert.deepEqual(writtenTexts(3), []);
});

test("1 つだけ書き換え、式はそのまま残す。何を書いても、そのままの文字で出る", () => {
  const value = "${state.on ? 'はい }' : 'いいえ'} です";
  const [yes, no, after] = writtenTexts(value) as [WrittenText, WrittenText, WrittenText];
  assert.deepEqual([yes.text, no.text, after.text], ["はい }", "いいえ", " です"]);
  for (const text of ["", "it's", "\\", "改行\nと\tタブ", "${state.on}", "}", "か\u3099❤️👨‍👩‍👧", "$${"]) {
    assert.equal(resolve(withWrittenText(value, yes, text), { state: { on: true } }), `${text} です`, text);
    assert.equal(resolve(withWrittenText(value, no, text), { state: { on: false } }), `${text} です`, text);
  }
  assert.equal(resolve(withWrittenText(value, after, "${x}"), { state: { on: true } }), "はい }${x}");
  // 空にしても、欄の数と順は変わらない（打っている途中で欄が消えたり入れ替わったりしない）。
  for (const target of allTexts(value)) assert.equal(allTexts(withWrittenText(value, target, "") ?? "").length, allTexts(value).length);
});

test("一覧の呼び名は、場合によって変わる文字の見える文を並べる", () => {
  assert.equal(readableText("${state.fav ? '外す' : '入れる'}"), "‹外す／入れる›");
  assert.equal(readableText("${state.n > 3 ? '割引' : 'あと ' + state.n + ' 点'}"), "‹割引／あと…点›");
  assert.equal(readableText("${item.name}"), "‹名前›");
  assert.equal(readableText("${item.name} と ${state.on ? 'はい' : ''}").startsWith("‹名前› と "), true);
});

test("式のすぐ前の文字を $ で終えても、後ろの式はそのまま動き、欄の数も変わらない", () => {
  const value = "合計 ${state.n}円${state.m}";
  const scope = { state: { n: "5", m: "7" } };
  for (const text of ["$", "$$", "US$", "$${", "${'$'}", "a$ "]) {
    for (const index of [0, 1]) {
      const next = withWrittenText(value, allTexts(value)[index] as WrittenText, text) ?? "";
      assert.equal(resolve(next, scope), index === 0 ? `${text}5円7` : `合計 5${text}7`, text);
      assert.deepEqual(allTexts(next).map((part) => part.text), index === 0 ? [text, "円", ""] : ["合計 ", text, ""], text);
    }
  }
});

test("式が長さの上限を超える書き込みは断る", () => {
  const value = "${state.on ? 'a' : 'b'}";
  const room = MAX_LENGTH - "state.on ? '' : 'b'".length;
  const write = (length: number) => withWrittenText(value, writtenTexts(value)[0] as WrittenText, "あ".repeat(length));
  for (const length of [room - 1, room]) assert.equal(resolve(write(length) ?? "", { state: { on: false } }), "b");
  assert.equal(write(room + 1), null);
});

test("骨組みは、文字だけが違えば同じ・条件が違えば別", () => {
  const shape = skeletonOf("${state.a ? 'x' : 'y'}");
  assert.equal(skeletonOf("${state.a ? 'か\u3099' : ''}"), shape);
  assert.notEqual(skeletonOf("${!state.a ? 'x' : 'y'}"), shape);
  assert.notEqual(skeletonOf("${state.a == 'x' ? 'x' : 'y'}"), skeletonOf("${state.a == 'z' ? 'x' : 'y'}"));
});
