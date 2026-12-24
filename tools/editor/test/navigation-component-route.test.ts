// 行き先を引数で受けるコンポーネント（入口のバナーなど）の遷移を、使う所ごとに矢印にし、付け替える。
import assert from "node:assert/strict";
import { test } from "node:test";
import { argRouteName, buildGraph, routeArgsOf, scanNavigations } from "../src/board.ts";
import type { Json, JsonObject } from "../src/json.ts";
import { argRoutePointer, navigationOrigins, removeNavigations, retargetScreens, setPresentation, setRoute, setRoutes, valueAtPointer } from "../src/navigation.ts";

const banner = (): JsonObject => ({
  args: { title: "", route: "", colorFrom: "#000000" },
  body: { type: "button", props: { title: "${args.title}" }, onTap: { type: "navigate", route: "${args.route}", presentation: "modal" } },
});
const home = (route: Json | "omit" = "winter-sale"): Json => ({
  version: 1,
  components: { promoBanner: banner() },
  body: {
    type: "column",
    children: [
      { type: "@component/promoBanner", args: route === "omit" ? { title: "冬のセール" } : { title: "冬のセール", route } },
      { type: "button", props: { title: "カートへ" }, onTap: { type: "navigate", route: "cart" } },
    ],
  },
});
const BANNER_ROUTE = "/body/children/0/args/route";

test("argRouteName はちょうど ${args.名前} のときだけ名前を返す", () => {
  assert.equal(argRouteName("${args.route}"), "route");
  assert.equal(argRouteName("${ args.to }"), "to");
  assert.equal(argRouteName("${args.route}-x"), null);
  assert.equal(argRouteName("${state.route}"), null);
  assert.equal(argRouteName("winter-sale"), null);
  assert.equal(argRouteName(null), null);
});

test("使う所の引数の行き先を、使う所の args の場所で拾い、定義の中の遷移は知らせない", () => {
  const scan = scanNavigations(home());
  assert.deepEqual(
    scan.navigations.map((n) => [n.route, n.presentation, n.path, n.via]),
    [
      ["winter-sale", "modal", BANNER_ROUTE, "args"],
      ["cart", "push", "/body/children/1/onTap", undefined],
    ],
  );
  assert.deepEqual(scan.dynamic, []);
});

test("引数を書かなければ定義の既定値、式・空なら行き先が決まらないものとして知らせる", () => {
  const withDefault = home("omit") as JsonObject;
  ((withDefault.components as JsonObject).promoBanner as JsonObject).args = { title: "", route: "sale" };
  assert.deepEqual(
    scanNavigations(withDefault).navigations.map((n) => [n.route, n.path]),
    [
      ["sale", BANNER_ROUTE],
      ["cart", "/body/children/1/onTap"],
    ],
  );
  assert.deepEqual(scanNavigations(home("${state.next}")).dynamic, [BANNER_ROUTE]);
  assert.deepEqual(scanNavigations(home("")).dynamic, [BANNER_ROUTE]);
});

test("画面に無いコンポーネントは束から引く。画面の定義が先", () => {
  const document = home() as JsonObject;
  delete document.components;
  assert.deepEqual(scanNavigations(document).navigations.map((n) => n.route), ["cart"]);
  assert.deepEqual(scanNavigations(document, { promoBanner: banner() }).navigations.map((n) => n.route), ["winter-sale", "cart"]);
  const local = home() as JsonObject;
  ((local.components as JsonObject).promoBanner as JsonObject).body = { type: "text", props: { text: "${args.title}" } };
  assert.deepEqual(scanNavigations(local, { promoBanner: banner() }).navigations.map((n) => n.route), ["cart"]);
});

test("自分を使うコンポーネントでも止まる", () => {
  const document: Json = { version: 1, components: { loop: { args: { route: "" }, body: { type: "@component/loop", args: { route: "${args.route}" } } } }, body: { type: "@component/loop", args: { route: "a" } } };
  assert.deepEqual(scanNavigations(document).navigations, []);
});

test("バナーの入口が矢印になり、画面を消すときの付け替えで引数が変わる", () => {
  const graph = buildGraph([
    { name: "home", document: home() },
    { name: "winter-sale", document: { version: 1, body: { type: "column" } } },
    { name: "cart", document: { version: 1, body: { type: "column" } } },
  ]);
  assert.deepEqual(graph.edges.map((e) => e.id).sort(), ["home cart push", "home winter-sale modal"]);
  assert.deepEqual(graph.issues, []);
  const changed = retargetScreens(new Map([["home", home()]]), "winter-sale", "spring-sale");
  assert.equal(valueAtPointer(changed.get("home") as Json, BANNER_ROUTE), "spring-sale");
});

