import assert from "node:assert/strict";
import { test } from "node:test";
import { componentIcon, componentLabel, componentWords, distinctScreenLabel, screenLabel, screenTitle, shopComponents, slotLabel } from "../src/component-labels.ts";
import type { Json } from "../src/json.ts";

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

test("同じコンポーネントが並ぶときは、渡している見出しで見分ける", () => {
  assert.equal(componentWords({ type: "@component/productShelf", args: { title: "セール", sort: "best" } }), "セール");
  assert.equal(componentWords({ type: "@component/banner", args: { title: "", text: "送料無料❤️" } }), "送料無料❤️");
  for (const args of [{ title: "${data.a.value.title}" }, { title: "　" }, { title: 3 }, { sort: "new" }, []] as Json[]) assert.equal(componentWords({ type: "@component/banner", args }), null);
  assert.equal(componentWords({ type: "@component/divider" }), null);
});

test("中身の初めの文字が題にならない画面は、よくある名前の呼び名で出す", () => {
  const body: Json = { type: "column", children: [{ type: "text", props: { text: "MY STORE" } }] };
  assert.equal(screenLabel("launch", { body }), "起動画面");
  assert.equal(screenLabel("product", { body: { type: "text", props: { text: "${data.p.value.name}" } } }), "商品のページ");
  assert.equal(screenLabel("product", { navigation: { title: "おすすめの靴" }, body }), "おすすめの靴");
  assert.equal(screenLabel("sale", { body }), "MY STORE");
  assert.equal(screenLabel("constructor", null), "constructor");
});

test("画面の題は、置いたままの「テキスト」でなく、上に見えるヘッダーの文字から取る", () => {
  const text = (words: string) => ({ type: "text", props: { text: words } });
  const page = (...children: Json[]) => ({ type: "scroll", props: {}, children: [{ type: "column", children }] });
  const headed = (alignment: string, header: Json, ...children: Json[]) => ({ body: { type: "stack", props: { alignment }, children: [page(...children), header] } });
  const header = { type: "column", props: { width: "fill" }, children: [text("秋のポイント祭り🍁")] };
  assert.equal(screenTitle(headed("top", header, text("本文"))), "秋のポイント祭り🍁");
  // 下に重ねた物・角に浮かべた物は、ヘッダーではない。
  assert.equal(screenTitle(headed("bottom", header, text("本文"))), "本文");
  assert.equal(screenTitle(headed("top", text("上へ戻る"), text("本文"))), "本文");
  const closing = { type: "row", props: { width: "fill" }, children: [{ ...text("閉じる"), onTap: [] }] };
  assert.equal(screenTitle(headed("top", closing, text("夏のセール"))), "夏のセール");
  assert.equal(screenTitle({ body: page(text("テキスト"), text("春の新作")) }), "春の新作");
  assert.equal(screenTitle({ body: page(text("テキスト")) }), "テキスト");
  // 文字の部品が無ければ、コンポーネントに渡した見出し。
  assert.equal(screenTitle({ body: page(text("全部で ${env.cartCount} 件"), { type: "@component/shelf", args: { title: "夏の一押し！" } }) }), "夏の一押し！");
  assert.equal(screenTitle({ body: page({ type: "@component/shelf", args: { title: "夏の一押し！" } }, text("春の新作")) }), "春の新作");
});

test("題を付けていない画面の呼び名には、中に書いた文字か店の部品を添える", () => {
  const text = (value: string) => ({ type: "text", props: { text: value } });
  const page = (...children: Json[]): Json => ({ body: { type: "scroll", children: [{ type: "column", children: [text("新しい画面"), ...children] }] } });
  assert.equal(screenLabel("screen4", page()), "新しい画面");
  assert.equal(screenLabel("screen4", page(text("テキスト"), text("項目 1"), text("${state.a}"), text("送料はいくら？"))), "新しい画面（送料はいくら？）");
  assert.equal(screenLabel("screen4", page(text("❤️か\u3099一二三四五六七八九十"))), "新しい画面（❤️か\u3099一二三四五六七八九十）");
  assert.equal(screenLabel("screen4", page(text("❤️か\u3099一二三四五六七八九十終"))), "新しい画面（❤️か\u3099一二三四五六七八九十…）");
  assert.equal(screenLabel("screen4", page({ type: "@component/shelf", args: { title: "新着アイテム" } })), "新しい画面（新着アイテム）");
  assert.equal(screenLabel("screen4", page({ type: "button", props: { title: "ボタン" } }, { type: "button", props: { title: "**買う**" } })), "新しい画面（買う）");
  assert.equal(screenLabel("screen4", page(text("@text/faq"))), "新しい画面");
  // 題を付けた画面・名前で呼ぶ画面はそのまま。
  assert.equal(screenLabel("launch", page(text("秋"))), "起動画面");
  assert.equal(screenLabel("screen4", { body: { type: "column", children: [text("春"), text("秋")] } }), "春");
});
