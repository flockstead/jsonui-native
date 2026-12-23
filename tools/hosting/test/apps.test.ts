import assert from "node:assert/strict";
import { test } from "node:test";
import { createApi } from "../src/api.ts";
import { checkApp, MAX_APP_BYTES } from "../src/document.ts";
import { Store } from "../src/store.ts";
import { createTestDatabase } from "./sqlite-d1.ts";

// アプリの骨格（仕様 18 節の JSON）の下書き・公開・配信。画面と同じ仕組みで、札は画面の一覧・manifest の画面には出ない。

const ORIGIN = "https://hosting.example";
const app = JSON.stringify({ version: 1, initialTab: "home", tabs: [{ id: "home", label: "ホーム", icon: "house", route: "kotonoha-home" }, { id: "inbox", label: "通知", icon: "bell", route: "kotonoha-inbox", badge: "${env.unread}" }] });

function setup() {
  const db = createTestDatabase();
  let seed = 0;
  const api = createApi({
    store: new Store(db),
    authenticate: async (request) => {
      const user = request.headers.get("X-Test-User");
      return user ? { ok: true, email: user } : { ok: false, reason: "Access の署名が無い" };
    },
    now: () => Date.UTC(2026, 10, 23, 0, 0, 0),
    randomBytes: (length) => new Uint8Array(length).fill(++seed),
  });
  return (method: string, path: string, init: { body?: string; headers?: Record<string, string>; user?: string | null } = {}) => {
    const headers: Record<string, string> = { ...init.headers };
    if (init.user !== null) headers["X-Test-User"] = init.user ?? "me@example.com";
    if (init.body !== undefined && headers["Content-Type"] === undefined) headers["Content-Type"] = "application/json";
    return api(new Request(`${ORIGIN}${path}`, { method, headers, body: init.body }));
  };
}

test("アプリの骨格の下書き → 公開 → 配信。manifest の apps に載り、画面の一覧には出ない", async () => {
  const call = setup();
  assert.equal((await call("GET", "/v1/admin/apps/kotonoha")).status, 404);
  assert.equal((await call("GET", "/v1/apps/kotonoha", { user: null })).status, 404);
  assert.deepEqual(await (await call("GET", "/v1/admin/apps")).json(), { apps: [] });

  const saved = await call("PUT", "/v1/admin/apps/kotonoha/draft", { body: app });
  assert.equal(saved.status, 200, await saved.clone().text());
  const { draftHash } = (await saved.json()) as { draftHash: string };
  const detail = (await (await call("GET", "/v1/admin/apps/kotonoha")).json()) as { draft: unknown; publishedHash: string | null };
  assert.deepEqual(detail.draft, JSON.parse(app));
  assert.equal(detail.publishedHash, null);
  assert.equal((await call("GET", "/v1/apps/kotonoha", { user: null })).status, 404);
  assert.deepEqual(await (await call("GET", "/v1/manifest", { user: null })).json(), { screens: {} });

  assert.equal((await call("POST", "/v1/admin/apps/kotonoha/publish", { body: JSON.stringify({ hash: draftHash }) })).status, 200);
  const delivered = await call("GET", "/v1/apps/kotonoha", { user: null });
  assert.equal(delivered.status, 200);
  assert.deepEqual(await delivered.json(), JSON.parse(app));
  assert.equal(delivered.headers.get("Access-Control-Allow-Origin"), "*");
  assert.deepEqual(await (await call("GET", "/v1/manifest", { user: null })).json(), { screens: {}, apps: { kotonoha: { hash: draftHash, version: 1 } } });
  assert.deepEqual(await (await call("GET", "/v1/admin/screens")).json(), { screens: [] });
  const list = (await (await call("GET", "/v1/admin/apps")).json()) as { apps: Array<{ name: string; publishedHash: string }> };
  assert.deepEqual(list.apps.map((a) => [a.name, a.publishedHash]), [["kotonoha", draftHash]]);
  // 別のアプリとは分かれる。画面と同じ名前でもぶつからない。
  assert.equal((await call("GET", "/v1/apps/hitokoto", { user: null })).status, 404);
  assert.equal((await call("GET", "/v1/screens/kotonoha", { user: null })).status, 404);
});

