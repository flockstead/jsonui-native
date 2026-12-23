import assert from "node:assert/strict";
import { test } from "node:test";
import { createApi } from "../src/api.ts";
import { exportSnapshot } from "../src/export.ts";
import { MAX_META_ENTRIES, MAX_TAG_LENGTH, MAX_TAGS_PER_ENTRY, normalizeInstant, normalizeTag, parseMetaPatches } from "../src/meta.ts";
import { Store } from "../src/store.ts";
import { createTestDatabase } from "./sqlite-d1.ts";

const ORIGIN = "https://hosting.example";

function setup() {
  const store = new Store(createTestDatabase());
  let now = Date.UTC(2026, 11, 14);
  const api = createApi({
    store,
    authenticate: async (request) => {
      const user = request.headers.get("X-Test-User");
      return user ? { ok: true, email: user } : { ok: false, reason: "Access の署名が無い" };
    },
    now: () => now,
    randomBytes: (length) => new Uint8Array(length),
  });
  const call = (method: string, path: string, init: { body?: string; headers?: Record<string, string>; user?: string | null } = {}) => {
    const headers: Record<string, string> = { ...init.headers };
    if (init.user !== null) headers["X-Test-User"] = init.user ?? "me@example.com";
    if (init.body !== undefined && headers["Content-Type"] === undefined) headers["Content-Type"] = "application/json";
    return api(new Request(`${ORIGIN}${path}`, { method, headers, body: init.body }));
  };
  return { call, store, tick: () => (now += 60_000) };
}

const screen = JSON.stringify({ body: { type: "text", props: { text: "画面" } } });
const library = JSON.stringify({ components: { badge: { body: { type: "text", props: { text: "印" } } } } });

async function meta(call: ReturnType<typeof setup>["call"]): Promise<Record<string, Record<string, unknown>>> {
  const response = await call("GET", "/v1/admin/meta");
  assert.equal(response.status, 200);
  return ((await response.json()) as { meta: Record<string, Record<string, unknown>> }).meta;
}

const put = (call: ReturnType<typeof setup>["call"], value: unknown, user?: string) =>
  call("PUT", "/v1/admin/meta", { body: JSON.stringify({ meta: value }), user });

test("整理の情報: 書いた項目だけを変え、書かなかった項目はそのまま。今ある札の分だけ返す", { timeout: 5000 }, async () => {
  const { call } = setup();
  assert.deepEqual(await meta(call), {});
  for (const name of ["winter", "bf"]) assert.equal((await call("PUT", `/v1/admin/screens/${name}/draft`, { body: screen })).status, 200);
  assert.equal((await call("PUT", "/v1/admin/components/shop/draft", { body: library })).status, 200);

  const first = await put(call, {
    winter: { tags: ["2026 冬", "セール", "セール"], startsAt: "2026-12-20T09:00:00+09:00", endsAt: "2027-01-10T23:59:59+09:00" },
    "_components.shop": { tags: ["ヘッダー"] },
    notYet: { tags: ["x"] },
  });
  assert.equal(first.status, 200);
  // まだ無い札は書かない。同じタグは 1 つにまとめる。
  assert.deepEqual(await first.json(), { saved: 2 });
  const after = await meta(call);
  assert.deepEqual(Object.keys(after), ["_components.shop", "winter"]);
  assert.deepEqual(after.winter, {
    tags: ["2026 冬", "セール"],
    startsAt: "2026-12-20T00:00:00.000Z",
    endsAt: "2027-01-10T14:59:59.000Z",
    archivedAt: null,
    actor: "me@example.com",
    updatedAt: "2026-12-14T00:00:00.000Z",
  });

  // 別の人が期間だけ直しても、タグは残る。
  assert.equal((await put(call, { winter: { endsAt: null } }, "other@example.com")).status, 200);
  const edited = (await meta(call)).winter;
  assert.deepEqual(edited?.tags, ["2026 冬", "セール"]);
  assert.equal(edited?.startsAt, "2026-12-20T00:00:00.000Z");
  assert.equal(edited?.endsAt, null);
  assert.equal(edited?.actor, "other@example.com");

  // タグを空にできる。
  assert.equal((await put(call, { winter: { tags: [] } })).status, 200);
  assert.deepEqual((await meta(call)).winter?.tags, []);
});

