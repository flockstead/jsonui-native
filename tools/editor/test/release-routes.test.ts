// 画面に渡す値の渡し忘れ（src/release-routes.ts）。画面が読む env.route のキーを、開く所のどれも params に渡さないものを見つける。
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Json } from "../src/json.ts";
import { checkRelease } from "../src/release-check.ts";
import { checkRouteParams, readsRoute, unopenedRouteReaders } from "../src/release-routes.ts";

const screen = (name: string, document: unknown) => ({ name, document: document as Json });
const open = (route: string, params?: unknown) => ({ type: "button", props: { label: "go" }, onTap: { type: "navigate", route, ...(params === undefined ? {} : { params }) } });
const detail = screen("detail", { body: { type: "text", props: { text: "${env.route.id} ${env.route.tab}" } } });
const found = (screens: Array<{ name: string; document: Json }>, app: unknown = {}, library: unknown = null) =>
  checkRouteParams(screens, app as Json, library as Json).map((i) => `${i.screen} ${i.path} ${i.message.split(" ")[0]}`);

test("どの開く所も params に渡さないキーを知らせる（1 か所でも渡せば通す）", () => {
  const list = screen("list", { body: { type: "column", children: [open("detail", { id: "${item.id}" }), open("detail", { id: 1, tab: "a" })] } });
  assert.deepEqual(found([list, detail]), []);
  const onlyId = screen("list", { body: { type: "column", children: [open("detail", { id: 1 }), open("detail")] } });
  assert.deepEqual(found([onlyId, detail]), ["detail /body/props/text env.route.tab"]);
});

test("開く所が無い画面・params を式 1 つで渡す所がある画面・env.route を丸ごと読む画面は見ない", () => {
  assert.deepEqual(found([detail]), []);
  const whole = screen("list", { body: { type: "column", children: [open("detail", "${state.p}"), open("detail")] } });
  assert.deepEqual(found([whole, detail]), []);
  const reader = screen("detail", { body: { type: "text", props: { text: "${env.route[state.k]} ${env.route.id}" } } });
  assert.deepEqual(found([screen("list", { body: open("detail") }), reader]), []);
  const dumps = screen("detail", { body: { type: "text", props: { text: "${env.route} ${env.route.id}" } } });
  assert.deepEqual(found([screen("list", { body: open("detail") }), dumps]), []);
});

test("式で組み立てる route の navigate は開く所に数えない", () => {
  const dynamic = screen("list", { body: { type: "column", children: [open("${state.to}", { tab: 1 }), open("detail", { id: 1 })] } });
  assert.deepEqual(found([dynamic, detail]), ["detail /body/props/text env.route.tab"]);
});

test("骨格のタブ・リンクと部品の束の navigate も開く所に数える", () => {
  const app = { tabs: [{ label: "a", icon: "house", route: "detail", params: { tab: "home" } }], links: [{ pattern: "/d/{id}", route: "detail", params: { id: "{id}" } }] };
  assert.deepEqual(found([detail], app), []);
  assert.deepEqual(found([detail], { links: [{ pattern: "/d", route: "detail" }] }), ["detail /body/props/text env.route.id", "detail /body/props/text env.route.tab"]);
  const library = { components: { card: { body: open("detail", { id: 1, tab: 2 }) } } };
  assert.deepEqual(found([screen("list", { body: open("detail") }), detail], {}, library), []);
});

test("画面の components の中の読みも数え、ほかの画面の state・env の読みは数えない", () => {
  const withPart = screen("detail", {
    components: { head: { body: { type: "text", props: { text: "${env.route.slug}" } } } },
    body: { type: "text", props: { text: "${env.locale} ${route.x}" } },
  });
  assert.deepEqual(found([screen("list", { body: open("detail", { id: 1 }) }), withPart]), ["detail /components/head/body/props/text env.route.slug"]);
});

test("公開の前の検査は骨格を渡したときだけ見る（route の報告）", () => {
  const list = screen("list", { body: open("detail", { id: 1 }) });
  assert.deepEqual(checkRelease([list, detail], null).filter((i) => i.message.startsWith("env.route")), []);
  const issues = checkRelease([list, detail], {} as Json).filter((i) => i.message.startsWith("env.route"));
  assert.deepEqual(issues.map((i) => `${i.kind} ${i.screen} ${i.path}`), ["route detail /body/props/text"]);
  assert.deepEqual(checkRelease([list, detail], {} as Json, { checkRoutes: false }).filter((i) => i.message.startsWith("env.route")), []);
});

test("knownRoutes の画面への遷移は在るものとして数え、渡す値の検査は続ける（一部の画面だけを見るとき）", () => {
  const list = screen("list", { body: { type: "column", children: [open("detail", { id: 1 }), open("cart")] } });
  const kinds = (options: Parameters<typeof checkRelease>[2]) => checkRelease([list, detail], {}, options).filter((i) => i.kind === "route").map((i) => `${i.screen} ${i.message.split(" ")[0]}`);
  assert.deepEqual(kinds({}), ["list 行き先の画面", "detail env.route.tab"]);
  assert.deepEqual(kinds({ knownRoutes: ["cart"] }), ["detail env.route.tab"]);
  assert.deepEqual(kinds({ checkRoutes: false }), []);
});

test("unopenedRouteReaders: env.route を読むのに開く所が組・骨格・束に無い画面の名前（#1377）", () => {
  const reader = { version: 1, body: { type: "text", props: { text: "${env.route.id}" } } } as unknown as Json;
  const plain = { version: 1, body: { type: "text", props: { text: "x" } } } as unknown as Json;
  const opener = { version: 1, body: { type: "button", props: { title: "開く" }, onTap: { type: "navigate", route: "detail", params: { id: 1 } } } } as unknown as Json;
  assert.deepEqual(unopenedRouteReaders([{ name: "detail", document: reader }, { name: "home", document: plain }], null, null), ["detail"]);
  assert.deepEqual(unopenedRouteReaders([{ name: "detail", document: reader }, { name: "home", document: opener }], null, null), []);
  assert.deepEqual(unopenedRouteReaders([{ name: "detail", document: reader }], { tabs: [{ route: "detail" }] } as unknown as Json, null), []);
  assert.equal(readsRoute(reader), true);
  assert.equal(readsRoute(plain), false);
});
