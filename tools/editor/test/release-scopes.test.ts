// 見えない所で読む一時スコープの名前（src/release-scopes.ts）。両 OS で報告なしに null になる所。
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Json } from "../src/json.ts";
import { checkRelease } from "../src/release-check.ts";
import { checkAppScopes, checkScopes } from "../src/release-scopes.ts";

const found = (document: unknown) => checkScopes(document as Json).map((i) => `${i.path} ${i.message.split(" ")[0]}`);
const text = (value: string) => ({ type: "text", props: { text: value } });
const set = (value: string) => [{ type: "setState", path: "x", value }];
const all = "${item.a} ${index} ${result} ${link} ${page.index}";

test("どこにも囲まれていない所では、どの名前も見えない。`$${` の文字と state の初めの値は見ない", () => {
  assert.deepEqual(found({ state: { x: "${item}" }, body: text(all) }), ["item", "index", "result", "link", "page"].map((n) => `/body/props/text ${n}`));
  assert.deepEqual(found({ body: text("$${item.name} 'item' ${'item'} ${state.item} ${state.rows[0].index}") }), []);
  assert.deepEqual(found({ body: text("${state.rows[index]} ${length(item.tags)} ${item ? 1 : -item.n}") }), ["/body/props/text item", "/body/props/text index"]);
});

test("item・index は項目の中と、ピン・行・カードの列で見える。header・empty では見えない", () => {
  const row = text("${item.a} ${index}");
  const tap = set("${item.a}${index}");
  assert.deepEqual(found({
    body: {
      type: "column",
      children: [
        { type: "list", props: { items: [] }, template: { ...row, onTap: tap, swipeActions: { trailing: [{ label: "${item.a}", onTap: tap }] } }, sectionHeader: row },
        { type: "swipeCards", props: { items: [] }, template: row, leftOverlay: row, rightOverlay: row, onSwipeLeft: tap, onSwipeRight: tap },
        { type: "map", props: {}, onPinTap: tap },
        { type: "table", props: { columns: ["a"], rows: [] }, onRowTap: tap },
        { type: "list", props: { items: [] }, template: row, header: row, empty: row, onEndReached: tap },
      ],
    },
  }), ["header/props/text", "empty/props/text", "onEndReached/0/value"].flatMap((at) => [`/body/children/4/${at} item`, `/body/children/4/${at} index`]));
});

test("result・link・page の見える所", () => {
  const request = { type: "request", request: { body: "${result}" }, onSuccess: set("${result.id}"), onFailure: [{ type: "alert", title: "${result.error.message}", buttons: [{ label: "OK", onTap: set("${result}") }] }] };
  assert.deepEqual(found({
    data: { list: { request: { page: "${page.index}" }, paging: { items: "items" } }, one: { request: { page: "${page.index}" } } },
    body: { type: "column", children: [{ type: "button", props: { title: "x" }, onTap: [request, ...set("${result}")] }, { type: "markdown", props: { text: "x" }, onLink: set("${link}"), onTap: set("${link}") }] },
  }), [
    "/data/one/request/page page",
    "/body/children/0/onTap/0/request/body result",
    "/body/children/0/onTap/1/value result",
    "/body/children/1/onTap/0/value link",
  ]);
});

test("部品・actions・onResult の中では、使う所の item は見えない（中の一覧の item は見える）", () => {
  const messages = checkScopes({
    components: { cell: { args: { t: "${item}" }, body: { type: "column", children: [text("${item.name}"), { type: "list", props: { items: [] }, template: text("${item}") }] } } },
    actions: { save: set("${item.id}") },
    body: { type: "list", props: { items: [] }, template: { type: "@component/cell", args: { t: "${item.t}" }, onTap: [{ type: "navigate", route: "edit", params: { id: "${item.id}" }, onResult: set("${item.id}${result.a}") }] } },
  } as unknown as Json);
  assert.deepEqual(messages.map((i) => i.path), ["/components/cell/body/children/0/props/text", "/actions/save/0/value", "/body/template/onTap/0/onResult/0/value"]);
  assert.match(messages[0]?.message ?? "", /args で渡す/);
  assert.match(messages[1]?.message ?? "", /call の args/);
  assert.match(messages[2]?.message ?? "", /onResult の中では/);
});