test("整理の情報: アーカイブは時刻を残し、もう一度アーカイブしても時刻を変えない。戻すと null", { timeout: 5000 }, async () => {
  const { call, tick } = setup();
  assert.equal((await call("PUT", "/v1/admin/screens/bf/draft", { body: screen })).status, 200);
  assert.equal((await put(call, { bf: { archived: true } })).status, 200);
  const archivedAt = (await meta(call)).bf?.archivedAt;
  assert.equal(archivedAt, "2026-12-14T00:00:00.000Z");
  tick();
  assert.equal((await put(call, { bf: { archived: true, tags: ["BF"] } })).status, 200);
  assert.equal((await meta(call)).bf?.archivedAt, archivedAt);
  // アーカイブと関係ない項目を書いても、アーカイブのまま。
  assert.equal((await put(call, { bf: { tags: ["BF", "2025"] } })).status, 200);
  assert.equal((await meta(call)).bf?.archivedAt, archivedAt);
  assert.equal((await put(call, { bf: { archived: false } })).status, 200);
  assert.equal((await meta(call)).bf?.archivedAt, null);
  assert.deepEqual((await meta(call)).bf?.tags, ["BF", "2025"]);
});

test("整理の情報: 書いた後の期間が逆になるなら、まとめて何も書かない", { timeout: 5000 }, async () => {
  const { call } = setup();
  for (const name of ["a", "b"]) assert.equal((await call("PUT", `/v1/admin/screens/${name}/draft`, { body: screen })).status, 200);
  assert.equal((await put(call, { a: { startsAt: "2026-12-01T00:00:00Z", endsAt: "2026-12-31T00:00:00Z" } })).status, 200);
  // 始まりと終わりが同じ時刻はよい（境界）。
  assert.equal((await put(call, { b: { startsAt: "2026-12-01T00:00:00Z", endsAt: "2026-12-01T00:00:00Z" } })).status, 200);
  // 一緒に送った別の札（b のタグ）も書かない。
  const response = await put(call, { b: { tags: ["x"] }, a: { endsAt: "2026-11-30T23:59:59Z" } });
  assert.equal(response.status, 409);
  assert.equal(((await response.json()) as { error: string }).error, "invalidPeriod");
  const now = await meta(call);
  assert.equal(now.a?.endsAt, "2026-12-31T00:00:00.000Z");
  assert.deepEqual(now.b?.tags, []);
  // 1 つの本文の中で逆なら、検査で断る。
  assert.equal((await put(call, { a: { startsAt: "2027-01-01T00:00:00Z", endsAt: "2026-01-01T00:00:00Z" } })).status, 400);
});

test("整理の情報: 札を消すと消え、同じ名前で作り直した画面は前のタグを引き継がない", { timeout: 5000 }, async () => {
  const { call } = setup();
  const saved = await call("PUT", "/v1/admin/screens/home/draft", { body: screen });
  const hash = ((await saved.json()) as { draftHash: string }).draftHash;
  assert.equal((await put(call, { home: { tags: ["古い"], archived: true } })).status, 200);
  assert.equal((await call("DELETE", "/v1/admin/screens/home", { body: JSON.stringify({ hash }) })).status, 200);
  assert.deepEqual(await meta(call), {});
  assert.equal((await call("PUT", "/v1/admin/screens/home/draft", { body: screen, headers: { "If-None-Match": "*" } })).status, 200);
  assert.deepEqual(await meta(call), {});
});

test("整理の情報: ログインが要る・別のサイトからは書けない・決まったメソッドだけ・配信には出ない", { timeout: 5000 }, async () => {
  const { call } = setup();
  assert.equal((await call("PUT", "/v1/admin/screens/home/draft", { body: screen })).status, 200);
  const manifest = await (await call("GET", "/v1/manifest", { user: null })).text();
  const body = JSON.stringify({ meta: { home: { tags: ["x"] } } });
  assert.equal((await call("GET", "/v1/admin/meta", { user: null })).status, 401);
  assert.equal((await call("PUT", "/v1/admin/meta", { body, user: null })).status, 401);
  assert.equal((await call("PUT", "/v1/admin/meta", { body, headers: { Origin: "https://evil.example" } })).status, 403);
  assert.equal((await call("PUT", "/v1/admin/meta", { body, headers: { "Content-Type": "text/plain" } })).status, 415);
  assert.equal((await call("POST", "/v1/admin/meta", { body })).status, 405);
  assert.equal((await call("GET", "/v1/admin/meta/home")).status, 404);
  assert.equal((await call("GET", "/v1/meta", { user: null })).status, 404);
  assert.equal((await call("PUT", "/v1/admin/meta", { body })).status, 200);
  assert.equal(await (await call("GET", "/v1/manifest", { user: null })).text(), manifest);
  const published = await call("GET", "/v1/admin/screens/home");
  assert.equal(published.status, 200);
});

