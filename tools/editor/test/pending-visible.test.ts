import assert from "node:assert/strict";
import { test } from "node:test";
import { expandForPreview } from "../src/components.ts";
import { dependsOnPendingData, UNKNOWN_ENV } from "../src/pending-visible.ts";
import { PREVIEW_DATA_STATE, SAMPLE_ITEM, withDataSources } from "../src/sample-data.ts";

const request = { endpoint: "x" };
const scope = { state: { on: true, off: false }, data: withDataSources(undefined, { items: { request }, filled: { request, initial: { items: [], total: 0 } }, failed: { request, [PREVIEW_DATA_STATE]: { status: "error" } } }) ?? null };
const depends = (expression: string, in_: typeof scope & Record<string, unknown> = scope) => dependsOnPendingData(`\${${expression}}`, in_ as never);

test("届いた中身しだいで決まる visible は、値が無いうちは決めない", () => {
  assert.equal(depends("data.items.status != 'success' || length(data.items.value.items) > 0"), true);
  assert.equal(depends("data.items.status == 'success' && data.items.value.total == 0"), true);
  assert.equal(depends("!(state.off || isEmpty(data.items.value.items))"), true);
  assert.equal(depends("state.on ? data.items.value.a : false"), true);
  assert.equal(depends("data.items.value['名前'] == 'か\u3099'"), true);
});

test("分かる所だけで決まるなら、値が無くても決まった値のまま", () => {
  assert.equal(depends("data.items.status == 'loading' && data.items.value != null"), false);
  assert.equal(depends("data.items.value != null && state.off"), false);
  assert.equal(depends("state.on || data.items.value.a"), false);
  assert.equal(depends("state.off ? data.items.value.a : false"), false);
  assert.equal(depends("data.items.value.a ? true : true"), false);
  assert.equal(depends("data.items.status == 'success'"), false);
  assert.equal(depends("state.off"), false);
});

test("値（initial）があるもの・取得の様子を渡されたものは、式のまま評価する", () => {
  assert.equal(depends("data.filled.status != 'success' || length(data.filled.value.items) > 0"), false);
  assert.equal(depends("data.failed.status != 'error' || data.failed.value.a"), false);
  assert.equal(depends("data.none.value.a"), false);
});

test("item は見本の項目の中だけ。式でない・読めない・混ざった文字は false", () => {
  assert.equal(depends("state.on && item.sale == true", { ...scope, item: null, [SAMPLE_ITEM]: true }), true);
  assert.equal(depends("state.on && item.sale == true", { ...scope, item: null }), false);
  for (const value of [undefined, true, "", "${", "${data.items.value.", "a${data.items.value.b}"]) assert.equal(dependsOnPendingData(value, scope), false);
});

test("アプリが渡す値（env）で決まる visible は、キャンバスの印があるときだけ決めない", () => {
  const canvas = { ...scope, env: { now: 5 }, [UNKNOWN_ENV]: true };
  for (const expression of ["env.recent != null && length(env.recent) > 0", "(env.cartCount ?? 0) > 0", "env.customer == null", "env.now > 1 && env.customer != null"]) {
    assert.equal(depends(expression, canvas), true, expression);
    assert.equal(depends(expression, { ...scope, env: { now: 5 } }), false, expression);
  }
  // 時刻・渡された値・state だけで決まるものは、決まった値のまま。
  assert.equal(depends("env.now > 9", canvas), false);
  assert.equal(depends("env.now > 9 && env.customer != null", canvas), false);
  assert.equal(depends("env.cartCount > 0", { ...canvas, env: { now: 5, cartCount: 0 } }), false);
  assert.equal(depends("state.env", canvas), false);
});

test("コンポーネントの中でも、アプリが渡す値で決まる visible は決めない", () => {
  const components = { shelf: { body: { type: "column", children: [] } } };
  const inner = (scope_: Record<string, unknown>) => expandForPreview(components, { type: "@component/shelf" }, scope_ as never, [])?.scope ?? {};
  assert.equal(dependsOnPendingData("${length(env.recent) > 0}", inner({ env: { now: 5 }, [UNKNOWN_ENV]: true })), true);
  assert.equal(dependsOnPendingData("${length(env.recent) > 0}", inner({ env: { now: 5 } })), false);
});
