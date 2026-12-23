// 公開の前の検査（src/release-check.ts、#881）。書かれていない state・無いデータソースを読む式、無い画面への遷移、捨てられる結果を見つける。
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { Json } from "../src/json.ts";
import { checkDrafts, checkRelease, type CheckScreen } from "../src/release-check.ts";
import { screensIn } from "../src/release-check-files.ts";
import { scopeReads } from "../src/sample.ts";

const screen = (name: string, document: unknown): CheckScreen => ({ name, document: document as Json });
const kinds = (screens: CheckScreen[], app: Json | null = null) => checkRelease(screens, app).map((i) => `${i.kind} ${i.screen ?? "(app)"} ${i.path}`);

test("式が読む state・data の直下のキー（入れ子・関数の引数・添字の式の中も）", () => {
  assert.deepEqual(scopeReads("state.fav[args.item.id] && length(data.items.list) > 0"), [
    { scope: "state", key: "fav" },
    { scope: "data", key: "items" },
  ]);
  assert.deepEqual(scopeReads("state['在庫'] ?? state[item.key]"), [
    { scope: "state", key: "在庫" },
    { scope: "state", key: null },
  ]);
  // 一時スコープ・env は見ない。読めない式は空。
  assert.deepEqual(scopeReads("item.state.x + env.locale"), []);
  assert.deepEqual(scopeReads("state."), []);
});

test("書かれていない state を読む式を知らせる（state・setState・bind・scrollState のどれかにあれば通す）", () => {
  const doc = {
    state: { query: "" },
    body: {
      type: "column",
      children: [
        { type: "text", props: { text: "${state.query} ${state.count} ${state.typo}" } },
        { type: "button", props: { title: "+" }, onTap: { type: "setState", path: "count", value: "${(state.count ?? 0) + 1}" } },
        { type: "toggle", props: { bind: "notify.on" }, visible: "${state.notify.on}" },
        { type: "list", props: { scrollState: "scrolled" }, visible: "${!state.scrolled.atTop}" },
      ],
    },
  };
  assert.deepEqual(kinds([screen("a", doc)]), ["state a /body/children/0/props/text"]);
});

test("setState の path の頭を式で組み立てる画面は、書く先が分からないので state を見ない", () => {
  const doc = { body: { type: "button", props: { title: "${state.x}" }, onTap: { type: "setState", path: "${item.key}", value: 1 } } };
  assert.deepEqual(kinds([screen("a", doc)]), []);
  // 頭が文字なら、後ろが式でも頭のキーを書いたとみなす。
  const fav = { body: { type: "button", props: { title: "${state.fav}" }, onTap: { type: "setState", path: "fav.${item.id}", value: true } } };
  assert.deepEqual(kinds([screen("a", fav)]), []);
});

test("無いデータソースを読む式を知らせる（画面の data・ノードに書いた data にあれば通す）", () => {
  const doc = {
    data: { items: { request: { url: "/items" } } },
    body: {
      type: "column",
      children: [
        { type: "text", props: { text: "${length(data.items)} ${data.itmes}" } },
        { type: "text", data: { detail: { request: { url: "/d" } } }, props: { text: "${data.detail.value.name}" } },
      ],
    },
  };
  // 読み込み中の表示の書き忘れ（release-states.test.ts）はここでは数えない。
  assert.deepEqual(
    kinds([screen("a", doc)]).filter((k) => !k.startsWith("loading")),
    ["data a /body/children/0/props/text"],
  );
});

