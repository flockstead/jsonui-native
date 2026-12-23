// アプリの能力宣言（src/release-app.ts、#1069）。宣言に無い custom・params・props・関数の引数の数・env のキーを知らせる。
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import type { Json } from "../src/json.ts";
import { type AppCapabilities, checkAppCapabilities, declaredNames, parseAppCapabilities } from "../src/release-app.ts";
import { checkRelease } from "../src/release-check.ts";
import { screensIn } from "../src/release-check-files.ts";

const doc = (value: unknown): Json => value as Json;
const button = (...actions: unknown[]) => doc({ version: 1, body: { type: "button", props: { title: "x" }, onTap: actions } });

const caps: AppCapabilities = {
  library: "0.1.0",
  components: { rating: { props: ["value", "max"] } },
  actions: { openCart: { params: { count: { type: "integer" } } } },
  custom: {
    share: { params: { id: { type: "string", required: true }, note: { type: "any" } } },
    logout: { params: {} },
    free: {},
  },
  functions: { price: { minArgs: 1, maxArgs: 2 }, join2: { minArgs: 0, maxArgs: null } },
  routes: { settings: { params: { tab: { type: "string" } } } },
  env: ["locale", "カートの数"],
};

const messages = (document: Json, c: AppCapabilities = caps) => checkAppCapabilities(document, c).map((i) => `${i.path}: ${i.message}`);

test("宣言の JSON を読む。形の違う所は場所付きで返し、読めた所は使う", () => {
  const { capabilities, errors } = parseAppCapabilities(
    doc({
      library: "1.2",
      custom: { a: { params: { x: { type: "str" } } }, b: { params: { y: { type: "string", required: true } } } },
      functions: { f: { minArgs: 2, maxArgs: 1 }, g: { minArgs: 0 } },
      env: ["a", 1],
      extra: true,
    }),
  );
  assert.deepEqual(errors.map((e) => e.path).sort(), ["/custom/a/params/x", "/env", "/extra", "/functions/f", "/library"]);
  assert.deepEqual(capabilities.custom?.b, { params: { y: { type: "string", required: true } } });
  assert.deepEqual(capabilities.functions, { g: { minArgs: 0, maxArgs: null } });
  assert.equal(capabilities.library, undefined);
  assert.equal(parseAppCapabilities(doc([1])).errors.length, 1);
});

test("custom: 宣言に無い name・無いキー・必須の書き忘れ・式でない値の型の違い", () => {
  assert.deepEqual(messages(button({ type: "custom", name: "shar", params: { id: "a" } })), [
    "/body/onTap/0/name: custom の name「shar」はアプリが宣言していない（受けなければ何もしない）",
  ]);
  assert.deepEqual(messages(button({ type: "custom", name: "share", params: { id: 3, extra: 1 } })), [
    "/body/onTap/0/params/id: custom share の params の id は string（アプリの型で読めず、処理が失敗する）",
    "/body/onTap/0/params/extra: custom share の params に、アプリが宣言していないキー extra がある（アプリは読まない）",
  ]);
  assert.deepEqual(messages(button({ type: "custom", name: "share" })), [
    "/body/onTap/0/params: custom share の params に必須のキー id が無い（アプリの型で読めず、処理が失敗する）",
  ]);
  // 式は評価するまで型が分からないので通す。params を式 1 つで渡すときも見ない。params の無い宣言は見ない。
  assert.deepEqual(messages(button({ type: "custom", name: "share", params: { id: "${item.id}", note: [1] } })), []);
  assert.deepEqual(messages(button({ type: "custom", name: "share", params: "${state.p}" })), []);
  assert.deepEqual(messages(button({ type: "custom", name: "free", params: { anything: 1 } })), []);
  assert.deepEqual(messages(button({ type: "custom", name: "${state.n}" })), []);
  assert.deepEqual(messages(button({ type: "custom", name: "logout", params: { x: 1 } })).length, 1);
  // 日本語・絵文字の名前も、そのままの文字で比べる。
  assert.equal(messages(button({ type: "custom", name: "共有❤️" })).length, 1);
});

test("custom の項目が宣言に無ければ custom は見ない", () => {
  assert.deepEqual(messages(button({ type: "custom", name: "anything" }), { env: [] }), []);
});

test("アプリのアクションのパラメータ・アプリの画面への params を見る", () => {
  assert.deepEqual(messages(button({ type: "openCart", count: 1.5 })), ["/body/onTap/0/count: アクション openCart の params の count は integer（アプリの型で読めず、処理が失敗する）"]);
  assert.deepEqual(messages(button({ type: "openCart", count: 2 })), []);
  assert.deepEqual(messages(button({ type: "navigate", route: "settings", params: { tab: 1, x: 2 } })).length, 2);
  // 配信の画面（宣言に無い route）の params は見ない。
  assert.deepEqual(messages(button({ type: "navigate", route: "shop-home", params: { anything: 1 } })), []);
});

test("カスタムコンポーネントの props のキー", () => {
  const screen = doc({ version: 1, body: { type: "column", children: [{ type: "rating", props: { value: 3, maxx: 5 } }] } });
  assert.deepEqual(messages(screen), ["/body/children/0/props/maxx: 部品 rating の props に、アプリが宣言していないキー maxx がある"]);
});

