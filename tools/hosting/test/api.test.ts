import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { createApi, PREVIEW_TOKEN_TTL_MS } from "../src/api.ts";
import { sha256Hex } from "../src/document.ts";
import { Store } from "../src/store.ts";
import { createTestDatabase } from "./sqlite-d1.ts";

const ORIGIN = "https://hosting.example";
const hello = readFileSync(join(import.meta.dirname, "../../../schema/samples/documents/hello.json"), "utf8");
const other = JSON.stringify({ body: { type: "text", props: { text: "二つ目" } } });

function setup() {
  const db = createTestDatabase();
  let now = Date.UTC(2026, 10, 21, 0, 0, 0);
  let seed = 0;
  const api = createApi({
    store: new Store(db),
    // テストでは X-Test-User があればその人としてログイン済みとみなす。
    authenticate: async (request) => {
      const user = request.headers.get("X-Test-User");
      return user ? { ok: true, email: user } : { ok: false, reason: "Access の署名が無い" };
    },
    now: () => now,
    randomBytes: (length) => new Uint8Array(length).fill(++seed),
  });
  const call = (method: string, path: string, init: { body?: string; headers?: Record<string, string>; user?: string | null } = {}) => {
    const headers: Record<string, string> = { ...init.headers };
    if (init.user !== null) headers["X-Test-User"] = init.user ?? "me@example.com";
    if (init.body !== undefined && headers["Content-Type"] === undefined) headers["Content-Type"] = "application/json";
    return api(new Request(`${ORIGIN}${path}`, { method, headers, body: init.body }));
  };
  const advance = (ms: number) => {
    now += ms;
  };
  return { db, call, advance };
}

async function saveDraft(call: ReturnType<typeof setup>["call"], name: string, text: string): Promise<string> {
  const response = await call("PUT", `/v1/admin/screens/${name}/draft`, { body: text });
  assert.equal(response.status, 200, await response.clone().text());
  return ((await response.json()) as { draftHash: string }).draftHash;
}

test("下書きの保存 → 公開 → 配信。配信は公開するまで 404", async () => {
  const { call } = setup();
  const hash = await saveDraft(call, "home", hello);
  assert.equal(hash, await sha256Hex(JSON.stringify(JSON.parse(hello))));
  assert.equal((await call("GET", "/v1/screens/home", { user: null })).status, 404);

  const published = await call("POST", "/v1/admin/screens/home/publish", { body: JSON.stringify({ hash }) });
  assert.equal(published.status, 200);

  const screen = await call("GET", "/v1/screens/home", { user: null });
  assert.equal(screen.status, 200);
  assert.deepEqual(await screen.json(), JSON.parse(hello));
  assert.equal(screen.headers.get("ETag"), `"${hash}"`);
  assert.equal(screen.headers.get("Cache-Control"), "public, max-age=30");
  assert.equal(screen.headers.get("Access-Control-Allow-Origin"), "*");

  const manifest = await call("GET", "/v1/manifest", { user: null });
  assert.deepEqual(await manifest.json(), { screens: { home: { hash, version: 1 } } });

  const blob = await call("GET", `/v1/blobs/${hash}.json`, { user: null });
  assert.equal(blob.status, 200);
  assert.equal(blob.headers.get("Cache-Control"), "public, max-age=31536000, immutable");
});

test("ETag が合えば 304 で本文を返さない", async () => {
  const { call } = setup();
  const hash = await saveDraft(call, "home", hello);
  await call("POST", "/v1/admin/screens/home/publish", { body: JSON.stringify({ hash }) });
  const response = await call("GET", "/v1/screens/home", { user: null, headers: { "If-None-Match": `"${hash}"` } });
  assert.equal(response.status, 304);
  assert.equal(await response.text(), "");
});

test("公開した後に下書きを変えても、配信は公開した版のまま", async () => {
  const { call } = setup();
  const first = await saveDraft(call, "home", hello);
  await call("POST", "/v1/admin/screens/home/publish", { body: JSON.stringify({ hash: first }) });
  await saveDraft(call, "home", other);
  const response = await call("GET", "/v1/screens/home", { user: null });
  assert.equal(response.headers.get("ETag"), `"${first}"`);
});

