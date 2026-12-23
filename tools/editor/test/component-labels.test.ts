import assert from "node:assert/strict";
import { test } from "node:test";
import { componentIcon, componentLabel, distinctScreenLabel, screenLabel, screenTitle, shopComponents, slotLabel } from "../src/component-labels.ts";

test("よくあるコンポーネントの名前は呼び名に、分からない名前はそのまま", () => {
  assert.equal(componentLabel("productShelf"), "商品の棚");
  assert.equal(componentLabel("storeHeader"), "店の頭（ロゴ・検索）");
  assert.equal(componentLabel("myWidget"), "myWidget");
  // Object の組み込みの名前を呼び名にしない。
  assert.equal(componentLabel("constructor"), "constructor");
  assert.equal(componentLabel("__proto__"), "__proto__");
});

test("置き場所の名前は呼び名に", () => {
  assert.equal(slotLabel("content"), "中身");
  assert.equal(slotLabel("empty"), "0 件のとき");
  assert.equal(slotLabel("toString"), "toString");
});

test("部品のタブの店のコンポーネントは呼び名でも名前でも探せる", () => {
  const names = ["productShelf", "heroPager", "myWidget"];
  assert.deepEqual(shopComponents(names, "").sort(), [...names].sort());
  assert.deepEqual(shopComponents(names, "棚"), ["productShelf"]);
  assert.deepEqual(shopComponents(names, "HERO"), ["heroPager"]);
  assert.deepEqual(shopComponents(names, "ｗｉｄｇｅｔ"), ["myWidget"]);
  assert.deepEqual(shopComponents(names, "なし"), []);
});

test("画面の呼び名は上の帯の題か、いちばん初めの文字", () => {
  assert.equal(screenTitle({ navigation: { title: "冬のセール" }, body: { type: "column" } }), "冬のセール");
  assert.equal(screenTitle({ body: { type: "scroll", children: [{ type: "column", children: [{ type: "text", props: { text: "  見出し " } }] }] } }), "見出し");
  assert.equal(screenTitle({ navigation: { title: "${state.x}" }, body: { type: "text", props: { text: "${data.a}" } } }), null);
  assert.equal(screenTitle(null), null);
  assert.equal(screenTitle({ body: { type: "column", children: [] } }), null);
});

test("部品のタブは呼び名のあるものを先に並べ、絵は名前で分ける", () => {
  assert.deepEqual(shopComponents(["aaa", "productShelf", "zzz", "productOptions"], "").slice(2), ["aaa", "zzz"]);
  assert.notEqual(componentIcon("promoBanner"), componentIcon("productShelf"));
  assert.equal(componentIcon("rankingGrid"), "①");
  assert.equal(componentIcon("myWidget"), "◆");
});

test("題の無い画面は名前で呼ぶ", () => {
  assert.equal(screenLabel("screen", { navigation: { title: "新春" }, body: { type: "column" } }), "新春");
  assert.equal(screenLabel("screen", null), "screen");
  assert.equal(screenLabel("screen", undefined), "screen");
});

test("同じ呼び名の画面が並ぶときだけ、画面の名前を添える", () => {
  const titled = (title: string) => ({ body: { type: "text", props: { text: title } } });
  const screens = new Map([["screen", titled("新しい画面")], ["screen2", titled("新しい画面")], ["home", titled("ホーム")]]);
  assert.deepEqual(["screen", "screen2", "home", "none"].map((name) => distinctScreenLabel(name, screens)), ["新しい画面（screen）", "新しい画面（screen2）", "ホーム", "none"]);
});
