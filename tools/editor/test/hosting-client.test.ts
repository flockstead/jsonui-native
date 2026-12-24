import assert from "node:assert/strict";
import { test } from "node:test";
import { createHostingClient, documentHash, type HostingProblem, SCREEN_NAME, type Fetch, statusWords } from "../src/hosting-client.ts";

function recorder(respond: (path: string, init?: RequestInit) => Response | Promise<Response>) {
  const calls: Array<{ path: string; init?: RequestInit }> = [];
  const fetchImpl: Fetch = async (path, init) => {
    calls.push({ path, init });
    return respond(path, init);
  };
  return { calls, client: createHostingClient(fetchImpl) };
}

const json = (status: number, value: unknown) =>
  new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } });

test("下書きの保存は画面名を URL に符号化し、JSON を PUT する", async () => {
  const { calls, client } = recorder(() => json(200, { draftHash: "h" }));
  const result = await client.saveDraft("home", { body: { type: "text" } });
  assert.deepEqual(result, { ok: true, value: { draftHash: "h" } });
  assert.equal(calls[0]?.path, "/v1/admin/screens/home/draft");
  assert.equal(calls[0]?.init?.method, "PUT");
  assert.equal(calls[0]?.init?.body, '{"body":{"type":"text"}}');
  // 編集の元にした版が無い（まだ無いと確かめた画面）なら、まだ無いときだけ作る。
  assert.deepEqual(calls[0]?.init?.headers, { "Content-Type": "application/json", "If-None-Match": "*" });
  assert.equal(calls[0]?.init?.redirect, "manual");
  await client.saveDraft("home", {}, "abc");
  assert.deepEqual(calls[1]?.init?.headers, { "Content-Type": "application/json", "If-Match": '"abc"' });
  await client.get("a/b");
  assert.equal(calls[2]?.path, "/v1/admin/screens/a%2Fb");
});

test("失敗はサーバの message と problems を返す。JSON でない応答・通信の失敗・ログイン切れも落ちない", async () => {
  const problems = [{ path: "/body/type", message: "must be string" }];
  const failing = recorder(() => json(422, { error: "schemaViolation", message: "スキーマに合わない", problems }));
  assert.deepEqual(await failing.client.publish("home", "x"), { ok: false, status: 422, message: "スキーマに合わない", problems });

  const html = recorder(() => new Response("<html>", { status: 502 }));
  assert.deepEqual(await html.client.me(), { ok: false, status: 502, message: "サーバが混み合っているか、調子が悪いようです（502）", problems: [] });

  const down = recorder(() => {
    throw new TypeError("Failed to fetch");
  });
  const result = await down.client.list();
  assert.ok(!result.ok && result.status === 0 && result.message === "インターネットにつながりません");

  const redirected = recorder(() => new Response(null, { status: 302, headers: { Location: "https://login.example" } }));
  const expired = await redirected.client.me();
  assert.ok(!expired.ok && expired.status === 401 && expired.message.includes("このページは閉じずに"));
});

test("理由の文が無い失敗は、状態コードごとの言葉にする", () => {
  assert.match(statusWords(401), /ログインし直して/);
  assert.match(statusWords(403), /権限/);
  assert.match(statusWords(413), /大きすぎ/);
  for (const status of [429, 500, 599]) assert.match(statusWords(status), new RegExp(`調子が悪い.*${status}`));
  assert.equal(statusWords(499), "うまくいきませんでした（499）");
});

test("documentHash はサーバと同じく、空白を除いた JSON の sha256（日本語・絵文字もそのまま）", async () => {
  assert.equal(await documentHash({}), "44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a");
  const hash = await documentHash({ body: { type: "text", props: { text: "が❤️" } } });
  assert.match(hash, /^[0-9a-f]{64}$/);
});

test("画面名の決まり: 64 文字まで、英数字で始まる", () => {
  assert.ok(SCREEN_NAME.test("a".repeat(64)));
  assert.ok(!SCREEN_NAME.test("a".repeat(65)));
  assert.ok(!SCREEN_NAME.test(""));
  assert.ok(!SCREEN_NAME.test("-a"));
  assert.ok(!SCREEN_NAME.test("ホーム"));
});

test("saveGuard: 送る If-Match は編集の元にした版。サーバの今の下書きではない", async () => {
  const { saveGuard } = await import("../src/hosting-client.ts");
  const detail = { name: "home", draftHash: "server-latest", publishedHash: null, updatedAt: "", draft: null, history: [] };
  const loaded = { kind: "loaded" as const, name: "home", detail };
  // 開いた版が X で、その後に別の人が保存して読み直しても、送るのは X（サーバが 412 で断る）。
  assert.deepEqual(saveGuard("home", loaded, { name: "home", hash: "X" }), { allowed: true, ifMatch: "X" });
  // 開かずに既にある画面へ保存しようとしたら止める（初期の文書で home を上書きしない）。
  assert.equal(saveGuard("home", loaded, null).allowed, false);
  assert.equal(saveGuard("home", loaded, { name: "cart", hash: "X" }).allowed, false);
  // まだ無いと確かめた画面だけ、If-Match なしで保存できる。
  assert.deepEqual(saveGuard("new", { kind: "absent", name: "new" }, null), { allowed: true, ifMatch: undefined });
  // 読み込み中・取れなかったとき・別の名前の状態のままのときは保存させない。
  assert.equal(saveGuard("home", { kind: "unknown", name: "home" }, { name: "home", hash: "X" }).allowed, false);
  assert.equal(saveGuard("home", { kind: "absent", name: "other" }, null).allowed, false);
  assert.equal(saveGuard("other", loaded, { name: "home", hash: "X" }).allowed, false);
});