test("公開は今の下書きのハッシュを名指しする。違えば 409（別の保存を知らずに公開しない）", async () => {
  const { call } = setup();
  const first = await saveDraft(call, "home", hello);
  await saveDraft(call, "home", other);
  const stale = await call("POST", "/v1/admin/screens/home/publish", { body: JSON.stringify({ hash: first }) });
  assert.equal(stale.status, 409);
  // 409 のときは履歴に公開が残らない。
  const detail = (await (await call("GET", "/v1/admin/screens/home")).json()) as { history: Array<{ kind: string }>; publishedHash: null };
  assert.equal(detail.publishedHash, null);
  assert.deepEqual(detail.history.map((event) => event.kind), ["draft", "draft"]);
  const missing = await call("POST", "/v1/admin/screens/nothing/publish", { body: JSON.stringify({ hash: first }) });
  assert.equal(missing.status, 404);
});

test("巻き戻しは、この画面で公開したことのある版にだけ戻せる", async () => {
  const { call } = setup();
  const first = await saveDraft(call, "home", hello);
  await call("POST", "/v1/admin/screens/home/publish", { body: JSON.stringify({ hash: first }) });
  const second = await saveDraft(call, "home", other);
  await call("POST", "/v1/admin/screens/home/publish", { body: JSON.stringify({ hash: second }) });

  const back = await call("POST", "/v1/admin/screens/home/rollback", { body: JSON.stringify({ hash: first }) });
  assert.equal(back.status, 200);
  assert.equal((await call("GET", "/v1/screens/home", { user: null })).headers.get("ETag"), `"${first}"`);

  // 下書きにしかなったことのない版・別の画面で公開した版には戻せない。
  const draftOnly = await saveDraft(call, "home", JSON.stringify({ body: { type: "spacer" } }));
  assert.equal((await call("POST", "/v1/admin/screens/home/rollback", { body: JSON.stringify({ hash: draftOnly }) })).status, 409);
  const elsewhere = await saveDraft(call, "cart", JSON.stringify({ body: { type: "divider" } }));
  await call("POST", "/v1/admin/screens/cart/publish", { body: JSON.stringify({ hash: elsewhere }) });
  assert.equal((await call("POST", "/v1/admin/screens/home/rollback", { body: JSON.stringify({ hash: elsewhere }) })).status, 409);

  const detail = (await (await call("GET", "/v1/admin/screens/home")).json()) as { history: Array<{ kind: string; actor: string }> };
  assert.deepEqual(detail.history.map((event) => event.kind), ["draft", "rollback", "publish", "draft", "publish", "draft"]);
  assert.ok(detail.history.every((event) => event.actor === "me@example.com"));
});

test("/v1/blobs は公開されたことのある版だけを返す（下書きだけの版はハッシュを知っていても読めない）", async () => {
  const { call } = setup();
  const hash = await saveDraft(call, "home", hello);
  assert.equal((await call("GET", `/v1/blobs/${hash}.json`, { user: null })).status, 404);
  for (const path of ["/v1/blobs/abc.json", `/v1/blobs/${hash}`, `/v1/blobs/${hash.toUpperCase()}.json`, "/v1/blobs/..%2Fx.json"]) {
    assert.equal((await call("GET", path, { user: null })).status, 404, path);
  }
});

test("下書きの配信はプレビュー用トークンが要り、24 時間で切れる", async () => {
  const { call, advance } = setup();
  const hash = await saveDraft(call, "home", hello);
  assert.equal((await call("GET", "/v1/screens/home?channel=draft", { user: null })).status, 401);
  assert.equal(
    (await call("GET", "/v1/screens/home?channel=draft", { user: null, headers: { Authorization: "Bearer wrongwrongwrongwrong" } })).status,
    401,
  );

  const issued = await call("POST", "/v1/admin/preview-tokens", { body: "{}" });
  assert.equal(issued.status, 201);
  const { token } = (await issued.json()) as { token: string };
  const read = () => call("GET", "/v1/screens/home?channel=draft", { user: null, headers: { Authorization: `Bearer ${token}` } });
  const response = await read();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("ETag"), `"${hash}"`);
  assert.equal(response.headers.get("Cache-Control"), "private, no-store");

  advance(PREVIEW_TOKEN_TTL_MS - 1);
  assert.equal((await read()).status, 200);
  advance(1);
  assert.equal((await read()).status, 401);
});

test("トークンの元の値はデータベースに置かない", async () => {
  const { call, db } = setup();
  const { token } = (await (await call("POST", "/v1/admin/preview-tokens", { body: "{}" })).json()) as { token: string };
  const rows = db.raw.prepare("SELECT token_hash FROM preview_tokens").all() as Array<{ token_hash: string }>;
  assert.deepEqual(rows.map((row) => row.token_hash), [await sha256Hex(token)]);
});

