// 公開の前の type の検査（src/release-types.ts、#1068）。知らない部品・アクションの type を、能力表とアプリの登録で見つける。
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import type { Json } from "../src/json.ts";
import { checkRelease } from "../src/release-check.ts";
import { BUILTIN_ACTIONS, BUILTIN_COMPONENTS, checkTypes, NODE_SLOTS } from "../src/release-types.ts";

const doc = (value: unknown): Json => value as Json;

test("能力表の部品・アクションに主な組み込みが入っている（表の中身の突き合わせは schema/tools/check_samples.py）", () => {
  for (const type of ["text", "button", "list", "column"]) assert.ok(BUILTIN_COMPONENTS.has(type), type);
  for (const type of ["setState", "navigate", "custom", "back"]) assert.ok(BUILTIN_ACTIONS.has(type), type);
});

test("NODE_SLOTS はスキーマの nodeRules で node を値に持つキーと同じ", () => {
  const schema = JSON.parse(readFileSync(new URL("../../../schema/jsonui.schema.json", import.meta.url), "utf8"));
  const found = new Set<string>();
  for (const rule of schema.$defs.nodeRules.allOf as Array<{ then?: { properties?: Record<string, unknown> } }>) {
    for (const [key, value] of Object.entries(rule.then?.properties ?? {})) {
      if (JSON.stringify(value).includes('"#/$defs/node"')) found.add(key);
    }
  }
  assert.deepEqual([...found].sort(), [...NODE_SLOTS].sort());
});

test("綴り違いの部品とアクションを候補つきで知らせる", () => {
  const issues = checkTypes(
    doc({
      version: 1,
      body: { type: "column", children: [{ type: "buton", onTap: [{ type: "setStat", path: "a", value: 1 }] }] },
    }),
  );
  assert.deepEqual(
    issues.map((i) => [i.kind, i.path]),
    [
      ["component", "/body/children/0/type"],
      ["action", "/body/children/0/onTap/0/type"],
    ],
  );
  assert.match(issues[0]!.message, /button の書き間違い/);
  assert.match(issues[1]!.message, /setState の書き間違い/);
});

test("アプリが登録した部品・アクションは知らせない（渡さないと知らせる）", () => {
  const document = doc({ version: 1, body: { type: "rating", onChange: [{ type: "openCart" }] } });
  assert.equal(checkTypes(document).length, 2);
  assert.deepEqual(checkTypes(document, new Set(["rating"]), new Set(["openCart"])), []);
});

test("差し込み口・入れ子のアクション・アクションの中の項目・部品の定義・名前付きのアクションをたどる", () => {
  const issues = checkTypes(
    doc({
      version: 1,
      body: {
        type: "list",
        template: { type: "txt" },
        empty: { type: "column", children: [{ type: "imag" }] },
        menu: [{ title: "x", onTap: [{ type: "bogus1" }] }],
      },
      components: { card: { body: { type: "boxx" } } },
      actions: { go: [{ type: "if", condition: true, then: [{ type: "bogus2" }], else: [{ type: "alert", buttons: [{ title: "ok", onTap: [{ type: "bogus3" }] }] }] }] },
    }),
  );
  assert.deepEqual(issues.map((i) => i.path).sort(), [
    "/actions/go/0/else/0/buttons/0/onTap/0/type",
    "/actions/go/0/then/0/type",
    "/body/empty/children/0/type",
    "/body/menu/0/onTap/0/type",
    "/body/template/type",
    "/components/card/body/type",
  ].sort());
});

test("transition・appear・scrollEffect・props・data・state の type は部品とみなさない、@component/ も見ない", () => {
  const document = doc({
    version: 1,
    state: { x: { type: "weird" } },
    data: { feed: { type: "whatever" } },
    body: {
      type: "@component/card",
      transition: { type: "slide" },
      appear: { type: "fade" },
      props: { type: "nope", items: [{ type: "also" }] },
    },
  });
  assert.deepEqual(checkTypes(document), []);
});

test("body の無いノード 1 つの画面もたどる", () => {
  const issues = checkTypes(doc({ type: "column", children: [{ type: "txt" }] }));
  assert.deepEqual(issues.map((i) => i.path), ["/children/0/type"]);
});

test("値・引数の中の onX という名前のキーはアクションとみなさない", () => {
  const document = doc({
    version: 1,
    body: {
      type: "button",
      props: { title: "x", items: [{ onSale: { type: "x" } }] },
      onTap: [
        { type: "setState", path: "a", value: [{ onSale: { type: "x" } }] },
        { type: "custom", name: "n", args: { list: [{ onTap: [{ type: "y" }] }] } },
      ],
    },
  });
  assert.deepEqual(checkTypes(document, null, new Set()), []);
});

test("壊れた入力でも止まる（深い入れ子・配列でない children）", () => {
  let node: Record<string, unknown> = { type: "text" };
  for (let i = 0; i < 2000; i++) node = { type: "column", children: [node] };
  assert.deepEqual(checkTypes(doc({ version: 1, body: node })), []);
  assert.deepEqual(checkTypes(doc({ version: 1, body: { type: "column", children: { type: "x" } } })), []);
  assert.deepEqual(checkTypes(doc(null)), []);
});

test("checkRelease が type の報告を画面ごとに返し、見本はどれも知らせない", () => {
  const issues = checkRelease([{ name: "home", document: doc({ version: 1, body: { type: "buton" } }) }], null, {});
  assert.deepEqual(issues.map((i) => [i.screen, i.kind]), [["home", "component"]]);
  const root = new URL("../samples/", import.meta.url);
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const folder = entry.name;
    const dir = new URL(`${folder}/`, root);
    const screens = readdirSync(dir)
      .filter((f) => f.endsWith(".json"))
      .map((f) => ({ name: f, document: JSON.parse(readFileSync(new URL(f, dir), "utf8")) as Json }));
    const found = screens.flatMap((s) => checkTypes(s.document));
    assert.deepEqual(found, [], folder);
  }
});
