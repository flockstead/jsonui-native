// その部品では走らないイベント（src/release-events.ts）。スキーマは通るが、両 OS で何もしない所。
import assert from "node:assert/strict";
import { test } from "node:test";
import capabilities from "../../../schema/capabilities.json" with { type: "json" };
import type { Json } from "../src/json.ts";
import { checkRelease } from "../src/release-check.ts";
import { checkEvents, EVENT_TYPES } from "../src/release-events.ts";
import { NODE_EVENTS } from "../src/release-keys.ts";

const tap = [{ type: "back" }];
const body = (...children: unknown[]) => ({ body: { type: "column", children } });
const paths = (document: unknown) => checkEvents(document as Json).map((i) => i.path);

test("表は知っているイベントを全部持ち、部品の名前は能力表にある", () => {
  assert.deepEqual(new Set([...EVENT_TYPES.keys(), "onAppear", "onDisappear", "onExpire"]), new Set(NODE_EVENTS));
  const known = new Set(capabilities.components.map((c) => c.type));
  for (const [event, types] of EVENT_TYPES) for (const type of types) assert.ok(known.has(type), `${event}: ${type}`);
});

test("押せる部品・値を書く部品は仕様の一覧どおり（13 節・13.1 節）", () => {
  const silent = (event: string) => capabilities.components.map((c) => c.type)
    .filter((type) => paths({ body: { type, props: { bind: "x" }, [event]: tap } }).length === 0).sort();
  assert.deepEqual(silent("onTap"), ["button", "column", "icon", "image", "row", "stack", "text"]);
  assert.deepEqual(silent("onChange"), ["calendar", "datePicker", "pager", "panel", "picker", "slider", "table", "textField", "toggle"]);
});

test("部品ごとに、走らないイベントだけを知らせる", () => {
  for (const { type } of capabilities.components) {
    const node: Record<string, unknown> = { type, props: { bind: "x", submitLabel: "send", format: "markdown", reorder: { bind: "x" } } };
    for (const event of NODE_EVENTS) node[event] = tap;
    const expected = [...EVENT_TYPES].filter(([, types]) => !types.includes(type)).map(([event]) => `/body/${event}`);
    assert.deepEqual(paths({ body: node }), expected, type);
  }
});

test("押せない部品の onTap は直し方も伝える。空の列・null・登録部品・束の部品・アクションの中は見ない", () => {
  const doc = body(
    { type: "scroll", children: [], onTap: tap },
    { type: "list", props: { items: [] }, onTap: [], onLongPress: null },
    { type: "scroll", children: [], onTap: { do: [], finally: [] } },
    { type: "ratingStars", onTap: tap },
    { type: "@component/card", onTap: tap },
    { type: "button", props: { title: "x" }, onTap: [{ type: "alert", title: "?", buttons: [{ label: "OK", onTap: tap }] }] },
  );
  assert.deepEqual(checkEvents(doc as Json), [
    { path: "/body/children/0/onTap", message: "scroll の onTap は走らない（押せるのは button・text・image・icon・column・row・stack。中の部品か、囲む stack に書く）" },
  ]);
});

test("複数行の textField の onSubmit は submitLabel が要る（行数の境目は 1 と 2）", () => {
  const field = (props: object) => ({ type: "textField", props: { bind: "memo", ...props }, onSubmit: tap });
  assert.deepEqual(paths(body(
    field({}),
    field({ minRows: 1, maxRows: 1 }),
    field({ minRows: 2 }),
    field({ maxRows: 2 }),
    field({ maxRows: 4, submitLabel: null }),
    field({ maxRows: 4, submitLabel: "send" }),
    field({ maxRows: 4, submitLabel: "${state.label}" }),
    field({ maxRows: "${state.rows}" }),
    field({ maxRows: 4, secure: true }),
    field({ maxRows: 4, secure: "${state.hide}" }),
    field({ maxRows: 4, secure: false }),
    field({ minRows: 2, maxRows: "${state.rows}" }),
  )), ["/body/children/2/onSubmit", "/body/children/3/onSubmit", "/body/children/4/onSubmit", "/body/children/10/onSubmit", "/body/children/11/onSubmit"]);
});

test("bind の無い pager・table の onChange と、bind の無い table の sortable", () => {
  const columns = ["名前", { title: "価格", sortable: true }, { title: "在庫", sortable: false }];
  assert.deepEqual(paths(body(
    { type: "pager", children: [], onChange: tap },
    { type: "pager", props: { bind: "page" }, children: [], onChange: tap },
    { type: "table", props: { columns, rows: [] }, onChange: tap },
    { type: "table", props: { columns, rows: [], bind: "sort" }, onChange: tap },
    { type: "pager", props: { bind: null }, children: [], onChange: tap },
    { type: "table", props: { columns: ["名前", { title: "価格" }], rows: [], bind: "sort" }, onChange: tap },
    { type: "table", props: { columns: [{ title: "価格", sortable: "${state.s}" }], rows: [], bind: "sort" }, onChange: tap },
    { type: "table", props: { columns: ["${state.column}"], rows: [], bind: "sort" }, onChange: tap },
    { type: "table", props: { columns: "${state.columns}", rows: [], bind: "sort" }, onChange: tap },
  )), ["/body/children/0/onChange", "/body/children/2/onChange", "/body/children/2/props/columns/1/sortable", "/body/children/4/onChange", "/body/children/5/onChange"]);
});

test("リンクの無い text の onLink", () => {
  const link = (props: object) => ({ type: "text", props, onLink: tap });
  assert.deepEqual(paths(body(
    link({ text: "a" }),
    link({ text: "a", spans: [{ text: "b" }] }),
    link({ text: "a", spans: [] }),
    link({ spans: [{ text: "b" }, { text: "c", link: "u" }] }),
    link({ spans: "${state.spans}" }),
    link({ text: "a", format: "markdown" }),
  )), ["/body/children/0/onLink", "/body/children/1/onLink", "/body/children/2/onLink"]);
});

test("公開の前の検査が、画面と部品の束の両方で知らせる", () => {
  const bad = { type: "scroll", children: [], onTap: tap };
  const issues = checkRelease([{ name: "home", document: { version: 1, ...body(bad) } as unknown as Json }], null, {
    componentLibrary: { version: 1, components: { card: { body: bad } } } as unknown as Json,
  }).filter((i) => i.message.includes("onTap は走らない"));
  assert.deepEqual(issues.map((i) => [i.screen, i.kind, i.path]), [
    ["home", "place", "/body/children/0/onTap"],
    [null, "place", "(束)/components/card/body/onTap"],
  ]);
});

test("reorder の無い list の onReorder は走らない。item・index は読める", () => {
  const list = (props: object) => ({ type: "list", props: { items: "${state.rows}", key: "id", ...props }, template: { type: "spacer" }, onReorder: tap });
  assert.deepEqual(paths(body(list({}), list({ reorder: null }), list({ reorder: { bind: "rows" } }), list({ reorder: "${state.edit}" }))), [
    "/body/children/0/onReorder", "/body/children/1/onReorder",
  ]);
});