test("枠の位置は /v1/admin/board から読み、/v1/admin/board/positions へ PUT する", { timeout: 5000 }, async () => {
  const { calls, client } = recorder(() => json(200, { positions: {} }));
  await client.board();
  assert.equal(calls[0]?.path, "/v1/admin/board");
  assert.equal(calls[0]?.init?.method, "GET");
  await client.saveBoardPositions({ home: { x: 1, y: -2 } });
  assert.equal(calls[1]?.path, "/v1/admin/board/positions");
  assert.equal(calls[1]?.init?.method, "PUT");
  assert.equal(calls[1]?.init?.body, '{"positions":{"home":{"x":1,"y":-2}}}');
});

test("テーマの下書きも、編集の元にした版が無ければ If-None-Match: *、あれば If-Match を付ける", async () => {
  const { calls, client } = recorder(() => json(200, { draftHash: "h" }));
  await client.saveTheme({ colors: {} });
  assert.deepEqual(calls[0]?.init?.headers, { "Content-Type": "application/json", "If-None-Match": "*" });
  await client.saveTheme({ colors: {} }, "abc");
  assert.deepEqual(calls[1]?.init?.headers, { "Content-Type": "application/json", "If-Match": '"abc"' });
});

test("アプリの骨格は /v1/admin/apps/<名前> を読み書きし、下書きには画面と同じ条件を付ける", async () => {
  const { calls, client } = recorder(() => json(200, { draftHash: "h" }));
  await client.listApps();
  assert.equal(calls[0]?.path, "/v1/admin/apps");
  await client.getApp("ひとこと 📱");
  assert.equal(calls[1]?.path, `/v1/admin/apps/${encodeURIComponent("ひとこと 📱")}`);
  await client.saveApp("cafe", { tabs: [] });
  assert.equal(calls[2]?.path, "/v1/admin/apps/cafe/draft");
  assert.equal(calls[2]?.init?.method, "PUT");
  assert.deepEqual(calls[2]?.init?.headers, { "Content-Type": "application/json", "If-None-Match": "*" });
  await client.saveApp("cafe", { tabs: [] }, "abc");
  assert.deepEqual(calls[3]?.init?.headers, { "Content-Type": "application/json", "If-Match": '"abc"' });
  await client.publishApp("cafe", "abc");
  // 公開は札 1 つのリリース。
  assert.equal(calls[4]?.path, "/v1/admin/releases");
  assert.equal(calls[4]?.init?.body, '{"note":"","entries":[{"kind":"app","name":"cafe","hash":"abc"}]}');
});

test("公開はリリース（#719）。画面・テーマは札 1 つのリリースで、まとめての公開・戻すは /v1/admin/releases", async () => {
  const { calls, client } = recorder(() => json(201, { release: { id: "r1" } }));
  assert.deepEqual(await client.publish("home", "h1"), { ok: true, value: { publishedHash: "h1" } });
  assert.equal(calls[0]?.init?.body, '{"note":"","entries":[{"kind":"screen","name":"home","hash":"h1"}]}');
  await client.publishTheme("t1");
  // テーマには name を送らない（サーバが断る）。
  assert.equal(calls[1]?.init?.body, '{"note":"","entries":[{"kind":"theme","hash":"t1"}]}');
  await client.createRelease("一覧と詳細", [{ kind: "screen", name: "list", hash: "a" }, { kind: "screen", name: "detail", hash: "b" }]);
  assert.equal(calls[2]?.init?.method, "POST");
  assert.equal(calls[2]?.init?.body, '{"note":"一覧と詳細","entries":[{"kind":"screen","name":"list","hash":"a"},{"kind":"screen","name":"detail","hash":"b"}]}');
  await client.releases();
  assert.equal(calls[3]?.path, "/v1/admin/releases");
  assert.equal(calls[3]?.init?.method, "GET");
  await client.rollbackRelease("r/1");
  assert.equal(calls[4]?.path, "/v1/admin/releases/r%2F1/rollback");

  const conflict = recorder(() => json(409, { error: "conflict", message: "何も公開していない", conflicts: [{ kind: "screen", name: "detail" }] }));
  assert.deepEqual(await conflict.client.createRelease("", [{ kind: "screen", name: "detail", hash: "x" }]), {
    ok: false, status: 409, message: "何も公開していない", problems: [], conflicts: [{ kind: "screen", name: "detail" }],
  });
});

test("公開中の版は、画面・部品の束・アプリ・テーマのそれぞれの札から取る", async () => {
  const { calls, client } = recorder(() => json(200, { published: { version: 1 } }));
  await client.getPublished("screen", "home");
  await client.getPublished("components", "store");
  await client.getPublished("app", "main");
  await client.getPublished("theme", null);
  assert.deepEqual(calls.map((call) => call.path), ["/v1/admin/screens/home?published=1", "/v1/admin/components/store?published=1", "/v1/admin/apps/main?published=1", "/v1/admin/theme?published=1"]);
});