test("アプリの骨格は ?channel=draft にプレビュー用トークンが要り、消すと配信と manifest から消える", async () => {
  const call = setup();
  const { draftHash } = (await (await call("PUT", "/v1/admin/apps/a/draft", { body: app })).json()) as { draftHash: string };
  await call("POST", "/v1/admin/apps/a/publish", { body: JSON.stringify({ hash: draftHash }) });
  assert.equal((await call("GET", "/v1/apps/a?channel=draft", { user: null })).status, 401);
  const { token } = (await (await call("POST", "/v1/admin/preview-tokens", { body: "{}" })).json()) as { token: string };
  assert.equal((await call("GET", "/v1/apps/a?channel=draft", { user: null, headers: { Authorization: `Bearer ${token}` } })).status, 200);
  assert.equal((await call("DELETE", "/v1/admin/apps/a", { body: JSON.stringify({ hash: draftHash }) })).status, 200);
  assert.equal((await call("GET", "/v1/apps/a", { user: null })).status, 404);
  assert.deepEqual(await (await call("GET", "/v1/manifest", { user: null })).json(), { screens: {} });
});

test("アプリの骨格のスキーマに合わない本文・名前は断る", async () => {
  const call = setup();
  const tab = { id: "a", label: "A", route: "a" };
  for (const body of [
    "{}",
    '{"tabs": []}',
    JSON.stringify({ tabs: Array.from({ length: 6 }, (_, i) => ({ ...tab, id: `t${i}` })) }),
    JSON.stringify({ tabs: [{ ...tab, icon: "${x}" }] }),
    JSON.stringify({ tabs: [{ ...tab, badge: [1] }] }),
    JSON.stringify({ tabs: [tab], theme: {} }),
    "[]",
    "null",
  ]) {
    assert.equal((await call("PUT", "/v1/admin/apps/a/draft", { body })).status, 422, body);
  }
  assert.equal((await call("PUT", "/v1/admin/apps/a/draft", { body: JSON.stringify({ tabs: Array.from({ length: 5 }, (_, i) => ({ ...tab, id: `t${i}` })) }) })).status, 200);
  // 画面ドキュメントは骨格としては受けない（逆も同じ）。
  assert.equal((await call("PUT", "/v1/admin/apps/b/draft", { body: '{"body": {"type": "text"}}' })).status, 422);
  assert.equal((await call("PUT", "/v1/admin/screens/home/draft", { body: app })).status, 422);
  assert.equal((await call("GET", "/v1/admin/apps/_x")).status, 400);
  assert.equal((await call("GET", "/v1/admin/screens/_app.a")).status, 400);
  assert.equal((await call("GET", "/v1/apps/_x", { user: null })).status, 404);
  assert.equal((await call("GET", "/v1/apps/a/b", { user: null })).status, 404);
  assert.equal((await call("PUT", "/v1/admin/apps/a/draft", { body: app, user: null })).status, 401);
});

test("アプリの骨格の大きさの上限（cap-1・cap・cap+1）", async () => {
  const fill = (bytes: number) => {
    const base = JSON.stringify({ tabs: [{ id: "a", label: "", route: "a" }] });
    return JSON.stringify({ tabs: [{ id: "a", label: "x".repeat(bytes - base.length), route: "a" }] });
  };
  assert.equal(new TextEncoder().encode(fill(MAX_APP_BYTES)).byteLength, MAX_APP_BYTES);
  assert.equal((await checkApp(fill(MAX_APP_BYTES - 1))).ok, true);
  assert.equal((await checkApp(fill(MAX_APP_BYTES))).ok, true);
  const over = await checkApp(fill(MAX_APP_BYTES + 1));
  assert.equal(over.ok ? 0 : over.status, 413);
});
