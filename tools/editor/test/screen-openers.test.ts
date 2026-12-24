// 画面を開く所の一覧（screen-openers.ts）。

import assert from "node:assert/strict";
import { test } from "node:test";
import { componentView, viewedComponent } from "../src/component-edit.ts";
import type { Json } from "../src/json.ts";
import { entranceGaps } from "../src/release-entrances.ts";
import { moveChoices, moveOpeners, screenOpeners } from "../src/screen-openers.ts";

const go = (route: string): Json => [{ type: "navigate", route }];
const home: Json = { version: 1, body: { type: "column", children: [{ type: "button", props: { title: "セールを見る🌸" }, onTap: go("sale") }, { type: "text", props: { text: "別" }, onTap: go("other") }] } };

test("開く所を、下のタブ・URL・共通のコンポーネント・画面の部品の順に並べる。自分から開くものは数えない", () => {
  const app: Json = { tabs: [{ id: "a", label: "セール", route: "sale" }, { id: "b", label: "ほか", route: "home" }], links: [{ pattern: "/sale", route: "sale" }] };
  const library = { unused: { body: { type: "text", onTap: go("sale") } }, banner: { body: { type: "column", children: [{ type: "text", onTap: go("sale") }, { type: "text", onTap: go("sale") }] } } };
  const docs = new Map<string, Json | null>([["home", home], ["sale", { version: 1, body: { type: "text", onTap: go("sale") } }], ["shop", { version: 1, body: { type: "@component/banner" } }]]);
  const { openers, uncertain } = screenOpeners("sale", docs, app, library);
  assert.equal(uncertain, false);
  assert.deepEqual(openers.map(({ screen, label, event }) => [screen, label, event]), [
    [null, "下のタブ「セール」", ""],
    [null, "URL「/sale」", ""],
    [null, "店の共通のコンポーネント「バナー」", ""],
    ["home", "ボタン「セールを見る🌸」", "タップ"],
  ]);
  assert.deepEqual(openers.at(-1)?.path, [{ slot: "children", index: 0 }]);
});

test("どこにも無ければ空。行き先がデータで決まる部品があれば、無いとは言い切らない", () => {
  assert.deepEqual(screenOpeners("new", new Map([["home", home]]), {}, null), { openers: [], uncertain: false });
  const data: Json = { version: 1, body: { type: "text", onTap: go("${state.next}") } };
  assert.deepEqual(screenOpeners("new", new Map([["home", data]]), { tabs: "壊れた" }, {}), { openers: [], uncertain: true });
});

test("公開の前の「入口が無い」は、共通のコンポーネントに直に書いた行き先も入口とみなす", () => {
  const screens = new Map<string, Json | null>([["sale", { version: 1, body: { type: "text" } }], ["home", { version: 1, body: { type: "@component/banner" } }]]);
  const gaps = (library: { [name: string]: Json }) => entranceGaps(["sale"], screens, new Set(["sale"]), [], new Set(), library);
  assert.deepEqual(gaps({}), [{ screen: "sale", kind: "none" }]);
  assert.deepEqual(gaps({ banner: { body: { type: "text" } }, unused: { body: { type: "text", onTap: go("sale") } } }), [{ screen: "sale", kind: "none" }]);
  assert.deepEqual(gaps({ banner: { body: { type: "text", onTap: go("sale") } } }), []);
});

test("見えていない所があれば、開けないとは言い切らない", () => {
  const uncertain = (docs: Array<[string, Json | null]>, app: Json | null = {}, library: { [name: string]: Json } = {}) => screenOpeners("new", new Map(docs), app, library).uncertain;
  const uses: Json = { version: 1, body: { type: "@component/a" } };
  assert.equal(uncertain([["home", home]]), false);
  assert.equal(uncertain([["home", null]]), true);
  assert.equal(uncertain([["home", home]], null), true);
  assert.equal(uncertain([["home", uses]], {}, { a: { body: { type: "text", onTap: go("${state.next}") } } }), true);
  // 別のコンポーネントへ、行き先を引数で渡す中継。
  const relay = { a: { args: { r: "" }, body: { type: "@component/b", args: { to: "${args.r}" } } }, b: { args: { to: "" }, body: { type: "text", onTap: go("${args.to}") } } };
  assert.equal(uncertain([["home", uses]], {}, relay), true);
});

