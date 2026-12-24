import assert from "node:assert/strict";
import { test } from "node:test";
import { EMPTY_TABLE, withTranslation } from "../../editor/src/translate.ts";
import { createApi } from "../src/api.ts";
import { exportFiles, exportDump } from "../src/export.ts";
import { Store } from "../src/store.ts";
import { createTestDatabase } from "./sqlite-d1.ts";

const ORIGIN = "https://hosting.example";
const doc = (text: string) => JSON.stringify({ body: { type: "text", props: { text } } });
const JA = doc("こんにちは");
const EN = doc("Hello");
const ZH = doc("你好");

function setup(baseLocale: string | null = null) {
  const db = createTestDatabase();
  const store = new Store(db);
  let seed = 0;
  const api = createApi({
    store,
    authenticate: async (request) => {
      const user = request.headers.get("X-Test-User");
      return user ? { ok: true, email: user } : { ok: false, reason: "なし" };
    },
    now: () => Date.UTC(2026, 11, 19),
    randomBytes: (length) => new Uint8Array(length).fill(++seed),
    baseLocale,
  });
  const call = (method: string, path: string, init: { body?: string; headers?: Record<string, string>; admin?: boolean } = {}) => {
    const headers: Record<string, string> = { ...init.headers };
    if (init.admin !== false) headers["X-Test-User"] = "me@example.com";
    if (init.body !== undefined) headers["Content-Type"] = "application/json";
    return api(new Request(`${ORIGIN}${path}`, { method, headers, body: init.body }));
  };
  const put = async (path: string, text: string): Promise<string> => {
    const draft = await call("PUT", `${path}/draft`, { body: text });
    assert.equal(draft.status, 200, await draft.clone().text());
    const { draftHash } = (await draft.json()) as { draftHash: string };
    const published = await call("POST", `${path}/publish`, { body: JSON.stringify({ hash: draftHash }) });
    assert.equal(published.status, 200, await published.clone().text());
    return draftHash;
  };
  const read = async (path: string, headers: Record<string, string> = {}) => {
    const response = await call("GET", path, { headers, admin: false });
    return { status: response.status, text: response.status === 200 ? ((await response.json()) as { body: { props: { text: string } } }).body.props.text : null, headers: response.headers };
  };
  return { call, put, read, store };
}

test("言語の版を Accept-Language と ?locale= で選び、合わなければ元の版", async () => {
  const { put, read } = setup();
  await put("/v1/admin/screens/home", JA);
  await put("/v1/admin/locales/home@en", EN);
  await put("/v1/admin/locales/home@zh-Hant", ZH);

  assert.equal((await read("/v1/screens/home")).text, "こんにちは");
  assert.equal((await read("/v1/screens/home", { "Accept-Language": "en-US,ja;q=0.5" })).text, "Hello");
  assert.equal((await read("/v1/screens/home", { "Accept-Language": "zh-Hant-TW" })).text, "你好");
  assert.equal((await read("/v1/screens/home", { "Accept-Language": "fr" })).text, "こんにちは");
  // クエリが見出しに勝つ。
  assert.equal((await read("/v1/screens/home?locale=en", { "Accept-Language": "zh-Hant" })).text, "Hello");
  const en = await read("/v1/screens/home", { "Accept-Language": "en" });
  assert.equal(en.headers.get("Content-Language"), "en");
  assert.match(en.headers.get("Vary") ?? "", /Accept-Language/);
  assert.match(en.headers.get("Access-Control-Allow-Headers") ?? "", /Accept-Language/);
});

test("元の版の言語を書くと、その言語を先に望む端末には元の版を返す", async () => {
  const without = setup();
  await without.put("/v1/admin/screens/home", JA);
  await without.put("/v1/admin/locales/home@en", EN);
  assert.equal((await without.read("/v1/screens/home", { "Accept-Language": "ja, en" })).text, "Hello");

  const withBase = setup("ja");
  await withBase.put("/v1/admin/screens/home", JA);
  await withBase.put("/v1/admin/locales/home@en", EN);
  const ja = await withBase.read("/v1/screens/home", { "Accept-Language": "ja, en" });
  assert.equal(ja.text, "こんにちは");
  assert.equal(ja.headers.get("Content-Language"), "ja");
});

test("言語の版の無い画面は Vary も Content-Language も付けない（今までどおり）", async () => {
  const { put, read } = setup("ja");
  await put("/v1/admin/screens/home", JA);
  const response = await read("/v1/screens/home", { "Accept-Language": "en" });
  assert.equal(response.text, "こんにちは");
  assert.equal(response.headers.get("Content-Language"), null);
  assert.doesNotMatch(response.headers.get("Vary") ?? "", /Accept-Language/);
});

test("公開していない言語の版は配信で選ばない。下書きのプレビューは下書きの版から選ぶ", async () => {
  const { call, put, read } = setup();
  await put("/v1/admin/screens/home", JA);
  const draft = await call("PUT", "/v1/admin/locales/home@en/draft", { body: EN });
  assert.equal(draft.status, 200);
  assert.equal((await read("/v1/screens/home", { "Accept-Language": "en" })).text, "こんにちは");
  const token = ((await (await call("POST", "/v1/admin/preview-tokens", { body: "{}" })).json()) as { token: string }).token;
  const preview = await read("/v1/screens/home?channel=draft&locale=en", { Authorization: `Bearer ${token}` });
  assert.equal(preview.text, "Hello");
});

