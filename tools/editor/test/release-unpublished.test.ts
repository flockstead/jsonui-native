import assert from "node:assert/strict";
import { test } from "node:test";
import type { Json } from "../src/json.ts";
import { unpublishedTargets, unpublishedText } from "../src/release-unpublished.ts";

const home: Json = {
  version: 1,
  components: { promoBanner: { args: { title: "", route: "" }, body: { type: "button", props: { title: "${args.title}" }, onTap: { type: "navigate", route: "${args.route}" } } } },
  body: {
    type: "column",
    children: [
      { type: "@component/promoBanner", args: { title: "冬のセール", route: "winter-sale" } },
      { type: "button", props: { title: "カートへ" }, onTap: { type: "navigate", route: "cart" } },
      { type: "button", props: { title: "ほかの店" }, onTap: { type: "navigate", route: "nowhere" } },
      { type: "button", props: { title: "自分" }, onTap: { type: "navigate", route: "home" } },
    ],
  },
};
const known = new Set(["home", "cart", "winter-sale"]);

test("一緒に公開しない・まだ公開していない画面へ移る入口を返す", () => {
  const found = unpublishedTargets([{ name: "home", draft: home }], new Set(["cart"]), known);
  assert.deepEqual(found, [{ screen: "home", route: "winter-sale", origin: "◆ お知らせのバナー「冬のセール」", kind: "unpublished" }]);
  assert.equal(unpublishedText(found[0]!), "◆ お知らせのバナー「冬のセール」 は、まだ公開していない画面「winter-sale」へ移る（押しても開かない）。上の一覧で「winter-sale」にもチェックを入れる");
  assert.match(unpublishedText(found[0]!, "single"), /先に「winter-sale」を公開するか/);
});

test("行き先が公開中か一緒に公開するなら知らせない。配信に無い名前と自分は見ない", () => {
  assert.deepEqual(unpublishedTargets([{ name: "home", draft: home }], new Set(["cart", "winter-sale"]), known), []);
  assert.deepEqual(unpublishedTargets([{ name: "home", draft: null }], new Set(), known), []);
});

test("同じ部品・同じ行き先は 1 つにまとめ、ボタンも名前で出す", () => {
  const doc: Json = {
    version: 1,
    body: { type: "button", props: { title: "見る" }, onTap: [{ type: "navigate", route: "lp" }], onLongPress: { type: "navigate", route: "lp" } },
  };
  const found = unpublishedTargets([{ name: "a", draft: doc }], new Set(), new Set(["a", "lp"]));
  assert.equal(found.length, 1);
  assert.equal(found[0]?.route, "lp");
  assert.match(found[0]?.origin ?? "", /見る/);
});

test("コンポーネントの引数で渡した行き先が配信に無い名前なら missing（ふつうの navigate は公開の前の検査に任せる）", () => {
  const found = unpublishedTargets([{ name: "home", draft: home }], new Set(["cart"]), new Set(["home", "cart"]));
  assert.deepEqual(found.map((t) => [t.route, t.kind]), [["winter-sale", "missing"]]);
  assert.equal(unpublishedText(found[0]!), "◆ お知らせのバナー「冬のセール」 は、無い画面「winter-sale」へ移る（押しても開かない）。行き先を直す");
});

test("部品の束の部品の引数で渡した行き先も見る", () => {
  const doc: Json = { version: 1, body: { type: "@component/banner", args: { route: "lp" } } };
  const library = { banner: { args: { route: "" }, body: { type: "button", onTap: { type: "navigate", route: "${args.route}" } } } };
  assert.deepEqual(unpublishedTargets([{ name: "home", draft: doc }], new Set(["home"]), new Set(["home", "lp"])), []);
  assert.deepEqual(unpublishedTargets([{ name: "home", draft: doc }], new Set(["home"]), new Set(["home", "lp"]), library).map((t) => t.route), ["lp"]);
});
