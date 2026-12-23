import assert from "node:assert/strict";
import { test } from "node:test";
import { createApi } from "../src/api.ts";
import { checkScreenTests, MAX_SCREEN_TESTS, MAX_SCREEN_TESTS_BYTES } from "../src/document.ts";
import { exportBase, exportSnapshot } from "../src/export.ts";
import { entryView, parseReleaseInput } from "../src/release-api.ts";
import { Store } from "../src/store.ts";
import { createTestDatabase } from "./sqlite-d1.ts";

// 画面のテスト（#1159）。札 `_tests.<画面名>` に、jsonui-test.jar が読むファイルの形で置く。下書き・リリースでの公開・戻すは
// 画面と同じ仕組みで、アプリには配らない（配信の API・manifest に出さない）。

const ORIGIN = "https://hosting.example";
const tests = (screen: string) => JSON.stringify({ screen, tests: [{ name: "押すと数が増える", steps: [{ tap: "plus" }, { expect: { state: { qty: 2 } } }] }] });

function setup() {
  const db = createTestDatabase();
  const store = new Store(db);
  let seed = 0;
  const api = createApi({
    store,
    authenticate: async (request) => {
      const user = request.headers.get("X-Test-User");
      return user ? { ok: true, email: user } : { ok: false, reason: "Access の署名が無い" };
    },
    now: () => Date.UTC(2026, 11, 13, 0, 0, 0),
    randomBytes: (length) => new Uint8Array(length).fill(++seed),
  });
  const call = (method: string, path: string, init: { body?: string; headers?: Record<string, string>; user?: string | null } = {}) => {
    const headers: Record<string, string> = { ...init.headers };
    if (init.user !== null) headers["X-Test-User"] = init.user ?? "me@example.com";
    if (init.body !== undefined && headers["Content-Type"] === undefined) headers["Content-Type"] = "application/json";
    return api(new Request(`${ORIGIN}${path}`, { method, headers, body: init.body }));
  };
  return { call, store };
}

test("画面のテストの下書き → リリースで公開 → 戻す。配信・manifest・画面の一覧には出ない", async () => {
  const { call } = setup();
  assert.equal((await call("GET", "/v1/admin/tests/home")).status, 404);
  assert.deepEqual(await (await call("GET", "/v1/admin/tests")).json(), { tests: [] });

  const saved = await call("PUT", "/v1/admin/tests/home/draft", { body: tests("home"), headers: { "If-None-Match": "*" } });
  assert.equal(saved.status, 200, await saved.clone().text());
  const { draftHash } = (await saved.json()) as { draftHash: string };
  const got = (await (await call("GET", "/v1/admin/tests/home")).json()) as { draft: unknown; draftHash: string };
  assert.deepEqual(got.draft, JSON.parse(tests("home")));

  // 同じ名前の画面と一緒にリリースで公開できる。
  const release = await call("POST", "/v1/admin/releases", { body: JSON.stringify({ entries: [{ kind: "tests", name: "home", hash: draftHash }] }) });
  assert.equal(release.status, 201, await release.clone().text());
  const { release: published } = (await release.json()) as { release: { id: string; entries: unknown[] } };
  assert.deepEqual(published.entries, [{ kind: "tests", name: "home", hash: draftHash, previousHash: null }]);
  const list = (await (await call("GET", "/v1/admin/tests")).json()) as { tests: Array<{ name: string; publishedHash: string }> };
  assert.deepEqual(list.tests.map((t) => [t.name, t.publishedHash]), [["home", draftHash]]);

  // アプリには配らない。
  assert.deepEqual(await (await call("GET", "/v1/manifest", { user: null })).json(), { screens: {} });
  assert.equal((await call("GET", "/v1/screens/home", { user: null })).status, 404);
  assert.equal((await call("GET", "/v1/tests/home", { user: null })).status, 404);
  assert.deepEqual(await (await call("GET", "/v1/admin/screens")).json(), { screens: [] });

  const back = await call("POST", `/v1/admin/releases/${published.id}/rollback`, { body: "{}" });
  assert.equal(back.status, 201, await back.clone().text());
  const after = (await (await call("GET", "/v1/admin/tests/home")).json()) as { publishedHash: string | null; draftHash: string };
  assert.equal(after.publishedHash, null);
  assert.equal(after.draftHash, draftHash);
});

test("画面のテストの保存は画面と同じく If-Match で上書きを防ぎ、消せる", async () => {
  const { call } = setup();
  const first = (await (await call("PUT", "/v1/admin/tests/home/draft", { body: tests("home"), headers: { "If-None-Match": "*" } })).json()) as { draftHash: string };
  // まだ無いと確かめた後に別の人が作っていた。
  assert.equal((await call("PUT", "/v1/admin/tests/home/draft", { body: tests("home"), headers: { "If-None-Match": "*" } })).status, 412);
  const changed = JSON.stringify({ screen: "home", tests: [] });
  assert.equal((await call("PUT", "/v1/admin/tests/home/draft", { body: changed, headers: { "If-Match": `"${"0".repeat(64)}"` } })).status, 412);
  const second = await call("PUT", "/v1/admin/tests/home/draft", { body: changed, headers: { "If-Match": `"${first.draftHash}"` } });
  assert.equal(second.status, 200);
  const { draftHash } = (await second.json()) as { draftHash: string };
  assert.equal((await call("DELETE", "/v1/admin/tests/home", { body: JSON.stringify({ hash: first.draftHash }) })).status, 409);
  assert.equal((await call("DELETE", "/v1/admin/tests/home", { body: JSON.stringify({ hash: draftHash }) })).status, 200);
  assert.equal((await call("GET", "/v1/admin/tests/home")).status, 404);
});