test("manifest は公開中の言語の版を locales に出す", async () => {
  const { call, put } = setup();
  await put("/v1/admin/screens/home", JA);
  await put("/v1/admin/screens/news", JA);
  await put("/v1/admin/locales/home@en", EN);
  await put("/v1/admin/locales/home@zh-Hant", ZH);
  const manifest = (await (await call("GET", "/v1/manifest", { admin: false })).json()) as { screens: Record<string, { locales?: string[] }> };
  assert.deepEqual(manifest.screens.home?.locales, ["en", "zh-Hant"]);
  assert.equal(manifest.screens.news?.locales, undefined);
  assert.equal(Object.keys(manifest.screens).length, 2);
});

test("管理 API：形をそろえていない言語タグ・元の画面の無い言語の版は断る。一覧に出る", async () => {
  const { call, put } = setup();
  assert.equal((await call("PUT", "/v1/admin/locales/home@en/draft", { body: EN })).status, 404);
  await put("/v1/admin/screens/home", JA);
  const lower = await call("PUT", "/v1/admin/locales/home@en-us/draft", { body: EN });
  assert.equal(lower.status, 400);
  assert.equal(((await lower.json()) as { locale: string }).locale, "en-US");
  assert.equal((await call("PUT", "/v1/admin/locales/home@日本語/draft", { body: EN })).status, 400);
  assert.equal((await call("PUT", "/v1/admin/locales/home/draft", { body: EN })).status, 400);
  await put("/v1/admin/locales/home@en-US", EN);
  const list = (await (await call("GET", "/v1/admin/locales")).json()) as { locales: Array<{ screen: string; locale: string }> };
  assert.deepEqual(list.locales.map((entry) => [entry.screen, entry.locale]), [["home", "en-US"]]);
  // 画面の一覧には出ない。
  const screens = (await (await call("GET", "/v1/admin/screens")).json()) as { screens: Array<{ name: string }> };
  assert.deepEqual(screens.screens.map((entry) => entry.name), ["home"]);
});

test("元の画面を消すと言語の版も消え、作り直しても前の訳は出ない", async () => {
  const { call, put, read } = setup();
  const hash = await put("/v1/admin/screens/home", JA);
  await put("/v1/admin/locales/home@en", EN);
  const removed = await call("DELETE", "/v1/admin/screens/home", { body: JSON.stringify({ hash }) });
  assert.equal(removed.status, 200);
  assert.equal((await call("GET", "/v1/admin/locales/home@en")).status, 404);
  await put("/v1/admin/screens/home", doc("作り直し"));
  assert.equal((await read("/v1/screens/home", { "Accept-Language": "en" })).text, "作り直し");
});

test("リリースで言語の版をまとめて公開でき、書き出しにも入る", async () => {
  const { call, put, store } = setup();
  await put("/v1/admin/screens/home", JA);
  const draft = await call("PUT", "/v1/admin/locales/home@en/draft", { body: EN });
  const { draftHash } = (await draft.json()) as { draftHash: string };
  const release = await call("POST", "/v1/admin/releases", { body: JSON.stringify({ entries: [{ kind: "locale", name: "home@en", hash: draftHash }] }) });
  assert.equal(release.status, 201, await release.clone().text());
  const body = (await release.json()) as { release: { entries: Array<{ kind: string; name: string }> } };
  assert.deepEqual(body.release.entries.map((entry) => [entry.kind, entry.name]), [["locale", "home@en"]]);
  const bad = await call("POST", "/v1/admin/releases", { body: JSON.stringify({ entries: [{ kind: "locale", name: "home@EN", hash: draftHash }] }) });
  assert.equal(bad.status, 400);
  const files = exportFiles(await exportDump(store)).map((file) => file.path);
  assert.ok(files.includes("screen-locales/home@en.published.json"), files.join(","));
});

const app = (label: string) => JSON.stringify({ version: 1, initialTab: "home", tabs: [{ id: "home", label, icon: "house", route: "home" }] });
const library = (text: string) => JSON.stringify({ version: 1, components: { card: { body: { type: "text", props: { text } } } } });