test("組の中に無い画面への遷移を知らせる（式の route は見ない。骨格のタブ・リンクも見る）", () => {
  const home = {
    body: {
      type: "column",
      children: [
        { type: "button", props: { title: "a" }, onTap: { type: "navigate", route: "detail" } },
        { type: "button", props: { title: "b" }, onTap: [{ type: "navigate", route: "detial" }] },
        { type: "button", props: { title: "c" }, onTap: { type: "navigate", route: "${item.route}" } },
      ],
    },
  };
  const detail = { body: { type: "text", props: { text: "x" } } };
  const app = { tabs: [{ id: "h", label: "h", route: "home" }, { id: "m", label: "m", route: "mypage" }], links: [{ path: "/d", route: "detail" }] };
  assert.deepEqual(kinds([screen("home", home), screen("detail", detail)], app), ["route home /body/children/1/onTap/0/route", "route (app) /tabs/1/route"]);
  // 組が分からないときは遷移を見ない。
  assert.deepEqual(checkRelease([screen("home", home)], app, { checkRoutes: false }), []);
});

test("捨てられる結果を知らせる（onResult 付きで開く画面が result を返さない・result を返す画面を onResult 無しでだけ開く）", () => {
  const nav = (route: string, onResult: boolean) => ({ type: "button", props: { title: route }, onTap: { type: "navigate", route, ...(onResult ? { onResult: { type: "setState", path: "picked", value: "${result}" } } : {}) } });
  const home = { state: { picked: null }, body: { type: "column", children: [nav("picker", true), nav("plain", true), nav("form", false), { type: "text", props: { text: "${state.picked}" } }] } };
  const picker = { body: { type: "button", props: { title: "ok" }, onTap: { type: "back", result: "x" } } };
  const plain = { body: { type: "button", props: { title: "ok" }, onTap: { type: "back" } } };
  const form = { body: { type: "button", props: { title: "ok" }, onTap: { type: "back", result: 1 } } };
  assert.deepEqual(kinds([screen("home", home), screen("picker", picker), screen("plain", plain), screen("form", form)]), ["result home /body/children/1/onTap/onResult", "result form "]);
});

test("見本のアプリの画面の組は、どれも問題なし", () => {
  const root = join(import.meta.dirname, "..", "samples");
  for (const dir of readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== "html")) {
    const issues = checkRelease(screensIn(join(root, dir.name)), null);
    assert.deepEqual(issues, [], dir.name);
  }
});

test("配信の下書きの組：下書きの無い画面も行き先には数え、骨格の報告には骨格の名前を付ける", () => {
  const home = { body: { type: "button", props: { title: "${state.x}" }, onTap: { type: "navigate", route: "old" } } };
  const issues = checkDrafts(
    [
      { name: "home", draft: home as Json },
      { name: "old", draft: null },
    ],
    [{ name: "shop", draft: { tabs: [{ id: "h", label: "h", route: "home" }, { id: "x", label: "x", route: "gone" }] } }],
  );
  assert.deepEqual(
    issues.map((i) => `${i.kind} ${i.app ?? i.screen} ${i.path}`),
    ["state home /body/props/title", "route shop /tabs/1/route"],
  );
});

test("配信の下書きの組：部品の束の下書きも検査に渡し、束の報告は骨格ごとに繰り返さない", () => {
  const home = { body: { type: "@component/card", args: { title: "x", colour: "red" } } };
  const library = { components: { card: { args: { title: null }, body: { type: "text", props: { text: "${args.title}" }, swipeActions: { trailing: [] } } } } };
  const screens = [{ name: "home", draft: home as Json }];
  const apps = [
    { name: "a", draft: { tabs: [{ id: "h", label: "h", route: "home" }] } as Json },
    { name: "b", draft: { tabs: [{ id: "h", label: "h", route: "home" }] } as Json },
  ];
  const without = checkDrafts(screens, apps).map((i) => `${i.kind} ${i.app ?? i.screen} ${i.path}`);
  const withLibrary = checkDrafts(screens, apps, [], [{ name: "shop", draft: library as Json }, { name: "empty", draft: null }]).map((i) => `${i.kind} ${i.app ?? i.screen} ${i.path}`);
  assert.deepEqual(without, []);
  assert.deepEqual(withLibrary, ["args home /body/args/colour", "place null (束)/components/card/body/swipeActions"]);
});