test("管理 API はログインが無ければ 401。配信 API は読むだけ", async () => {
  const { call } = setup();
  for (const [method, path, body] of [
    ["GET", "/v1/admin/me", undefined],
    ["GET", "/v1/admin/screens", undefined],
    ["PUT", "/v1/admin/screens/home/draft", hello],
    ["POST", "/v1/admin/screens/home/publish", "{}"],
    ["POST", "/v1/admin/preview-tokens", "{}"],
  ] as const) {
    assert.equal((await call(method, path, { user: null, body })).status, 401, `${method} ${path}`);
  }
  for (const method of ["PUT", "POST", "DELETE", "PATCH"]) {
    assert.equal((await call(method, "/v1/screens/home", { user: null, body: hello })).status, 405, method);
  }
  const preflight = await call("OPTIONS", "/v1/screens/home", { user: null });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("Access-Control-Allow-Methods"), "GET, HEAD, OPTIONS");
});

test("管理 API は別のサイトからの書き込みと、JSON 以外の Content-Type を断る（ログイン済みでも）", async () => {
  const { call } = setup();
  const evil = await call("PUT", "/v1/admin/screens/home/draft", { body: hello, headers: { Origin: "https://evil.example" } });
  assert.equal(evil.status, 403);
  const same = await call("PUT", "/v1/admin/screens/home/draft", { body: hello, headers: { Origin: ORIGIN } });
  assert.equal(same.status, 200);
  for (const type of ["text/plain", "application/x-www-form-urlencoded", "multipart/form-data; boundary=x", "application/jsonp"]) {
    const response = await call("PUT", "/v1/admin/screens/home/draft", { body: hello, headers: { "Content-Type": type } });
    assert.equal(response.status, 415, type);
  }
  const charset = await call("PUT", "/v1/admin/screens/home/draft", { body: hello, headers: { "Content-Type": "application/json; charset=utf-8" } });
  assert.equal(charset.status, 200);
});

test("画面名: 英数字・- ・_ の 64 文字まで。cap・cap+1 と、パスに使えない名前", async () => {
  const { call } = setup();
  const name64 = "a".repeat(64);
  assert.equal((await call("PUT", `/v1/admin/screens/${name64}/draft`, { body: hello })).status, 200);
  assert.equal((await call("PUT", `/v1/admin/screens/${name64}a/draft`, { body: hello })).status, 400);
  for (const name of ["-home", "_home", "ho%20me", "..", "%2E%2E", "ホーム", "home.json", "a%2Fb"]) {
    const status = (await call("PUT", `/v1/admin/screens/${name}/draft`, { body: hello })).status;
    assert.ok(status === 400 || status === 404, `${name}: ${status}`);
  }
  assert.equal((await call("GET", "/v1/screens/%E3%83%9B", { user: null })).status, 404);
  assert.equal((await call("GET", "/v1/screens/%E0%A4%A", { user: null })).status, 400);
});

test("保存の前に検査する: 壊れた JSON は 400、スキーマ違反は 422 と場所、大きすぎる申告は本文を読まずに 413", async () => {
  const { call } = setup();
  assert.equal((await call("PUT", "/v1/admin/screens/home/draft", { body: "{" })).status, 400);
  const invalid = await call("PUT", "/v1/admin/screens/home/draft", { body: JSON.stringify({ body: { type: 5 } }) });
  assert.equal(invalid.status, 422);
  assert.deepEqual(((await invalid.json()) as { problems: Array<{ path: string }> }).problems.map((problem) => problem.path), ["/body/type"]);
  const declared = await call("PUT", "/v1/admin/screens/home/draft", { body: hello, headers: { "Content-Length": String(256 * 1024 + 1) } });
  assert.equal(declared.status, 413);
  // 失敗した保存は何も残さない。
  assert.equal((await call("GET", "/v1/admin/screens/home")).status, 404);
});

test("公開・巻き戻しの hash は sha256 の 16 進 64 文字だけ", async () => {
  const { call } = setup();
  await saveDraft(call, "home", hello);
  for (const body of ["{}", '{"hash":1}', '{"hash":"abc"}', "[]", "not json", JSON.stringify({ hash: "G".repeat(64) })]) {
    assert.equal((await call("POST", "/v1/admin/screens/home/publish", { body })).status, 400, body);
  }
});