test("アプリの骨格と部品の束も言語の版を持ち、同じ決め方で選ぶ", async () => {
  const { call, put } = setup("ja");
  await put("/v1/admin/apps/shop", app("ホーム ❤️"));
  await put("/v1/admin/locales/_app.shop@en", app("Home"));
  await put("/v1/admin/components/shop", library("カート か\u3099"));
  await put("/v1/admin/locales/_components.shop@en", library("Cart"));

  const get = async (path: string, language: string) => {
    const response = await call("GET", path, { headers: { "Accept-Language": language }, admin: false });
    assert.equal(response.status, 200);
    return { body: (await response.json()) as { tabs?: Array<{ label: string }>; components?: { card: { body: { props: { text: string } } } } }, language: response.headers.get("Content-Language") };
  };
  const en = await get("/v1/apps/shop", "en-US");
  assert.equal(en.body.tabs?.[0]?.label, "Home");
  assert.equal(en.language, "en");
  assert.equal((await get("/v1/apps/shop", "ja")).body.tabs?.[0]?.label, "ホーム ❤️");
  assert.equal((await get("/v1/components/shop", "en")).body.components?.card.body.props.text, "Cart");
  assert.equal((await get("/v1/components/shop", "fr")).body.components?.card.body.props.text, "カート か\u3099");

  const manifest = (await (await call("GET", "/v1/manifest", { admin: false })).json()) as { apps: Record<string, { locales?: string[] }>; components: Record<string, { locales?: string[] }> };
  assert.deepEqual(manifest.apps.shop?.locales, ["en"]);
  assert.deepEqual(manifest.components.shop?.locales, ["en"]);

  const list = (await (await call("GET", "/v1/admin/locales")).json()) as { locales: Array<{ screen: string; kind: string; target: string; locale: string }> };
  assert.deepEqual(list.locales.map((entry) => [entry.screen, entry.kind, entry.target, entry.locale]), [["_app.shop", "app", "shop", "en"], ["_components.shop", "components", "shop", "en"]]);

  // 元の札が無ければ置けない。形の違う本文（画面ドキュメントを骨格に）は断る。
  assert.equal((await call("PUT", "/v1/admin/locales/_app.other@en/draft", { body: app("x") })).status, 404);
  assert.equal((await call("PUT", "/v1/admin/locales/_app.shop@fr/draft", { body: JA })).status, 422);
  assert.equal((await call("PUT", "/v1/admin/locales/_themes.shop@en/draft", { body: JA })).status, 400);

  // 元の札を消すと言語の版も消える。
  const detail = (await (await call("GET", "/v1/admin/apps/shop")).json()) as { draftHash: string };
  assert.equal((await call("DELETE", "/v1/admin/apps/shop", { body: JSON.stringify({ hash: detail.draftHash }) })).status, 200);
  assert.equal((await call("GET", "/v1/admin/locales/_app.shop@en")).status, 404);
  assert.equal((await call("GET", "/v1/admin/locales/_components.shop@en")).status, 200);
});

test("訳の表は下書きだけを持ち、配らず、書き出しに入る", async () => {
  const { call, store } = setup();
  const table = JSON.stringify({ version: 1, entries: { home: { "/body/props/text": { source: "こんにちは ❤️", text: "Hello ❤️", owner: "text#" } } } });
  assert.equal((await call("GET", "/v1/admin/translations/en")).status, 404);
  const saved = await call("PUT", "/v1/admin/translations/en/draft", { body: table, headers: { "If-None-Match": "*" } });
  assert.equal(saved.status, 200, await saved.clone().text());
  const got = (await (await call("GET", "/v1/admin/translations/en")).json()) as { draft: unknown };
  assert.deepEqual(got.draft, JSON.parse(table));
  const list = (await (await call("GET", "/v1/admin/translations")).json()) as { translations: Array<{ name: string }> };
  assert.deepEqual(list.translations.map((entry) => entry.name), ["en"]);

  assert.equal((await call("POST", "/v1/admin/translations/en/publish", { body: "{}" })).status, 404);
  assert.equal((await call("PUT", "/v1/admin/translations/en_us/draft", { body: table })).status, 400);
  for (const bad of ['{"version": 2, "entries": {}}', '{"version": 1, "entries": {"home": {"/x": {"source": "a"}}}}', '{"version": 1, "entries": {}, "extra": 1}', '{"version": 1, "entries": {"home": {"/x": {"source": "a", "text": "b", "note": 1}}}}']) {
    assert.equal((await call("PUT", "/v1/admin/translations/fr/draft", { body: bad })).status, 422, bad);
  }
  // 配信の API・manifest には出ない。
  assert.equal((await call("GET", "/v1/screens/_translations.en", { admin: false })).status, 404);
  const manifest = await (await call("GET", "/v1/manifest", { admin: false })).text();
  assert.doesNotMatch(manifest, /translations/);

  const files = exportFiles(await exportDump(store));
  assert.ok(files.some((file) => file.path === "translations/en.draft.json"));
});

test("エディタが作る訳の表は、場合によって変わる文の一部の訳があっても保存できる", async () => {
  const { call } = setup();
  const document = { version: 1, body: { type: "button", props: { label: "${state.done ? 'カートに入っています' : 'カートで使う'}" } } };
  const table = withTranslation(EMPTY_TABLE, { base: "coupons", kind: "screen", document }, "カートで使う", "Use in cart");
  assert.match(JSON.stringify(table), /"shape":/);
  const saved = await call("PUT", "/v1/admin/translations/en/draft", { body: JSON.stringify(table), headers: { "If-None-Match": "*" } });
  assert.equal(saved.status, 200, await saved.clone().text());
  const bad = '{"version": 1, "entries": {"home": {"/x#0": {"source": "a", "text": "b", "shape": 1}}}}';
  assert.equal((await call("PUT", "/v1/admin/translations/fr/draft", { body: bad })).status, 422);
});
