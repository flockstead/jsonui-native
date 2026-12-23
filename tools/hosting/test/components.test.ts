import assert from "node:assert/strict";
import { test } from "node:test";
import { createApi } from "../src/api.ts";
import { checkComponentLibrary, MAX_COMPONENT_LIBRARY_BYTES } from "../src/document.ts";
import { exportBase } from "../src/export.ts";
import { collectSamples } from "../src/publish.ts";
import { entryView, parseReleaseInput } from "../src/release-api.ts";
import { Store } from "../src/store.ts";
import { createTestDatabase } from "./sqlite-d1.ts";

// 部品の束（仕様 1.6 節の JSON）の下書き・公開・配信。アプリの骨格と同じ仕組みで、札は画面の一覧・manifest の画面には出ない（#757）。

const ORIGIN = "https://hosting.example";
const library = JSON.stringify({
  version: 1,
  components: { card: { args: { title: "無題" }, body: { type: "text", props: { text: "${args.title}" } } } },
});

function setup() {
  const db = createTestDatabase();
  let seed = 0;
  const api = createApi({
    store: new Store(db),
    authenticate: async (request) => {
      const user = request.headers.get("X-Test-User");
      return user ? { ok: true, email: user } : { ok: false, reason: "Access の署名が無い" };
    },
    now: () => Date.UTC(2026, 11, 9, 0, 0, 0),
    randomBytes: (length) => new Uint8Array(length).fill(++seed),
  });
  return (method: string, path: string, init: { body?: string; headers?: Record<string, string>; user?: string | null } = {}) => {
    const headers: Record<string, string> = { ...init.headers };
    if (init.user !== null) headers["X-Test-User"] = init.user ?? "me@example.com";
    if (init.body !== undefined && headers["Content-Type"] === undefined) headers["Content-Type"] = "application/json";
    return api(new Request(`${ORIGIN}${path}`, { method, headers, body: init.body }));
  };
}

test("部品の束の下書き → 公開 → 配信。manifest の components に載り、画面・骨格の一覧には出ない", async () => {
  const call = setup();
  assert.equal((await call("GET", "/v1/admin/components/shop")).status, 404);
  assert.equal((await call("GET", "/v1/components/shop", { user: null })).status, 404);
  assert.deepEqual(await (await call("GET", "/v1/admin/components")).json(), { components: [] });

  const saved = await call("PUT", "/v1/admin/components/shop/draft", { body: library });
  assert.equal(saved.status, 200, await saved.clone().text());
  const { draftHash } = (await saved.json()) as { draftHash: string };
  assert.equal((await call("GET", "/v1/components/shop", { user: null })).status, 404);
  assert.deepEqual(await (await call("GET", "/v1/manifest", { user: null })).json(), { screens: {} });

  assert.equal((await call("POST", "/v1/admin/components/shop/publish", { body: JSON.stringify({ hash: draftHash }) })).status, 200);
  const delivered = await call("GET", "/v1/components/shop", { user: null });
  assert.equal(delivered.status, 200);
  assert.deepEqual(await delivered.json(), JSON.parse(library));
  assert.equal(delivered.headers.get("Access-Control-Allow-Origin"), "*");
  // 段階的な公開は画面だけ（どちらを返したかの見出しは付けない）。
  assert.equal(delivered.headers.get("X-JsonUI-Variant"), null);
  assert.deepEqual(await (await call("GET", "/v1/manifest", { user: null })).json(), { screens: {}, components: { shop: { hash: draftHash, version: 1 } } });
  assert.deepEqual(await (await call("GET", "/v1/admin/screens")).json(), { screens: [] });
  assert.deepEqual(await (await call("GET", "/v1/admin/apps")).json(), { apps: [] });
  const list = (await (await call("GET", "/v1/admin/components")).json()) as { components: Array<{ name: string; publishedHash: string }> };
  assert.deepEqual(list.components.map((c) => [c.name, c.publishedHash]), [["shop", draftHash]]);
  // 同じ名前の画面・骨格とはぶつからない。
  assert.equal((await call("GET", "/v1/screens/shop", { user: null })).status, 404);
  assert.equal((await call("GET", "/v1/apps/shop", { user: null })).status, 404);
});

test("部品の束は ?channel=draft にプレビュー用トークンが要り、消すと配信と manifest から消える", async () => {
  const call = setup();
  const { draftHash } = (await (await call("PUT", "/v1/admin/components/a/draft", { body: library })).json()) as { draftHash: string };
  await call("POST", "/v1/admin/components/a/publish", { body: JSON.stringify({ hash: draftHash }) });
  assert.equal((await call("GET", "/v1/components/a?channel=draft", { user: null })).status, 401);
  const { token } = (await (await call("POST", "/v1/admin/preview-tokens", { body: "{}" })).json()) as { token: string };
  assert.equal((await call("GET", "/v1/components/a?channel=draft", { user: null, headers: { Authorization: `Bearer ${token}` } })).status, 200);
  assert.equal((await call("DELETE", "/v1/admin/components/a", { body: JSON.stringify({ hash: draftHash }) })).status, 200);
  assert.equal((await call("GET", "/v1/components/a", { user: null })).status, 404);
  assert.deepEqual(await (await call("GET", "/v1/manifest", { user: null })).json(), { screens: {} });
});

test("部品の束のスキーマに合わない本文・名前は断る", async () => {
  const call = setup();
  for (const body of ["[]", '{"components": []}', '{"components": {}, "extra": 1}', '{"version": 0, "components": {}}']) {
    const response = await call("PUT", "/v1/admin/components/a/draft", { body, headers: { "If-None-Match": "*" } });
    assert.equal(response.status, 422, body);
  }
  assert.equal((await call("PUT", "/v1/admin/components/_bad/draft", { body: library })).status, 400);
  assert.equal((await call("GET", "/v1/components/_bad", { user: null })).status, 404);
  const big = await checkComponentLibrary(" ".repeat(MAX_COMPONENT_LIBRARY_BYTES + 1));
  assert.equal(big.ok, false);
  const checked = await checkComponentLibrary(JSON.stringify({ version: 3, components: {} }));
  assert.equal(checked.ok && checked.version, 3);
});

test("見本の <名前>.components.json は部品の束として画面より先に公開し、リリース・書き出しも束を扱う", () => {
  const { entries, problems } = collectSamples([
    { path: "shop/shop-home.json", text: "{}" },
    { path: "shop.components.json", text: library },
    { path: "shop.app.json", text: "{}" },
  ]);
  assert.deepEqual(problems, []);
  assert.deepEqual(entries.map((e) => [e.kind, e.name]), [["components", "shop"], ["screen", "shop-home"], ["app", "shop"]]);
  assert.deepEqual(entryView("_components.shop"), { kind: "components", name: "shop" });
  const parsed = parseReleaseInput({ entries: [{ kind: "components", name: "shop", hash: "a".repeat(64) }] });
  assert.deepEqual(parsed.ok && parsed.entries, [{ name: "_components.shop", hash: "a".repeat(64) }]);
  assert.equal(exportBase("_components.shop"), "components/shop");
});