test("画面のテストの形を確かめる（札の画面名と screen が同じ・tests は steps を持つオブジェクトの配列）", async () => {
  assert.equal((await checkScreenTests(tests("home"), "home")).ok, true);
  assert.equal((await checkScreenTests(JSON.stringify({ screen: "home", tests: [] }), "home")).ok, true);
  const bad = async (text: string, path: string) => {
    const result = await checkScreenTests(text, "home");
    assert.equal(result.ok, false, text);
    if (!result.ok) assert.equal(result.problems?.[0]?.path, path, text);
  };
  await bad(tests("other"), "/screen");
  await bad(JSON.stringify({ tests: [] }), "/screen");
  await bad(JSON.stringify([]), "");
  await bad(JSON.stringify({ screen: "home" }), "/tests");
  await bad(JSON.stringify({ screen: "home", tests: [1] }), "/tests/0");
  await bad(JSON.stringify({ screen: "home", tests: [{ name: "x" }] }), "/tests/0/steps");
  await bad(JSON.stringify({ screen: "home", tests: [], extra: 1 }), "/extra");
  await bad(JSON.stringify({ screen: "home", tests: [], "a/b": 1 }), "/a~1b");
  // テストの数の上限は cap-1・cap・cap+1。
  const many = (n: number) => JSON.stringify({ screen: "home", tests: Array.from({ length: n }, () => ({ steps: [] })) });
  assert.equal((await checkScreenTests(many(MAX_SCREEN_TESTS - 1), "home")).ok, true);
  assert.equal((await checkScreenTests(many(MAX_SCREEN_TESTS), "home")).ok, true);
  await bad(many(MAX_SCREEN_TESTS + 1), "/tests");
  // 大きさの上限（UTF-8 のバイト数。日本語の名前で数える）。
  const sized = (bytes: number) => {
    const head = JSON.stringify({ screen: "home", tests: [{ name: "", steps: [] }] });
    return head.replace('"name":""', `"name":"${"あ".repeat(Math.floor((bytes - new TextEncoder().encode(head).byteLength) / 3))}"`);
  };
  const atLimit = sized(MAX_SCREEN_TESTS_BYTES);
  assert.ok(new TextEncoder().encode(atLimit).byteLength <= MAX_SCREEN_TESTS_BYTES);
  assert.equal((await checkScreenTests(atLimit, "home")).ok, true);
  const over = await checkScreenTests(`${atLimit.slice(0, -1)}   }`, "home");
  assert.equal(over.ok, false);
  if (!over.ok) assert.equal(over.code, "tooLarge");
});

test("画面のテストの札の名前・リリースの種類・書き出しの置き場", async () => {
  assert.deepEqual(entryView("_tests.home"), { kind: "tests", name: "home" });
  assert.equal(exportBase("_tests.home"), "screen-tests/home");
  const parsed = parseReleaseInput({ entries: [{ kind: "tests", name: "home", hash: "a".repeat(64) }, { kind: "screen", name: "home", hash: "b".repeat(64) }] });
  assert.deepEqual(parsed.ok && parsed.entries.map((e) => e.name), ["_tests.home", "home"]);
  assert.equal(parseReleaseInput({ entries: [{ kind: "tests", hash: "a".repeat(64) }] }).ok, false);

  const { call, store } = setup();
  await call("PUT", "/v1/admin/tests/home/draft", { body: tests("home"), headers: { "If-None-Match": "*" } });
  const files = await exportSnapshot(store);
  const file = files.find((f) => f.path === "screen-tests/home.draft.json");
  // 書き出しは jsonui-test.jar がそのまま読むファイルの形。
  assert.deepEqual(JSON.parse(file?.text ?? "null"), JSON.parse(tests("home")));
});

test("画面のテストの名前は画面名と同じ決まり", async () => {
  const { call } = setup();
  assert.equal((await call("PUT", "/v1/admin/tests/_bad/draft", { body: tests("_bad") })).status, 400);
  assert.equal((await call("POST", "/v1/admin/tests", { body: "{}" })).status, 405);
});

test("画面を消すとその画面のテストの札も消え、同じ名前で作り直した画面は前のテストを引き継がない", async () => {
  const { call } = setup();
  const doc = JSON.stringify({ body: { type: "text", props: { text: "x" } } });
  const screen = (await (await call("PUT", "/v1/admin/screens/home/draft", { body: doc, headers: { "If-None-Match": "*" } })).json()) as { draftHash: string };
  assert.equal((await call("PUT", "/v1/admin/tests/home/draft", { body: tests("home"), headers: { "If-None-Match": "*" } })).status, 200);
  assert.equal((await call("PUT", "/v1/admin/tests/other/draft", { body: tests("other"), headers: { "If-None-Match": "*" } })).status, 200);
  // 消せなかった（下書きが変わっていた）ときはテストも残る。
  assert.equal((await call("DELETE", "/v1/admin/screens/home", { body: JSON.stringify({ hash: "0".repeat(64) }) })).status, 409);
  assert.equal((await call("GET", "/v1/admin/tests/home")).status, 200);
  assert.equal((await call("DELETE", "/v1/admin/screens/home", { body: JSON.stringify({ hash: screen.draftHash }) })).status, 200);
  assert.equal((await call("GET", "/v1/admin/tests/home")).status, 404);
  assert.equal((await call("GET", "/v1/admin/tests/other")).status, 200);
});
