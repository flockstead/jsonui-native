// 画面に要るライブラリの版（src/release-library.ts）。能力表の since を、画面が使う能力について集めて最大を取る。
import assert from "node:assert/strict";
import { test } from "node:test";
import capabilities from "../../../schema/capabilities.json" with { type: "json" };
import type { Json } from "../src/json.ts";
import { checkRelease } from "../src/release-check.ts";
import {
  type Addition,
  BASE_LIBRARY_VERSION,
  compareLibraryVersions,
  type LibraryTable,
  parseLibraryVersion,
  requiredLibrary,
  unsupportedFeatures,
} from "../src/release-library.ts";

const doc = (value: unknown): Json => value as Json;
const additions = capabilities.additions as unknown as Array<Addition & { example: Json }>;
const screenOf = (a: Addition & { example: Json }): Json =>
  doc(a.navigation !== undefined ? { version: 1, navigation: a.example, body: { type: "column" } } : a.action !== undefined ? { version: 1, body: { type: "button", props: { title: "x" }, onTap: [a.example] } } : { version: 1, body: a.example });

/** 版を変えた小さな表（本物の表は全部 0.1.0 なので、最大を取る所はこれで確かめる）。 */
const table: LibraryTable = {
  components: [
    { type: "column", since: "0.1.0" },
    { type: "text", since: "0.1.0" },
    { type: "calendar", since: "0.3.0" },
  ],
  actions: [
    { type: "navigate", since: "0.1.0" },
    { type: "setState", since: "0.1.0" },
  ],
  functions: [
    { name: "length", since: "0.1.0" },
    { name: "formatDate", since: "0.2.0" },
  ],
  additions: [
    { action: "navigate", param: "presentation", value: "sheet", since: "0.2.1", older: "読み飛ばす" },
    { component: "*", prop: "cornerRadius", shape: "object", since: "0.10.0" },
  ],
};

test("版を数で比べる（文字の順でない）。読めない版は null", () => {
  assert.ok(compareLibraryVersions("0.10.0", "0.9.9") > 0);
  assert.equal(compareLibraryVersions("1.2.3", "1.2.3"), 0);
  assert.ok(compareLibraryVersions("1.2.3", "1.2.4") < 0);
  for (const bad of ["", "1.2", "1.2.3.4", "v1.2.3", "1.2.x", "１.２.３"]) assert.equal(parseLibraryVersion(bad), null, bad);
  assert.deepEqual(parseLibraryVersion(" 0.1.0 "), [0, 1, 0]);
});

test("能力表の追加の見本は、どれも自分の能力で版を決める", () => {
  assert.ok(additions.length >= 7);
  for (const a of additions) {
    const req = requiredLibrary(screenOf(a));
    const name = a.navigation !== undefined ? `navigation:${a.navigation}` : `${a.action !== undefined ? `action:${a.action}.${a.param}` : `prop:${a.component}.${a.prop}`}${a.value !== undefined ? `=${a.value}` : ""}${a.shape !== undefined ? `(${a.shape})` : ""}${a.languages !== undefined ? `(${a.languages.join("・")})` : ""}`;
    const feature = req.needs.find((n) => n.feature === name);
    assert.ok(feature, JSON.stringify(a));
    assert.equal(feature.since, a.since);
  }
});

test("使う能力の since の最大が要る版。新しい順に並ぶ", () => {
  const req = requiredLibrary(
    doc({
      version: 1,
      body: {
        type: "column",
        props: { cornerRadius: { topStart: 8 } },
        children: [
          { type: "text", props: { text: "${formatDate(state.d, 'yyyy')}" } },
          { type: "text", props: { text: "x" }, onTap: [{ type: "navigate", route: "a", presentation: "sheet" }] },
        ],
      },
    }),
    table,
  );
  assert.equal(req.version, "0.10.0");
  assert.deepEqual(
    req.needs.slice(0, 3).map((n) => [n.feature, n.since, n.path]),
    [
      ["prop:*.cornerRadius(object)", "0.10.0", "/body/props/cornerRadius"],
      ["action:navigate.presentation=sheet", "0.2.1", "/body/children/1/onTap/0/presentation"],
      ["function:formatDate", "0.2.0", "/body/children/0/props/text"],
    ],
  );
  assert.equal(req.needs[1]?.older, "読み飛ばす");
});

test("値・形が違えば追加に当たらない（数の cornerRadius・push の navigate）", () => {
  const req = requiredLibrary(
    doc({
      version: 1,
      body: { type: "column", props: { cornerRadius: 8 }, onTap: [{ type: "navigate", route: "a", presentation: "push" }] },
    }),
    table,
  );
  assert.equal(req.version, "0.1.0");
  assert.ok(!req.needs.some((n) => n.feature.startsWith("prop:") || n.feature.includes("=")));
});

test("表に無い名前（アプリの部品・関数）・state の初めの値・data の中は版を決めない", () => {
  const req = requiredLibrary(
    doc({
      version: 1,
      state: { s: "${formatDate(x)}" },
      data: { d: { request: { path: "/x", body: { type: "calendar" } } } },
      body: { type: "my.card", props: { text: "${myFn(1)}" } },
    }),
    table,
  );
  assert.equal(req.version, BASE_LIBRARY_VERSION);
  assert.deepEqual(req.needs, []);
});