test("開く所をまとめて次の画面へ付け替える。文字・次の画面の中の戻る入口・直している途中の画面は変えない", () => {
  const spring: Json = { version: 1, body: { type: "text", props: { text: "冬はこちら" }, onTap: go("sale") } };
  const banner: Json = { version: 1, components: { promo: { args: { route: "other" }, body: { type: "text", onTap: go("${args.route}") } } }, body: { type: "column", children: [{ type: "@component/promo", args: { route: "sale" } }, { type: "button", onTap: go("sale") }] } };
  const docs = new Map<string, Json | null>([["home", home], ["spring", spring], ["list", banner], ["copy", home], ["broken", null]]);
  const moved = moveOpeners(docs, "sale", "spring", null, new Set(["copy"]));
  assert.deepEqual([...moved.docs.keys()], ["home", "list"]);
  assert.equal(moved.count, 3);
  assert.deepEqual(moved.docs.get("home"), JSON.parse(JSON.stringify(home).replace('"sale"', '"spring"')));
  const after = new Map([...docs, ...moved.docs]);
  after.delete("copy");
  assert.deepEqual(screenOpeners("sale", after, {}, null).openers.map(({ screen }) => screen), ["spring"]);
  assert.deepEqual([moved.screens, moved.left], [2, 2]);
  assert.deepEqual(moveOpeners(docs, "none", "spring", null), { docs: new Map(), count: 0, screens: 0, left: 0 });
});

test("付け替える先に、値を受け取る画面・読めていない画面・自分自身・起動画面は出さない", () => {
  const product: Json = { version: 1, body: { type: "text", props: { text: "${env.route.handle}" } } };
  const docs = new Map<string, Json | null>([["home", home], ["sale", home], ["product", product], ["launch", home], ["broken", null]]);
  assert.deepEqual(moveChoices(docs, "sale", new Set(["launch"])).map(({ name }) => name), ["home"]);
});

test("付け替えた画面の数に、置いていないコンポーネントのもとの値だけが変わる画面は数えない。共通のコンポーネントに渡した行き先も付け替える", () => {
  const unused: Json = { version: 1, components: { promo: { args: { route: "sale" }, body: { type: "text", onTap: go("${args.route}") } } }, body: { type: "text" } };
  const library = { promo: { args: { route: "other" }, body: { type: "text", onTap: go("${args.route}") } } };
  const placed: Json = { version: 1, body: { type: "@component/promo", args: { route: "sale" } } };
  const moved = moveOpeners(new Map<string, Json | null>([["unused", unused], ["placed", placed]]), "sale", "home", library);
  assert.deepEqual([moved.count, moved.screens, moved.left, moved.docs.size], [1, 1, 0, 2]);
  assert.deepEqual(moved.docs.get("placed"), { version: 1, body: { type: "@component/promo", args: { route: "home" } } });
});

test("コンポーネントの中身を直している画面は、変えず、付け替える先にも出さない", () => {
  const real: Json = { version: 1, components: { promo: { body: { type: "text", onTap: go("sale") } } }, body: { type: "column", children: [{ type: "@component/promo" }, { type: "text", props: { text: "${env.route.handle}" } }] } };
  const view = componentView(real, "promo");
  assert.ok(view !== null && viewedComponent(view) !== null);
  const docs = new Map<string, Json | null>([["list", view], ["home", home]]);
  assert.deepEqual([...moveOpeners(docs, "sale", "other", null).docs.keys()], ["home"]);
  assert.deepEqual(moveChoices(docs, "sale", new Set()).map(({ name }) => name), ["home"]);
});

test("文字の無いまとまりが開く所なら、中のはじめの文字を添える。文字が無ければ種類だけ", () => {
  const row = (...children: Json[]): Json => ({ type: "row", children, onTap: go("sale") });
  const docs = new Map<string, Json | null>([["home", { version: 1, body: { type: "column", children: [row({ type: "text", props: { text: "新春 福袋🎍" } }, { type: "icon", props: { name: "chevron.right" } }), row()] } }]]);
  assert.deepEqual(screenOpeners("sale", docs, null, null).openers.map(({ label }) => label), ["横に並べる「新春 福袋🎍」", "横に並べる"]);
});