test("整理の情報: Git への書き出しに meta.json が入る", { timeout: 5000 }, async () => {
  const { call, store } = setup();
  assert.equal((await call("PUT", "/v1/admin/screens/home/draft", { body: screen })).status, 200);
  assert.equal((await put(call, { home: { tags: ["冬"], startsAt: "2026-12-01T00:00:00Z" } })).status, 200);
  const files = await exportSnapshot(store);
  const file = files.find((f) => f.path === "meta.json");
  assert.ok(file);
  assert.deepEqual(JSON.parse(file.text), {
    meta: { home: { tags: ["冬"], startsAt: "2026-12-01T00:00:00.000Z", endsAt: null, archivedAt: null, actor: "me@example.com", updatedAt: "2026-12-14T00:00:00.000Z" } },
  });
});

test("タグを整える: 前後の空白・NFC・長さの境界・制御文字", () => {
  assert.equal(normalizeTag("  冬 "), "冬");
  // NFD の「か + U+3099」は NFC の「が」にそろえる（同じタグが 2 つに分かれない）。
  assert.equal(normalizeTag("が"), "が");
  assert.equal(normalizeTag("❤️セール"), "❤️セール");
  assert.equal(normalizeTag("👨‍👩‍👧"), "👨‍👩‍👧");
  assert.equal(normalizeTag(""), null);
  assert.equal(normalizeTag("   "), null);
  assert.equal(normalizeTag("a\nb"), null);
  assert.equal(normalizeTag("a\tb"), null);
  assert.equal(normalizeTag(1), null);
  // 長さはコードポイントで数える（絵文字 1 つは UTF-16 で 2）。
  assert.equal(normalizeTag("😀".repeat(MAX_TAG_LENGTH - 1)), "😀".repeat(MAX_TAG_LENGTH - 1));
  assert.equal(normalizeTag("😀".repeat(MAX_TAG_LENGTH)), "😀".repeat(MAX_TAG_LENGTH));
  assert.equal(normalizeTag("😀".repeat(MAX_TAG_LENGTH + 1)), null);
  assert.equal(normalizeTag("全".repeat(MAX_TAG_LENGTH + 1)), null);
});

test("日時を整える: 時差の無い・無い日付・形の違うものは読まない", () => {
  assert.equal(normalizeInstant("2026-12-20T09:00+09:00"), "2026-12-20T00:00:00.000Z");
  assert.equal(normalizeInstant("2026-12-20T09:00:30.5Z"), "2026-12-20T09:00:30.500Z");
  assert.equal(normalizeInstant("2027-01-01T08:00:00+09:00"), "2026-12-31T23:00:00.000Z");
  assert.equal(normalizeInstant("2026-01-01T00:00:00-05:00"), "2026-01-01T05:00:00.000Z");
  assert.equal(normalizeInstant(null), null);
  for (const bad of ["2026-12-20T09:00:00", "2026-12-20", "2026-02-30T00:00:00Z", "2026-13-01T00:00:00Z", "冬", "", 0, true]) {
    assert.equal(normalizeInstant(bad), undefined, String(bad));
  }
});

test("本文の検査: 読めないものは全部断る", () => {
  const bad = [
    "",
    "not json",
    "[]",
    "{}",
    '{"meta": []}',
    '{"meta": {"home": null}}',
    '{"meta": {"-bad": {}}}',
    '{"meta": {"_theme": {}}}',
    '{"meta": {"_app.shop": {}}}',
    '{"meta": {"ホーム": {}}}',
    '{"meta": {"home": {"tags": "x"}}}',
    '{"meta": {"home": {"tags": [1]}}}',
    '{"meta": {"home": {"tags": [""]}}}',
    '{"meta": {"home": {"archived": "yes"}}}',
    '{"meta": {"home": {"startsAt": "2026-12-01"}}}',
    '{"meta": {"home": {"color": "red"}}}',
  ];
  for (const text of bad) assert.equal(parseMetaPatches(text).ok, false, text);
  const tags = (n: number) => JSON.stringify({ meta: { home: { tags: Array.from({ length: n }, (_, i) => `t${i}`) } } });
  assert.equal(parseMetaPatches(tags(MAX_TAGS_PER_ENTRY)).ok, true);
  assert.equal(parseMetaPatches(tags(MAX_TAGS_PER_ENTRY + 1)).ok, false);
  const entries = (n: number) => JSON.stringify({ meta: Object.fromEntries(Array.from({ length: n }, (_, i) => [`s${i}`, {}])) });
  assert.equal(parseMetaPatches(entries(MAX_META_ENTRIES)).ok, true);
  assert.equal(parseMetaPatches(entries(MAX_META_ENTRIES + 1)).ok, false);
  assert.deepEqual(parseMetaPatches('{"meta": {"_components.shop": {"tags": ["x"]}, "home": {}}}'), {
    ok: true,
    patches: [{ name: "_components.shop", tags: ["x"] }, { name: "home" }],
  });
});