test("知らない経路は 404、空の区切りも 404", async () => {
  const { call } = setup();
  for (const path of ["/v2/manifest", "/v1", "/v1/", "/v1/unknown", "/v1/screens", "/v1/screens/home/extra", "/v1//manifest", "/v1/admin/unknown", "/v1/admin/screens/home/unknown"]) {
    assert.equal((await call("GET", path)).status, 404, path);
  }
});

test("管理 API の一覧と詳細、ログイン中の人", async () => {
  const { call } = setup();
  const hash = await saveDraft(call, "home", hello);
  assert.deepEqual(await (await call("GET", "/v1/admin/me", { user: "someone@example.com" })).json(), { email: "someone@example.com" });
  const list = (await (await call("GET", "/v1/admin/screens")).json()) as { screens: Array<{ name: string; draftHash: string; publishedHash: null }> };
  assert.equal(list.screens.length, 1);
  assert.equal(list.screens[0]?.draftHash, hash);
  const detail = (await (await call("GET", "/v1/admin/screens/home")).json()) as { draft: unknown };
  assert.deepEqual(detail.draft, JSON.parse(hello));
});

test("If-Match を付けた保存は、今の下書きが同じときだけ通る。違えば 412 で上書きしない", async () => {
  const { call } = setup();
  const first = await saveDraft(call, "home", hello);
  const ok = await call("PUT", "/v1/admin/screens/home/draft", { body: other, headers: { "If-Match": `"${first}"` } });
  assert.equal(ok.status, 200);
  const second = ((await ok.json()) as { draftHash: string }).draftHash;
  // 古いハッシュを見て保存しようとした人は断られ、下書きは変わらない。
  const stale = await call("PUT", "/v1/admin/screens/home/draft", { body: hello, headers: { "If-Match": `"${first}"` } });
  assert.equal(stale.status, 412);
  const detail = (await (await call("GET", "/v1/admin/screens/home")).json()) as { draftHash: string; history: unknown[] };
  assert.equal(detail.draftHash, second);
  assert.equal(detail.history.length, 2);
  // まだ無い画面に If-Match を付けたら 412。形の違う If-Match は 400。
  assert.equal((await call("PUT", "/v1/admin/screens/new/draft", { body: hello, headers: { "If-Match": `"${first}"` } })).status, 412);
  for (const value of ["*", first, `W/"${first}"`, '"abc"']) {
    assert.equal((await call("PUT", "/v1/admin/screens/home/draft", { body: hello, headers: { "If-Match": value } })).status, 400, value);
  }
});

test("Content-Length の無い大きな本文も、上限を超えたところで読むのをやめて 413", async () => {
  const { db } = setup();
  const api = createApi({
    store: new Store(db),
    authenticate: async () => ({ ok: true, email: "me@example.com" }),
    now: () => 0,
    randomBytes: (length) => new Uint8Array(length),
  });
  let pulled = 0;
  const chunk = new TextEncoder().encode(" ".repeat(64 * 1024));
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      pulled++;
      if (pulled > 100) controller.close();
      else controller.enqueue(chunk);
    },
  });
  const request = new Request(`${ORIGIN}/v1/admin/screens/home/draft`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: stream,
    duplex: "half",
  } as RequestInit);
  assert.equal(request.headers.get("Content-Length"), null);
  assert.equal((await api(request)).status, 413);
  assert.ok(pulled < 10, `pulled ${pulled}`);
});

test("符号化したパス（/v1/%61dmin）でも管理 API の認証を通る。401 は理由を外に出さない", async () => {
  const { call } = setup();
  const response = await call("GET", "/v1/%61dmin/screens", { user: null });
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: "unauthorized", message: "ログインが要る" });
});

test("断られた巻き戻しは履歴に残らない", async () => {
  const { call } = setup();
  const hash = await saveDraft(call, "home", hello);
  assert.equal((await call("POST", "/v1/admin/screens/home/rollback", { body: JSON.stringify({ hash }) })).status, 409);
  const detail = (await (await call("GET", "/v1/admin/screens/home")).json()) as { history: Array<{ kind: string }>; publishedHash: null };
  assert.deepEqual(detail.history.map((event) => event.kind), ["draft"]);
  assert.equal(detail.publishedHash, null);
});

