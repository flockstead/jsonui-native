import assert from "node:assert/strict";
import { test } from "node:test";
import { createApi, MAX_BOARD_COORDINATE, MAX_BOARD_POSITIONS, parseBoardPositions } from "../src/api.ts";
import { Store } from "../src/store.ts";
import { createTestDatabase } from "./sqlite-d1.ts";

const ORIGIN = "https://hosting.example";

function setup() {
  const api = createApi({
    store: new Store(createTestDatabase()),
    authenticate: async (request) => {
      const user = request.headers.get("X-Test-User");
      return user ? { ok: true, email: user } : { ok: false, reason: "Access の署名が無い" };
    },
    now: () => Date.UTC(2026, 10, 22),
    randomBytes: (length) => new Uint8Array(length),
  });
  return (method: string, path: string, init: { body?: string; headers?: Record<string, string>; user?: string | null } = {}) => {
    const headers: Record<string, string> = { ...init.headers };
    if (init.user !== null) headers["X-Test-User"] = init.user ?? "me@example.com";
    if (init.body !== undefined && headers["Content-Type"] === undefined) headers["Content-Type"] = "application/json";
    return api(new Request(`${ORIGIN}${path}`, { method, headers, body: init.body }));
  };
}

const screen = JSON.stringify({ body: { type: "text", props: { text: "画面" } } });

async function positions(call: ReturnType<typeof setup>): Promise<unknown> {
  const response = await call("GET", "/v1/admin/board");
  assert.equal(response.status, 200);
  return ((await response.json()) as { positions: unknown }).positions;
}

test("枠の位置: 書いた分だけ上書きし、書かなかった画面はそのまま。今ある画面の分だけ返す", { timeout: 5000 }, async () => {
  const call = setup();
  assert.deepEqual(await positions(call), {});
  for (const name of ["home", "detail"]) {
    assert.equal((await call("PUT", `/v1/admin/screens/${name}/draft`, { body: screen })).status, 200);
  }
  const put = (value: unknown) => call("PUT", "/v1/admin/board/positions", { body: JSON.stringify({ positions: value }) });
  const first = await put({ home: { x: 0, y: 0 }, detail: { x: 550.5, y: -20 }, notYet: { x: 1, y: 1 } });
  assert.equal(first.status, 200);
  // まだ無い画面の位置は書かない（行を溜めない）。
  assert.deepEqual(await first.json(), { saved: 2 });
  assert.deepEqual(await positions(call), { detail: { x: 550.5, y: -20 }, home: { x: 0, y: 0 } });

  assert.equal((await put({ home: { x: 10, y: 20 } })).status, 200);
  assert.deepEqual(await positions(call), { detail: { x: 550.5, y: -20 }, home: { x: 10, y: 20 } });

  // 後から保存された画面は、位置が無いまま出る（エディタが並べる）。
  assert.equal((await call("PUT", "/v1/admin/screens/notYet/draft", { body: screen })).status, 200);
  assert.deepEqual(await positions(call), { detail: { x: 550.5, y: -20 }, home: { x: 10, y: 20 } });

  assert.equal((await put({})).status, 200);
});

test("枠の位置: ログインが要る・別のサイトからは書けない・決まったメソッドだけ", { timeout: 5000 }, async () => {
  const call = setup();
  assert.equal((await call("GET", "/v1/admin/board", { user: null })).status, 401);
  const body = JSON.stringify({ positions: { home: { x: 0, y: 0 } } });
  assert.equal((await call("PUT", "/v1/admin/board/positions", { body, user: null })).status, 401);
  assert.equal((await call("PUT", "/v1/admin/board/positions", { body, headers: { Origin: "https://evil.example" } })).status, 403);
  assert.equal((await call("PUT", "/v1/admin/board/positions", { body, headers: { "Content-Type": "text/plain" } })).status, 415);
  assert.equal((await call("POST", "/v1/admin/board/positions", { body })).status, 405);
  assert.equal((await call("PUT", "/v1/admin/board", { body })).status, 405);
  assert.equal((await call("GET", "/v1/admin/board/other")).status, 404);
  assert.equal((await call("GET", "/v1/admin/board/positions/x")).status, 404);
  // 配信 API の側には出ない。位置を書いても配信の manifest は変わらない。
  assert.equal((await call("GET", "/v1/board", { user: null })).status, 404);
  const manifest = await (await call("GET", "/v1/manifest", { user: null })).text();
  assert.equal((await call("PUT", "/v1/admin/screens/home/draft", { body: screen })).status, 200);
  assert.equal((await call("PUT", "/v1/admin/board/positions", { body })).status, 200);
  assert.equal(await (await call("GET", "/v1/manifest", { user: null })).text(), manifest);
});

test("枠の位置: 読めない本文は全部断り、何も書かない", { timeout: 5000 }, async () => {
  const call = setup();
  assert.equal((await call("PUT", "/v1/admin/screens/home/draft", { body: screen })).status, 200);
  const bad = ["", "not json", "[]", "{}", '{"positions": []}', '{"positions": {"home": {"x": 1}}}', '{"positions": {"home": {"x": "1", "y": 2}}}', '{"positions": {"home": null}}', '{"positions": {"home": {"x": 1, "y": 2}, "-bad": {"x": 0, "y": 0}}}', '{"positions": {"__proto__": {"x": 0, "y": 0}}}', '{"positions": {"ホーム": {"x": 0, "y": 0}}}'];
  for (const text of bad) {
    const response = await call("PUT", "/v1/admin/board/positions", { body: text });
    assert.equal(response.status, 400, text);
  }
  assert.deepEqual(await positions(call), {});
  // 一番大きい正しい本文（64 文字の名前を 500 個、長い座標）は大きさで断らない（名前は無い画面なので 0 件書く）。
  const longest = JSON.stringify({
    positions: Object.fromEntries(Array.from({ length: 500 }, (_, i) => [`a${String(i).padStart(63, "0")}`, { x: -1.2345678901234567e-7, y: -9999999.123456789 }])),
  });
  const accepted = await call("PUT", "/v1/admin/board/positions", { body: longest });
  assert.equal(accepted.status, 200, await accepted.clone().text());
  assert.deepEqual(await accepted.json(), { saved: 0 });
  const huge = JSON.stringify({ positions: { home: { x: 0, y: 0 } }, pad: "x".repeat(70 * 1024) });
  assert.equal((await call("PUT", "/v1/admin/board/positions", { body: huge })).status, 413);
});

test("枠の位置の読み取り: 数の上限（cap-1・cap・cap+1）と座標の上限", () => {
  const many = (count: number) => JSON.stringify({ positions: Object.fromEntries(Array.from({ length: count }, (_, i) => [`s${i}`, { x: i, y: -i }])) });
  for (const count of [0, MAX_BOARD_POSITIONS - 1, MAX_BOARD_POSITIONS]) {
    const result = parseBoardPositions(many(count));
    assert.equal(result.ok, true, String(count));
    if (result.ok) assert.equal(result.positions.length, count);
  }
  assert.equal(parseBoardPositions(many(MAX_BOARD_POSITIONS + 1)).ok, false);
  const at = (x: number) => parseBoardPositions(JSON.stringify({ positions: { home: { x, y: 0 } } })).ok;
  assert.equal(at(MAX_BOARD_COORDINATE - 1), true);
  assert.equal(at(MAX_BOARD_COORDINATE), true);
  assert.equal(at(-MAX_BOARD_COORDINATE), true);
  assert.equal(at(MAX_BOARD_COORDINATE + 1), false);
  assert.equal(parseBoardPositions('{"positions": {"home": {"x": 1e400, "y": 0}}}').ok, false);
});
