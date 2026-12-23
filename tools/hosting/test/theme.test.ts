import assert from "node:assert/strict";
import { test } from "node:test";
import { createApi } from "../src/api.ts";
import { checkTheme, MAX_THEME_BYTES } from "../src/document.ts";
import { Store } from "../src/store.ts";
import { createTestDatabase } from "./sqlite-d1.ts";

// テーマ（仕様 15 節の JSON）の下書き・公開・配信。画面と同じ仕組みで、札は画面の一覧・manifest の画面には出ない。

const ORIGIN = "https://hosting.example";
const theme = JSON.stringify({ appearance: "system", colors: { bg: { light: "#FFFFFF", dark: "#1C1B1A" }, brand: "#6B4A2F" } });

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

test("テーマの下書き → 公開 → 配信。manifest に theme が載り、画面の一覧には出ない", async () => {
  const call = setup();
  assert.equal((await call("GET", "/v1/admin/theme")).status, 404);
  assert.equal((await call("GET", "/v1/theme", { user: null })).status, 404);

  const saved = await call("PUT", "/v1/admin/theme/draft", { body: theme });
  assert.equal(saved.status, 200, await saved.clone().text());
  const { draftHash } = (await saved.json()) as { draftHash: string };
  const detail = (await (await call("GET", "/v1/admin/theme")).json()) as { draft: unknown; draftHash: string; publishedHash: string | null };
  assert.deepEqual(detail.draft, JSON.parse(theme));
  assert.equal(detail.publishedHash, null);
  // 公開するまでは配信にも manifest にも出ない。
  assert.equal((await call("GET", "/v1/theme", { user: null })).status, 404);
  assert.deepEqual(await (await call("GET", "/v1/manifest", { user: null })).json(), { screens: {} });

  assert.equal((await call("POST", "/v1/admin/theme/publish", { body: JSON.stringify({ hash: draftHash }) })).status, 200);
  const delivered = await call("GET", "/v1/theme", { user: null });
  assert.equal(delivered.status, 200);
  assert.deepEqual(await delivered.json(), JSON.parse(theme));
  assert.equal(delivered.headers.get("ETag"), `"${draftHash}"`);
  assert.equal(delivered.headers.get("Access-Control-Allow-Origin"), "*");
  assert.deepEqual(await (await call("GET", "/v1/manifest", { user: null })).json(), { screens: {}, theme: { hash: draftHash } });
  assert.deepEqual(await (await call("GET", "/v1/admin/screens")).json(), { screens: [] });
  // 公開した版は blobs からも読める。
  assert.equal((await call("GET", `/v1/blobs/${draftHash}.json`, { user: null })).status, 200);
});

test("テーマの下書きは If-Match で上書きを防ぎ、?channel=draft はプレビュー用トークンが要る", async () => {
  const call = setup();
  const first = ((await (await call("PUT", "/v1/admin/theme/draft", { body: theme })).json()) as { draftHash: string }).draftHash;
  const next = JSON.stringify({ appearance: "dark", colors: { bg: "#000" } });
  assert.equal((await call("PUT", "/v1/admin/theme/draft", { body: next, headers: { "If-Match": `"${"0".repeat(64)}"` } })).status, 412);
  assert.equal((await call("PUT", "/v1/admin/theme/draft", { body: next, headers: { "If-Match": `"${first}"` } })).status, 200);
  assert.equal((await call("GET", "/v1/theme?channel=draft", { user: null })).status, 401);
  const { token } = (await (await call("POST", "/v1/admin/preview-tokens", { body: "{}" })).json()) as { token: string };
  const draft = await call("GET", "/v1/theme?channel=draft", { user: null, headers: { Authorization: `Bearer ${token}` } });
  assert.equal(draft.status, 200);
  assert.deepEqual(await draft.json(), JSON.parse(next));
});

test("テーマのスキーマに合わない本文・テーマでない操作は断る", async () => {
  const call = setup();
  for (const body of ['{"appearance": "auto"}', '{"colors": {"bg": {"light": "#fff"}}}', '{"fonts": {}}', "[]", "null", '"#fff"']) {
    const response = await call("PUT", "/v1/admin/theme/draft", { body });
    assert.equal(response.status, 422, body);
  }
  assert.equal((await call("PUT", "/v1/admin/theme/draft", { body: "{" })).status, 400);
  // 画面ドキュメントはテーマとしては受けない（逆も同じ）。
  assert.equal((await call("PUT", "/v1/admin/theme/draft", { body: '{"body": {"type": "text"}}' })).status, 422);
  assert.equal((await call("PUT", "/v1/admin/screens/home/draft", { body: theme })).status, 422);
  // テーマは消さない・名前を付けない。
  assert.equal((await call("DELETE", "/v1/admin/theme", { body: JSON.stringify({ hash: "0".repeat(64) }) })).status, 405);
  assert.equal((await call("GET", "/v1/admin/theme/draft/x")).status, 404);
  assert.equal((await call("GET", "/v1/admin/screens/_theme")).status, 400);
  assert.equal((await call("GET", "/v1/screens/_theme", { user: null })).status, 404);
  // 書き込みはログインが要る。
  assert.equal((await call("PUT", "/v1/admin/theme/draft", { body: theme, user: null })).status, 401);
});

test("テーマの大きさの上限（cap-1・cap・cap+1）", async () => {
  const fill = (bytes: number) => {
    const base = JSON.stringify({ colors: { a: "#000" }, spaces: { x: 0 } });
    const pad = bytes - base.length;
    return JSON.stringify({ colors: { a: "#000" }, spaces: { [`x${"y".repeat(pad)}`]: 0 } });
  };
  assert.equal(new TextEncoder().encode(fill(MAX_THEME_BYTES)).byteLength, MAX_THEME_BYTES);
  assert.equal((await checkTheme(fill(MAX_THEME_BYTES - 1))).ok, true);
  assert.equal((await checkTheme(fill(MAX_THEME_BYTES))).ok, true);
  const over = await checkTheme(fill(MAX_THEME_BYTES + 1));
  assert.equal(over.ok, false);
  assert.equal(over.ok ? 0 : over.status, 413);
  assert.equal((await checkTheme("{}")).ok, true);
});