test("画面を消すと、管理の一覧・配信・manifest・枠の位置から消える。公開した版の中身と履歴は残る", async () => {
  const { call } = setup();
  const hash = await saveDraft(call, "home", hello);
  await call("POST", "/v1/admin/screens/home/publish", { body: JSON.stringify({ hash }) });
  const keep = await saveDraft(call, "keep", other);
  await call("POST", "/v1/admin/screens/keep/publish", { body: JSON.stringify({ hash: keep }) });
  await call("PUT", "/v1/admin/board/positions", { body: JSON.stringify({ positions: { home: { x: 1, y: 2 }, keep: { x: 3, y: 4 } } }) });

  const removed = await call("DELETE", "/v1/admin/screens/home", { body: JSON.stringify({ hash }) });
  assert.equal(removed.status, 200, await removed.clone().text());
  assert.deepEqual(await removed.json(), { name: "home", deleted: true });

  assert.equal((await call("GET", "/v1/admin/screens/home")).status, 404);
  assert.deepEqual(
    ((await (await call("GET", "/v1/admin/screens")).json()) as { screens: Array<{ name: string }> }).screens.map((s) => s.name),
    ["keep"],
  );
  assert.equal((await call("GET", "/v1/screens/home", { user: null })).status, 404);
  assert.deepEqual(await (await call("GET", "/v1/manifest", { user: null })).json(), { screens: { keep: { hash: keep, version: 1 } } });
  assert.deepEqual(await (await call("GET", "/v1/admin/board")).json(), { positions: { keep: { x: 3, y: 4 } } });
  // 端末が版のハッシュで持っている中身は読めるまま。
  assert.equal((await call("GET", `/v1/blobs/${hash}.json`, { user: null })).status, 200);

  // 同じ名前で作り直すと新しい画面になる（前の位置は持ち越さない）。
  await saveDraft(call, "home", other);
  assert.deepEqual(await (await call("GET", "/v1/admin/board")).json(), { positions: { keep: { x: 3, y: 4 } } });
});

test("画面を消すには今の下書きのハッシュが要る。違えば 409 で消さず、無い画面は 404。ログインと JSON も要る", async () => {
  const { call } = setup();
  const first = await saveDraft(call, "home", hello);
  const second = await saveDraft(call, "home", other);

  assert.equal((await call("DELETE", "/v1/admin/screens/home", { body: JSON.stringify({ hash: first }) })).status, 409);
  assert.equal((await call("GET", "/v1/admin/screens/home")).status, 200);
  assert.equal((await call("DELETE", "/v1/admin/screens/home", { body: "{}" })).status, 400);
  assert.equal((await call("DELETE", "/v1/admin/screens/home", { body: JSON.stringify({ hash: "x".repeat(64) }) })).status, 400);
  assert.equal((await call("DELETE", "/v1/admin/screens/nothing", { body: JSON.stringify({ hash: second }) })).status, 404);
  assert.equal((await call("DELETE", "/v1/admin/screens/home", { body: JSON.stringify({ hash: second }), user: null })).status, 401);
  assert.equal((await call("DELETE", "/v1/admin/screens/home", { body: JSON.stringify({ hash: second }), headers: { "Content-Type": "text/plain" } })).status, 415);
  assert.equal(
    (await call("DELETE", "/v1/admin/screens/home", { body: JSON.stringify({ hash: second }), headers: { Origin: "https://evil.example" } })).status,
    403,
  );
  assert.equal((await call("GET", "/v1/admin/screens/home")).status, 200);

  assert.equal((await call("DELETE", "/v1/admin/screens/home", { body: JSON.stringify({ hash: second }) })).status, 200);
  assert.equal((await call("DELETE", "/v1/admin/screens/home", { body: JSON.stringify({ hash: second }) })).status, 404);
  // 配信 API では消せない。
  assert.equal((await call("DELETE", "/v1/screens/home", { user: null })).status, 405);
});
test("下書きの保存が続いても、前に公開した版が履歴から見える（履歴から巻き戻せる）。境界は 48・49 回", async () => {
  const edit = (i: number) => JSON.stringify({ body: { type: "text", props: { text: `編集 ${i}` } } });
  // 公開 → 下書きの保存を count 回（エディタの自動保存は、変えるたびに下書きを保存する）→ 公開。
  const historyAfter = async (count: number) => {
    const { call } = setup();
    const first = await saveDraft(call, "home", hello);
    assert.equal((await call("POST", "/v1/admin/screens/home/publish", { body: JSON.stringify({ hash: first }) })).status, 200);
    let last = first;
    for (let i = 0; i < count; i++) last = await saveDraft(call, "home", edit(i));
    assert.equal((await call("POST", "/v1/admin/screens/home/publish", { body: JSON.stringify({ hash: last }) })).status, 200);
    const detail = (await (await call("GET", "/v1/admin/screens/home")).json()) as { history: Array<{ kind: string; hash: string }> };
    // 巻き戻しの行き先（前に公開した版のハッシュ）を知る道は、この履歴だけ（エディタは、履歴の公開・巻き戻しの行に「この版に戻す」を出す）。
    const visible = detail.history.some((event) => event.kind !== "draft" && event.hash === first);
    // 行き先そのものは残っていて、ハッシュを名指しすれば戻せる。
    assert.equal((await call("POST", "/v1/admin/screens/home/rollback", { body: JSON.stringify({ hash: first }) })).status, 200);
    return visible;
  };
  assert.equal(await historyAfter(0), true);
  assert.equal(await historyAfter(48), true);
  assert.equal(await historyAfter(49), true, "下書きを 49 回保存すると、前に公開した版が履歴から消える");
  assert.equal(await historyAfter(200), true);
});