test("付け替えは引数を書き、書いていなければ足す。ほかの引数と順はそのまま", () => {
  const next = setRoutes(home(), [BANNER_ROUTE, "/body/children/1/onTap"], "lp") as JsonObject;
  assert.deepEqual(valueAtPointer(next, "/body/children/0/args"), { title: "冬のセール", route: "lp" });
  assert.equal(valueAtPointer(next, "/body/children/1/onTap/route"), "lp");
  const added = setRoute(home("omit"), BANNER_ROUTE, "lp") as JsonObject;
  assert.deepEqual(valueAtPointer(added, "/body/children/0/args"), { title: "冬のセール", route: "lp" });
});

test("引数の行き先は、出し方の変更と外すを断る（定義の側で決まる・行き先の無いボタンを残さない）", () => {
  assert.equal(setPresentation(home(), [BANNER_ROUTE], "push"), null);
  assert.equal(removeNavigations(home(), [BANNER_ROUTE]), null);
});

test("argRoutePointer はコンポーネントの使う所の文字の引数だけを指す", () => {
  assert.deepEqual(argRoutePointer(home(), BANNER_ROUTE), { use: "/body/children/0", arg: "route" });
  assert.equal(argRoutePointer(home(), "/body/children/1/onTap"), null);
  assert.equal(argRoutePointer(home(7), BANNER_ROUTE), null);
  assert.equal(argRoutePointer({ version: 1, body: { type: "text", args: { route: "a" } } }, "/body/args/route"), null);
});

test("矢印の持ち主はバナー（使う所）で、文字はタイトルの引数", () => {
  const [origin] = navigationOrigins(home(), [BANNER_ROUTE]);
  assert.deepEqual(origin?.path, [{ slot: "children", index: 0 }]);
  assert.equal(origin?.label, "◆ お知らせのバナー「冬のセール」");
  assert.equal(origin?.event, "");
});

test("routeArgsOf は定義が行き先として受ける引数", () => {
  assert.deepEqual(routeArgsOf(banner()), ["route"]);
  assert.deepEqual(routeArgsOf({ body: { type: "text" } }), []);
  assert.deepEqual(routeArgsOf(undefined), []);
});

test("宣言していない引数で受ける行き先は拾わない（ライブラリでは渡らない）", () => {
  const document = home() as JsonObject;
  ((document.components as JsonObject).promoBanner as JsonObject).args = { title: "" };
  const scan = scanNavigations(document);
  assert.deepEqual(scan.navigations.map((n) => n.route), ["cart"]);
  assert.deepEqual(scan.dynamic, ["/components/promoBanner/body/onTap"]);
  assert.deepEqual(routeArgsOf((document.components as JsonObject).promoBanner), []);
});

test("定義の中で引数をそのまま中継する使う所は知らせない", () => {
  const document = home() as JsonObject;
  (document.components as JsonObject).wrap = { args: { route: "" }, body: { type: "@component/promoBanner", args: { title: "x", route: "${args.route}" } } };
  assert.deepEqual(scanNavigations(document).dynamic, []);
});

test("既定値の ${} は評価しないので、そのまま画面名として読む", () => {
  const document = home("omit") as JsonObject;
  ((document.components as JsonObject).promoBanner as JsonObject).args = { title: "", route: "${state.x}" };
  assert.deepEqual(scanNavigations(document).navigations[0]?.route, "${state.x}");
});

test("同じ引数を出し方の違う遷移が使えば、出し方ごとに拾う", () => {
  const document = home() as JsonObject;
  ((document.components as JsonObject).promoBanner as JsonObject).body = {
    type: "column",
    children: [
      { type: "button", onTap: { type: "navigate", route: "${args.route}" } },
      { type: "button", onTap: { type: "navigate", route: "${args.route}", presentation: "sheet" } },
    ],
  };
  assert.deepEqual(scanNavigations(document).navigations.map((n) => [n.route, n.presentation]), [
    ["winter-sale", "push"],
    ["winter-sale", "sheet"],
    ["cart", "push"],
  ]);
});