test("アプリの関数の引数の数（境界：min−1・min・max・max+1、上限なし）", () => {
  const text = (expr: string) => doc({ version: 1, body: { type: "text", props: { text: `\${${expr}}` } } });
  assert.equal(messages(text("price()")).length, 1);
  assert.deepEqual(messages(text("price(1)")), []);
  assert.deepEqual(messages(text("price(1, 2)")), []);
  assert.match(messages(text("price(1, 2, 3)"))[0] ?? "", /price を引数 3 個で呼んでいるが、宣言は 1〜2 個/);
  assert.deepEqual(messages(text("join2(1, 2, 3, 4, 5)")), []);
  // 式として読まない所（部品の args の既定値）は見ない。
  assert.deepEqual(messages(doc({ version: 1, components: { c: { args: { t: "${price()}" }, body: { type: "text" } } } })), []);
});

test("env のキー：宣言に無いものを 1 回だけ知らせる。now・route はライブラリが入れる", () => {
  const text = (expr: string) => doc({ version: 1, body: { type: "text", props: { text: expr } } });
  assert.deepEqual(messages(text("${env.locale} ${env.now} ${env.route.id} ${env['カートの数']}")), []);
  assert.deepEqual(messages(text("${env.unread} ${env.unread}")), ["/body/props/text: env.unread はアプリが入れると宣言していない（いつも null）"]);
  assert.deepEqual(messages(text("${env[state.k]}")), []);
  assert.deepEqual(messages(text("${env.unread}"), {}), []);
});

test("checkRelease の app: 宣言から関数・部品・アクション・版・行き先を決める", () => {
  const screens = [
    {
      name: "home",
      document: doc({
        version: 1,
        body: {
          type: "column",
          children: [
            { type: "rating", props: { value: "${price(1)}" } },
            { type: "button", props: { title: "x" }, onTap: [{ type: "navigate", route: "settings" }, { type: "openCart" }, { type: "custom", name: "nope" }] },
            { type: "stars" },
          ],
        },
      }),
    },
  ];
  const issues = checkRelease(screens, null, { app: caps });
  const kinds = issues.map((i) => `${i.kind}:${i.path}`);
  assert.ok(kinds.includes("app:/body/children/1/onTap/2/name"));
  assert.ok(kinds.includes("component:/body/children/2/type"));
  assert.ok(!kinds.some((k) => k.startsWith("function:") || k.startsWith("route:") || k.startsWith("action:")), kinds.join("\n"));
  // 明示した名前の組が勝つ。
  assert.ok(checkRelease(screens, null, { app: caps, components: new Set(["rating", "stars"]) }).every((i) => i.path !== "/body/children/2/type"));
  assert.deepEqual(declaredNames({}), { functions: null, components: null, actions: null, routes: new Set() });
});

test("見本のアプリの宣言（examples/shared/capabilities.json）で、見本の画面はどれも宣言に無いものを使わない", () => {
  const root = new URL("../samples/", import.meta.url);
  const { capabilities, errors } = parseAppCapabilities(JSON.parse(readFileSync(new URL("../../../examples/shared/capabilities.json", import.meta.url), "utf8")) as Json);
  assert.deepEqual(errors, []);
  let seen = 0;
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const appPath = new URL(`${entry.name}.app.json`, root);
    const app = existsSync(appPath) ? (JSON.parse(readFileSync(appPath, "utf8")) as Json) : null;
    const screens = screensIn(new URL(`${entry.name}/`, root).pathname);
    seen += screens.length;
    const found = checkRelease(screens, app, { app: capabilities }).filter((i) => i.kind === "app" || i.kind === "action" || i.kind === "component" || i.kind === "function");
    assert.deepEqual(found, [], entry.name);
  }
  assert.ok(seen > 50, `見本の画面が少なすぎる（${seen}）`);
});

test("レビューで見つけた誤検出・見逃し（スタイルのキー・前後に文字のある式・骨格のタブ・組み込みの関数の名前）", () => {
  // スタイル・読み上げ・style は、カスタムコンポーネントにも書ける（ライブラリが受け持つ）。
  const styled = doc({ version: 1, body: { type: "rating", props: { value: 3, padding: 8, accessibilityLabel: "評価", style: "card", stars: 5 } } });
  assert.deepEqual(checkAppCapabilities(styled, caps).map((i) => i.path), ["/body/props/stars"]);
  // 前後に文字がある値は文字列になる。式 1 つだけなら評価するまで分からない。
  const counted = button({ type: "openCart", count: "${state.n}" }, { type: "openCart", count: "count ${state.n}" });
  assert.deepEqual(checkAppCapabilities(counted, caps).map((i) => i.path), ["/body/onTap/1/count"]);
  // 骨格のタブの params も、行き先の宣言と比べる。
  const app = doc({ version: 1, tabs: [{ id: "a", label: "a", route: "settings", params: { tab: 1, wrong: 1 } }] });
  assert.deepEqual(checkAppCapabilities(app, caps).map((i) => i.path), ["/tabs/0/params/tab", "/tabs/0/params/wrong"]);
  // 組み込みと同じ名前の関数は宣言できない。
  const { capabilities, errors } = parseAppCapabilities(doc({ functions: { length: { minArgs: 1, maxArgs: 1 }, mine: { minArgs: 0 } } }));
  assert.deepEqual(errors.map((e) => e.path), ["/functions/length"]);
  assert.deepEqual(Object.keys(capabilities.functions ?? {}), ["mine"]);
});