test("components の部品の中・画面の actions・入れ子の then も見る。同じ能力は最初の場所だけ", () => {
  const req = requiredLibrary(
    doc({
      version: 1,
      components: { c: { body: { type: "calendar" } } },
      actions: { go: [{ type: "setState", path: "a", value: 1, then: [{ type: "navigate", route: "a", presentation: "sheet" }] }] },
      body: { type: "calendar" },
    }),
    table,
  );
  assert.equal(req.version, "0.3.0");
  assert.deepEqual(req.needs.filter((n) => n.feature === "component:calendar").map((n) => n.path), ["/components/c/body/type"]);
  assert.ok(req.needs.some((n) => n.path === "/actions/go/0/then/0/presentation"));
});

test("unsupportedFeatures は library より新しい能力だけ。境界は同じ版なら読める", () => {
  const screen = doc({ version: 1, body: { type: "calendar" } });
  assert.deepEqual(unsupportedFeatures(screen, "0.3.0", table), []);
  assert.deepEqual(unsupportedFeatures(screen, "0.2.9", table)?.map((n) => n.feature), ["component:calendar"]);
  assert.deepEqual(unsupportedFeatures(screen, "0.4.0", table), []);
  assert.equal(unsupportedFeatures(screen, "latest", table), null);
});

test("壊れた入力（深い入れ子・配列のルート）でも止まる", () => {
  let node: Record<string, unknown> = { type: "text" };
  for (let i = 0; i < 5000; i++) node = { type: "column", children: [node] };
  assert.equal(requiredLibrary(doc({ body: node })).version, BASE_LIBRARY_VERSION);
  assert.equal(requiredLibrary(doc([1, 2])).version, BASE_LIBRARY_VERSION);
});

test("checkRelease の library: 届けるアプリより新しい能力を知らせる。渡さなければ知らせない", () => {
  const screens = [{ name: "a", document: doc({ version: 1, body: { type: "toggle", props: { variant: "checkbox", bind: "state.on" } } }) }];
  assert.deepEqual(checkRelease(screens, null, { checkRoutes: false }).filter((i) => i.kind === "library"), []);
  assert.deepEqual(checkRelease(screens, null, { checkRoutes: false, library: "0.1.0" }).filter((i) => i.kind === "library"), []);
  const old = checkRelease(screens, null, { checkRoutes: false, library: "0.0.9" }).filter((i) => i.kind === "library");
  const variant = old.find((i) => i.path === "/body/props/variant");
  assert.ok(variant);
  assert.match(variant.message, /prop:toggle\.variant はライブラリ 0\.1\.0 から（届けるアプリは 0\.0\.9 から）。古いライブラリではスイッチで描く/);
});

test("式として読まない所（部品の args の既定値・scrollTo の target・alert の style）の関数は版を決めない", () => {
  const req = requiredLibrary(
    doc({
      version: 1,
      components: { c: { args: { t: "${formatDate(x)}" }, body: { type: "text" } } },
      body: { type: "column", onTap: [
          { type: "scrollTo", target: "${formatDate(x)}" },
          { type: "alert", title: "x", style: "${formatDate(x)}" },
        ] },
    }),
    table,
  );
  assert.ok(!req.needs.some((n) => n.feature === "function:formatDate"));
  const used = requiredLibrary(doc({ version: 1, components: { c: { body: { type: "text", props: { text: "${formatDate(x)}" } } } } }), table);
  assert.equal(used.version, "0.2.0");
});

test("null・空のアクション列は書かないのと同じで当たらない。@component/ の props は見ない", () => {
  const extra: LibraryTable = { ...table, additions: [...table.additions, { action: "navigate", param: "onDone", since: "0.4.0" }] };
  const req = requiredLibrary(
    doc({
      version: 1,
      body: {
        type: "column",
        props: { cornerRadius: null },
        children: [{ type: "@component/card", props: { cornerRadius: { topStart: 4 } } }],
        onTap: [{ type: "navigate", route: "a", presentation: null, onDone: [] }],
      },
    }),
    extra,
  );
  assert.equal(req.version, "0.1.0");
});

test("checkRelease の library が読めない版なら、1 件だけ知らせて能力は比べない", () => {
  const screens = [{ name: "a", document: doc({ version: 1, body: { type: "text" } }) }];
  const found = checkRelease(screens, null, { checkRoutes: false, library: "latest" }).filter((i) => i.kind === "library");
  assert.equal(found.length, 1);
  assert.match(found[0]?.message ?? "", /latest を読めない/);
});

test("datePicker・calendar の locale は、中国語・韓国語だけ 0.3.0 が要る（地域付き・大文字小文字も）", () => {
  const version = (type: string, locale: unknown) => requiredLibrary({ body: { type, props: { bind: "day", locale } } } as Json).version;
  for (const tag of ["zh-Hant", "zh_TW", "ZH", "ko", "ko-KR"]) assert.equal(version("datePicker", tag), "0.3.0", tag);
  assert.equal(version("calendar", "ko"), "0.3.0");
  for (const tag of ["ja-JP", "en", "kok", "${env.locale}", null]) assert.equal(version("calendar", tag), "0.1.0", String(tag));
});
