import assert from "node:assert/strict";
import { test } from "node:test";
import { createApi } from "../src/api.ts";
import { exportBase } from "../src/export.ts";
import { collectSamples } from "../src/publish.ts";
import { entryView, parseReleaseInput } from "../src/release-api.ts";
import { Store } from "../src/store.ts";
import { createTestDatabase } from "./sqlite-d1.ts";

// 名前付きのテーマ（骨格の theme が指す）の下書き・公開・配信。既定のテーマ（/v1/theme）とは別の札で、骨格と同じ仕組み（#758）。

const ORIGIN = "https://hosting.example";
const shop = JSON.stringify({ colors: { shopBg: { light: "#FBF8F3", dark: "#1C1A17" } } });
const cafe = JSON.stringify({ colors: { brand: "#6B4A2F" } });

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

test("名前付きのテーマの下書き → 公開 → 配信。manifest の themes に載り、既定のテーマとは別", async () => {
  const call = setup();
  assert.equal((await call("GET", "/v1/themes/shop", { user: null })).status, 404);
  assert.deepEqual(await (await call("GET", "/v1/admin/themes")).json(), { themes: [] });
  const saved = await call("PUT", "/v1/admin/themes/shop/draft", { body: shop });
  assert.equal(saved.status, 200, await saved.clone().text());
  const { draftHash } = (await saved.json()) as { draftHash: string };
  assert.equal((await call("GET", "/v1/themes/shop", { user: null })).status, 404);
  assert.equal((await call("POST", "/v1/admin/themes/shop/publish", { body: JSON.stringify({ hash: draftHash }) })).status, 200);
  const delivered = await call("GET", "/v1/themes/shop", { user: null });
  assert.equal(delivered.status, 200);
  assert.deepEqual(await delivered.json(), JSON.parse(shop));
  assert.equal(delivered.headers.get("X-JsonUI-Variant"), null);
  // 既定のテーマは別の札（まだ無い）。
  assert.equal((await call("GET", "/v1/theme", { user: null })).status, 404);
  assert.deepEqual(await (await call("GET", "/v1/manifest", { user: null })).json(), { screens: {}, themes: { shop: { hash: draftHash, version: 1 } } });
  const def = (await (await call("PUT", "/v1/admin/theme/draft", { body: cafe })).json()) as { draftHash: string };
  await call("POST", "/v1/admin/theme/publish", { body: JSON.stringify({ hash: def.draftHash }) });
  assert.deepEqual(await (await call("GET", "/v1/theme", { user: null })).json(), JSON.parse(cafe));
  assert.deepEqual(await (await call("GET", "/v1/themes/shop", { user: null })).json(), JSON.parse(shop));
  const list = (await (await call("GET", "/v1/admin/themes")).json()) as { themes: Array<{ name: string }> };
  assert.deepEqual(list.themes.map((t) => t.name), ["shop"]);
  assert.deepEqual(await (await call("GET", "/v1/admin/screens")).json(), { screens: [] });
});

test("名前付きのテーマは ?channel=draft にプレビュー用トークンが要り、消すと配信と manifest から消える。不正な本文・名前は断る", async () => {
  const call = setup();
  const { draftHash } = (await (await call("PUT", "/v1/admin/themes/a/draft", { body: shop })).json()) as { draftHash: string };
  await call("POST", "/v1/admin/themes/a/publish", { body: JSON.stringify({ hash: draftHash }) });
  assert.equal((await call("GET", "/v1/themes/a?channel=draft", { user: null })).status, 401);
  const { token } = (await (await call("POST", "/v1/admin/preview-tokens", { body: "{}" })).json()) as { token: string };
  assert.equal((await call("GET", "/v1/themes/a?channel=draft", { user: null, headers: { Authorization: `Bearer ${token}` } })).status, 200);
  assert.equal((await call("DELETE", "/v1/admin/themes/a", { body: JSON.stringify({ hash: draftHash }) })).status, 200);
  assert.equal((await call("GET", "/v1/themes/a", { user: null })).status, 404);
  assert.deepEqual(await (await call("GET", "/v1/manifest", { user: null })).json(), { screens: {} });
  for (const body of ["[]", '{"colors": []}', '{"unknown": 1}']) {
    assert.equal((await call("PUT", "/v1/admin/themes/b/draft", { body, headers: { "If-None-Match": "*" } })).status, 422, body);
  }
  assert.equal((await call("PUT", "/v1/admin/themes/_bad/draft", { body: shop })).status, 400);
  assert.equal((await call("GET", "/v1/themes/_bad", { user: null })).status, 404);
  assert.equal((await call("GET", "/v1/themes/a/b", { user: null })).status, 404);
});

test("見本の <名前>.theme.json は、骨格の theme が指せば名前付きのテーマ、指さなければ既定のテーマ。リリース・書き出しも扱う", () => {
  const { entries, problems } = collectSamples([
    { path: "cafe.theme.json", text: cafe },
    { path: "shop.theme.json", text: shop },
    { path: "shop.app.json", text: JSON.stringify({ theme: "shop", tabs: [] }) },
    { path: "cafe.app.json", text: "{ not json" },
    { path: "shop/shop-home.json", text: "{}" },
  ]);
  assert.deepEqual(problems, []);
  assert.deepEqual(entries.map((e) => [e.kind, e.name]), [["screen", "shop-home"], ["theme", "theme"], ["namedTheme", "shop"], ["app", "cafe"], ["app", "shop"]]);
  // どの骨格も指していないテーマが 2 つあれば、既定が決まらないので問題にする。
  const two = collectSamples([
    { path: "a.theme.json", text: cafe },
    { path: "b.theme.json", text: shop },
  ]);
  assert.equal(two.problems.length, 1);
  assert.deepEqual(entryView("_themes.shop"), { kind: "namedTheme", name: "shop" });
  const parsed = parseReleaseInput({ entries: [{ kind: "namedTheme", name: "shop", hash: "a".repeat(64) }, { kind: "theme", hash: "b".repeat(64) }] });
  assert.deepEqual(parsed.ok && parsed.entries, [{ name: "_themes.shop", hash: "a".repeat(64) }, { name: "_theme", hash: "b".repeat(64) }]);
  assert.equal(parseReleaseInput({ entries: [{ kind: "namedTheme", hash: "a".repeat(64) }] }).ok, false);
  assert.equal(exportBase("_themes.shop"), "themes/shop");
});