test("If-None-Match は弱い比較で見る: W/ 付き・複数並べたもの・* でも、今の版と合えば 304", async () => {
  const { call } = setup();
  const hash = await saveDraft(call, "home", hello);
  await call("POST", "/v1/admin/screens/home/publish", { body: JSON.stringify({ hash }) });
  const stale = "0".repeat(64);
  // 途中の CDN・プロキシが圧縮すると ETag は W/"…" に弱められ、端末の HTTP のキャッシュはそれをそのまま送り返す（RFC 9110 13.1.2）。
  for (const value of [`W/"${hash}"`, `"${stale}", "${hash}"`, `"${stale}",W/"${hash}"`, "*"]) {
    const response = await call("GET", "/v1/screens/home", { user: null, headers: { "If-None-Match": value } });
    assert.equal(response.status, 304, value);
    assert.equal(response.headers.get("ETag"), `"${hash}"`, value);
    assert.equal(await response.text(), "", value);
  }
  // 合わないものは 200 のまま。
  for (const value of [`"${stale}"`, `W/"${stale}"`, `"${stale}", "${"1".repeat(64)}"`]) {
    assert.equal((await call("GET", "/v1/screens/home", { user: null, headers: { "If-None-Match": value } })).status, 200, value);
  }
});

test("If-None-Match: * を付けた下書きの保存は、まだ無い名前にだけ作る（もうあれば 412 で、先の人の下書きを置き換えない）", async () => {
  const { call } = setup();
  // まだ無い画面の最初の保存は、編集の元にした版が無いので If-Match を付けられない。「まだ無ければ」は If-None-Match: * で頼む（RFC 9110 13.1.2）。
  const create = (text: string, user: string) => call("PUT", "/v1/admin/screens/new/draft", { body: text, user, headers: { "If-None-Match": "*" } });
  const first = await create(hello, "a@example.com");
  assert.equal(first.status, 200, await first.clone().text());
  const { draftHash } = (await first.json()) as { draftHash: string };
  // 同じ名前を、先の保存を知らない別の人が作ろうとする。
  const second = await create(other, "b@example.com");
  assert.equal(second.status, 412, "後の保存が、先の人の下書きを知らないまま置き換えた");
  assert.equal(((await second.json()) as { error: string }).error, "preconditionFailed");
  const detail = (await (await call("GET", "/v1/admin/screens/new")).json()) as { draftHash: string; draft: unknown; history: Array<{ kind: string; actor: string }> };
  assert.equal(detail.draftHash, draftHash);
  assert.deepEqual(detail.draft, JSON.parse(hello));
  // 断った保存は履歴にも残さない。
  assert.deepEqual(detail.history.map((event) => [event.kind, event.actor]), [["draft", "a@example.com"]]);
});


test("?published=1 で公開中の版の中身も返す（公開していなければ null、付けなければ返さない）", async () => {
  const { call } = setup();
  const first = await saveDraft(call, "home", hello);
  const before = (await (await call("GET", "/v1/admin/screens/home?published=1")).json()) as Record<string, unknown>;
  assert.equal(before.published, null);
  assert.equal((await call("POST", "/v1/admin/screens/home/publish", { body: JSON.stringify({ hash: first }) })).status, 200);
  await saveDraft(call, "home", other);
  const after = (await (await call("GET", "/v1/admin/screens/home?published=1")).json()) as Record<string, unknown>;
  assert.deepEqual(after.published, JSON.parse(hello));
  assert.deepEqual(after.draft, JSON.parse(other));
  const plain = (await (await call("GET", "/v1/admin/screens/home")).json()) as Record<string, unknown>;
  assert.equal(Object.hasOwn(plain, "published"), false);
});