test("登録部品・アプリのアクション・params の中の onResult・onSuccess は、囲む所のスコープのまま", () => {
  const taps = [
    { type: "scan", onResult: set("${item.a}${result}") },
    { type: "custom", name: "x", params: { onResult: "${item.a}", onSuccess: "${index}" } },
    { type: "navigate", route: "a", params: { onResult: "${item.a}" } },
  ];
  assert.deepEqual(found({ body: { type: "list", props: { items: [] }, template: { type: "scanner", onResult: set("${item.a}${index}"), onTap: taps } } }), [
    "/body/template/onTap/0/onResult/0/value result",
  ]);
});

test("公開の前の検査が、画面と部品の束の両方で知らせる", () => {
  const bad = text("${item.name}");
  const issues = checkRelease([{ name: "home", document: { version: 1, body: bad } as unknown as Json }], null, {
    componentLibrary: { version: 1, components: { card: { body: bad } } } as unknown as Json,
  }).filter((i) => i.message.startsWith("item "));
  assert.deepEqual(issues.map((i) => [i.screen, i.kind, i.path]), [["home", "args", "/body/props/text"], [null, "args", "(束)/components/card/body/props/text"]]);
});

test("アプリの骨格では、label・badge が読めるのは env だけで、route・params の式は文字のまま", () => {
  const app = {
    version: 1,
    tabs: [
      { id: "a", label: "${item.name}", route: "a", badge: "${state.count > 0 ? data.x.value : env.unread}" },
      { id: "b", label: "${env.name ?? 'マイページ'}", route: "b", badge: "${env.item}", params: { filter: ["${env.user}"], "a/b": "$${env.user}" } },
      { id: "c", label: "$${item}", route: "${env.home}", badge: 3 },
    ],
    links: [
      { pattern: "/items/{id}", route: "item", params: { id: "{id}", "x/y": "${id}" } },
      { pattern: "/n", route: "${env.home}" },
      null,
    ],
  } as unknown as Json;
  assert.deepEqual(checkAppScopes(app).map((i) => `${i.path} ${i.message.split(" ")[0]}`), [
    "/tabs/0/label item",
    "/tabs/0/badge state",
    "/tabs/0/badge data",
    "/tabs/1/params/filter/0 ここの",
    "/tabs/1/params/a~1b ここの",
    "/tabs/2/route ここの",
    "/links/0/params/x~1y ここの",
    "/links/1/route ここの",
  ]);
  for (const odd of [null, [], { tabs: {}, links: "x" }, { tabs: [null, 1] }]) assert.deepEqual(checkAppScopes(odd as unknown as Json), []);
  const issues = checkRelease([], app, {}).filter((i) => i.kind === "args");
  assert.equal(issues.length, 8);
  assert.equal(issues[0]?.screen, null);
  // env. の付け忘れと、式として読まない名前。
  assert.deepEqual(
    checkAppScopes({ initialTab: "${env.t}", theme: "${env.t}", tabs: [{ label: "${unread}", badge: "${length(names)}" }] } as unknown as Json).map((i) => `${i.path} ${i.message.split(" ")[0]}`),
    ["/initialTab ここの", "/theme ここの", "/tabs/0/label unread", "/tabs/0/badge names"],
  );
});

test("骨格の params に書いた式は、式の誤り・要る版としては知らせない（読まれないので、知らせは 1 つ）", () => {
  const app = { tabs: [{ id: "a", label: "${1 +}", route: "a", params: { x: "${1 +}", y: "${nope(1)}", z: "${filter(env.a, 'b', 1)}", w: "閉じない ${env" } }] } as unknown as Json;
  const issues = checkRelease([], app, { library: "0.1.0" }).filter((i) => i.kind !== "route");
  assert.deepEqual(issues.map((i) => `${i.kind} ${i.path}`).sort(), [
    "args /tabs/0/params/w", "args /tabs/0/params/x", "args /tabs/0/params/y", "args /tabs/0/params/z", "expression /tabs/0/label",
  ]);
});
