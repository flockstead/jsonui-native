// 見本の絵のデータソースに契約の見本の応答を入れる（picture-data.ts）。
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Json } from "../../editor/src/json.ts";
import { readsEnv, withAppearState, withContractSamples, withDataStates, withStateValues } from "../src/picture-data.ts";

const contract = { responses: [{ match: { endpoint: "shop.products" }, sample: { items: [{ id: "a" }] } }] } as unknown as Json;

test("画面とノードの data で、request が契約に当たり initial の無いものだけに見本を入れ、元は変えない", () => {
  const document = {
    version: 1,
    data: { picks: { request: { endpoint: "shop.products", params: { sale: true } } }, other: { request: { endpoint: "nope" } }, fixed: { request: { endpoint: "shop.products" }, initial: [] } },
    body: { type: "column", data: { inner: { request: { endpoint: "shop.products" } } }, children: [{ type: "text", props: { text: "${data.picks.value.items}" } }] },
  } as unknown as Json;
  const before = JSON.stringify(document);
  const result = withContractSamples(document, contract);
  assert.equal(JSON.stringify(document), before);
  assert.deepEqual(result.filled.sort(), ["inner", "picks"]);
  const out = result.document as { data: Record<string, { initial?: unknown }>; body: { data: Record<string, { initial?: unknown }> } };
  assert.deepEqual(out.data.picks?.initial, { items: [{ id: "a" }] });
  assert.equal(out.data.other?.initial, undefined);
  assert.deepEqual(out.data.fixed?.initial, []);
  assert.deepEqual(out.body.data.inner?.initial, { items: [{ id: "a" }] });
  assert.deepEqual(result.errors, []);
});

test("読めない契約は errors に出し、当たらないので何も入れない", () => {
  const result = withContractSamples({ version: 1, data: { a: { request: { endpoint: "x" } } } } as unknown as Json, [] as unknown as Json);
  assert.deepEqual(result.filled, []);
  assert.ok(result.errors.length > 0);
});

test("withStateValues は state の 1 段目に重ね、無いキーを added で返し、元は変えない。readsEnv は式の env だけを見る（#1372）", () => {
  const document = { version: 1, state: { a: 1, b: { c: 2 } }, body: { type: "text", props: { text: "env.now" } } } as unknown as Json;
  const before = JSON.stringify(document);
  const { document: next, added } = withStateValues(document, { b: 3, d: true });
  assert.deepEqual((next as { state: unknown }).state, { a: 1, b: 3, d: true });
  assert.deepEqual(added, ["d"]);
  assert.equal(JSON.stringify(document), before);
  assert.deepEqual(withStateValues({ version: 1, body: null } as unknown as Json, { x: 1 }).added, ["x"]);
  assert.equal(readsEnv(document), false);
  assert.equal(readsEnv({ body: { visible: "${env.now > 1}" } } as unknown as Json), true);
});

test("onAppear の setState を見本のデータと env で当て、取得・遷移は走らせず、項目の中は見ない（#1401）", async () => {
  const settings = { responses: [{ match: { endpoint: "settings" }, sample: { push: true, mail: false } }] };
  const screen = {
    version: 1,
    state: { p: null, late: false, other: 1 },
    data: { prefs: { request: { endpoint: "settings" } } },
    actions: { mark: [{ type: "setState", path: "late", value: "${env.now > 100}" }, { type: "navigate", route: "x" }] },
    body: {
      type: "async",
      props: { source: "prefs" },
      content: {
        type: "column",
        onAppear: [{ type: "reload", source: "prefs" }, { type: "setState", path: "p", value: "${data.prefs.value}" }, { type: "if", condition: "${env.now > 100}", then: [{ type: "call", name: "mark" }] }],
        children: [{ type: "list", props: { items: [1] }, template: { type: "text", props: { text: "a" }, onAppear: [{ type: "setState", path: "other", value: 2 }] } }],
      },
    },
  };
  const filled = withContractSamples(screen as unknown as Json, settings as Json);
  const result = await withAppearState(filled.document, { now: 500 } as Json);
  const state = (result.document as { state: Record<string, unknown> }).state;
  assert.deepEqual(state, { p: { push: true, mail: false }, late: true, other: 1 });
  assert.deepEqual(result.written.sort(), ["late", "p"]);
  assert.deepEqual(result.errors, []);
  const early = await withAppearState(filled.document, { now: 50 } as Json);
  assert.equal((early.document as { state: { late: boolean } }).state.late, false);
});

test("withDataStates は名前の合うデータソースに取得の様子を書き足し、無い名前・読めない様子を返し、元は変えない（#1457）", () => {
  const screen: Json = { version: 1, data: { order: { request: { endpoint: "o" }, initial: { id: 1 } } }, body: { type: "column", data: { inner: { request: { endpoint: "i" } } }, children: [] } };
  const before = JSON.stringify(screen);
  const out = withDataStates(screen, { order: { status: "loading" }, inner: { status: "success", value: [1] }, missing: { status: "error" }, bad: { status: "done" } });
  assert.equal(JSON.stringify(screen), before);
  const doc = out.document as { data: Record<string, Record<string, unknown>>; body: { data: Record<string, Record<string, unknown>> } };
  // 読み込み中は value を書かなければ null（initial を捨てて読み込み中のスロットを出す）。
  assert.equal(doc.data.order!.initial, null);
  assert.deepEqual(doc.data.order!.$previewState, { status: "loading", error: null });
  assert.deepEqual(doc.body.data.inner!.initial, [1]);
  assert.deepEqual(out.used.sort(), ["inner", "order"]);
  assert.deepEqual(out.unknown, ["missing"]);
  assert.equal(out.errors.length, 1);
  assert.match(out.errors[0]!, /^bad:/);
  // success で value を書かなければ、今の initial（契約の見本など）のまま。
  const kept = withDataStates(screen, { order: { status: "success" } }).document as { data: Record<string, Record<string, unknown>> };
  assert.deepEqual(kept.data.order!.initial, { id: 1 });
});
