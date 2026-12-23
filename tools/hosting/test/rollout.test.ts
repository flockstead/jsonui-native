import assert from "node:assert/strict";
import { test } from "node:test";
import { createApi } from "../src/api.ts";
import { compareAppVersions, inRollout, parseRolloutInput, rolloutBucket, rolloutClient, type RolloutRule } from "../src/rollout.ts";
import { Store } from "../src/store.ts";
import { createTestDatabase } from "./sqlite-d1.ts";

const ORIGIN = "https://hosting.example";
const v1 = JSON.stringify({ body: { type: "text", props: { text: "前の版" } } });
const v2 = JSON.stringify({ body: { type: "text", props: { text: "新しい版" } } });

function setup() {
  const db = createTestDatabase();
  let now = Date.UTC(2026, 11, 5, 0, 0, 0);
  const api = createApi({
    store: new Store(db),
    authenticate: async (request) => {
      const user = request.headers.get("X-Test-User");
      return user ? { ok: true, email: user } : { ok: false, reason: "Access の署名が無い" };
    },
    now: () => (now += 1000),
    randomBytes: (length) => new Uint8Array(length).fill(1),
  });
  return (method: string, path: string, init: { body?: string; headers?: Record<string, string>; admin?: boolean } = {}) => {
    const headers: Record<string, string> = { ...init.headers };
    if (init.admin !== false) headers["X-Test-User"] = "me@example.com";
    if (init.body !== undefined || method === "DELETE") headers["Content-Type"] = "application/json";
    return api(new Request(`${ORIGIN}${path}`, { method, headers, body: init.body }));
  };
}

type Call = ReturnType<typeof setup>;

async function draft(call: Call, name: string, text: string): Promise<string> {
  const response = await call("PUT", `/v1/admin/screens/${name}/draft`, { body: text });
  assert.equal(response.status, 200, await response.clone().text());
  return ((await response.json()) as { draftHash: string }).draftHash;
}

/** v1 を公開し、v2 を下書きにした画面。 */
async function publishedWithDraft(call: Call, name = "home") {
  const first = await draft(call, name, v1);
  assert.equal((await call("POST", `/v1/admin/screens/${name}/publish`, { body: JSON.stringify({ hash: first }) })).status, 200);
  const second = await draft(call, name, v2);
  return { first, second };
}

function setRollout(call: Call, name: string, input: Record<string, unknown>) {
  return call("PUT", `/v1/admin/screens/${name}/rollout`, { body: JSON.stringify(input) });
}

async function served(call: Call, name: string, headers: Record<string, string> = {}) {
  const response = await call("GET", `/v1/screens/${name}`, { headers, admin: false });
  assert.equal(response.status, 200);
  return { text: ((await response.json()) as { body: { props: { text: string } } }).body.props.text, response };
}

/** 割り振りの組が `want` の側に入る ID を探す（画面名ごとに組が変わるので、テストの中で決める）。 */
async function bucketIdWhere(name: string, want: (bucket: number) => boolean): Promise<string> {
  for (let i = 0; i < 10_000; i++) {
    const id = `install-${i.toString().padStart(4, "0")}`;
    if (want(await rolloutBucket(name, id))) return id;
  }
  throw new Error("見つからない");
}

const rule = (patch: Partial<RolloutRule> = {}): RolloutRule => ({ percent: 50, minAppVersion: null, platforms: null, ...patch });
const client = (patch: Partial<ReturnType<typeof rolloutClient>> = {}) => ({ bucketId: null, appVersion: null, platform: null, ...patch });

test("アプリの版は数字の区切りごとに比べ、足りない区切りは 0", () => {
  assert.equal(compareAppVersions("1.2", "1.2.0"), 0);
  assert.ok(compareAppVersions("1.10", "1.9") > 0);
  assert.ok(compareAppVersions("1.2.3", "1.3") < 0);
  assert.ok(compareAppVersions("2", "1.99.99") > 0);
});

test("見出しは形の違う値を無いものとして読む", () => {
  const read = (headers: Record<string, string>) => rolloutClient(new Headers(headers));
  assert.deepEqual(read({}), client());
  assert.deepEqual(read({ "X-JsonUI-Bucket": " abcdefgh ", "X-JsonUI-App-Version": "1.2.3", "X-JsonUI-Platform": "iOS" }), client({ bucketId: "abcdefgh", appVersion: "1.2.3", platform: "ios" }));
  // 短すぎる ID・記号入りの ID・日本語・版の形でない値
  assert.equal(read({ "X-JsonUI-Bucket": "abcdefg" }).bucketId, null);
  assert.equal(read({ "X-JsonUI-Bucket": "abc/defgh" }).bucketId, null);
  // 見出しは Latin-1 しか運べない（日本語は送れない）。ASCII の外の文字は断る
  assert.equal(read({ "X-JsonUI-Bucket": "\u00e9".repeat(10) }).bucketId, null);
  assert.equal(read({ "X-JsonUI-App-Version": "1.2-beta" }).appVersion, null);
  assert.equal(read({ "X-JsonUI-App-Version": "1.2.3.4.5" }).appVersion, null);
  assert.equal(read({ "X-JsonUI-Bucket": "a".repeat(128) }).bucketId, "a".repeat(128));
  assert.equal(read({ "X-JsonUI-Bucket": "a".repeat(129) }).bucketId, null);
});

test("割り振りの組は 0〜99 で、同じ画面と ID ならいつも同じ。画面が違えば偏らない", async () => {
  const counts = new Array<number>(100).fill(0);
  for (let i = 0; i < 2000; i++) {
    const bucket = await rolloutBucket("home", `device-${i}`);
    assert.ok(bucket >= 0 && bucket < 100);
    counts[bucket] = (counts[bucket] ?? 0) + 1;
  }
  assert.equal(await rolloutBucket("home", "device-1"), await rolloutBucket("home", "device-1"));
  // 半分の割合なら、おおよそ半分（2000 台で 40〜60%）
  const lower = counts.slice(0, 50).reduce((a, b) => a + b, 0);
  assert.ok(lower > 800 && lower < 1200, `${lower}`);
});

test("条件の判定: 割合・版・OS。条件の付いた値を送らない端末には返さない", async () => {
  const inside = await bucketIdWhere("home", (b) => b < 50);
  const outside = await bucketIdWhere("home", (b) => b >= 50);
  assert.equal(await inRollout("home", rule(), client({ bucketId: inside })), true);
  assert.equal(await inRollout("home", rule(), client({ bucketId: outside })), false);
  assert.equal(await inRollout("home", rule(), client()), false);
  // 100% は ID が無くても返す。0% はだれにも返さない
  assert.equal(await inRollout("home", rule({ percent: 100 }), client()), true);
  assert.equal(await inRollout("home", rule({ percent: 0 }), client({ bucketId: inside })), false);
  // 版: cap-1・cap・cap+1 と、送らないとき
  const versioned = rule({ percent: 100, minAppVersion: "2.0" });
  assert.equal(await inRollout("home", versioned, client({ appVersion: "1.9.9" })), false);
  assert.equal(await inRollout("home", versioned, client({ appVersion: "2" })), true);
  assert.equal(await inRollout("home", versioned, client({ appVersion: "2.0.1" })), true);
  assert.equal(await inRollout("home", versioned, client()), false);
  // OS
  const ios = rule({ percent: 100, platforms: ["ios"] });
  assert.equal(await inRollout("home", ios, client({ platform: "ios" })), true);
  assert.equal(await inRollout("home", ios, client({ platform: "android" })), false);
  assert.equal(await inRollout("home", ios, client()), false);
});

test("管理 API の本文の検査", () => {
  assert.equal(parseRolloutInput({ hash: "x", percent: 1 }).ok, true);
  assert.equal(parseRolloutInput({ hash: "x", percent: 100 }).ok, true);
  for (const bad of [null, [], { percent: 0 }, { percent: 101 }, { percent: 1.5 }, { percent: "50" }, { percent: 5, minAppVersion: "v1" },
    { percent: 5, platforms: [] }, { percent: 5, platforms: ["ios", "ios"] }, { percent: 5, platforms: ["windows"] }, { percent: 5, platforms: "ios" }]) {
    assert.equal(parseRolloutInput(bad).ok, false, JSON.stringify(bad));
  }
});

test("試す版は条件に合う端末にだけ返り、応答で版を知らせ、共有のキャッシュに置かせない", async () => {
  const call = setup();
  const { second } = await publishedWithDraft(call);
  const before = await served(call, "home");
  assert.equal(before.text, "前の版");
  assert.equal(before.response.headers.get("X-JsonUI-Variant"), "published");
  assert.equal(before.response.headers.get("Cache-Control"), "public, max-age=30");

  const set = await setRollout(call, "home", { hash: second, percent: 50, platforms: ["android"] });
  assert.equal(set.status, 200, await set.clone().text());
  assert.equal(((await set.json()) as { rollout: { percent: number } }).rollout.percent, 50);

  const inside = await bucketIdWhere("home", (b) => b < 50);
  const outside = await bucketIdWhere("home", (b) => b >= 50);
  const chosen = await served(call, "home", { "X-JsonUI-Bucket": inside, "X-JsonUI-Platform": "android" });
  assert.equal(chosen.text, "新しい版");
  assert.equal(chosen.response.headers.get("X-JsonUI-Variant"), "rollout");
  assert.equal(chosen.response.headers.get("ETag"), `"${second}"`);
  assert.equal(chosen.response.headers.get("Cache-Control"), "private, max-age=30");
  assert.match(chosen.response.headers.get("Vary") ?? "", /X-JsonUI-Bucket/);
  assert.match(chosen.response.headers.get("Access-Control-Expose-Headers") ?? "", /X-JsonUI-Variant/);

  const notChosen = await served(call, "home", { "X-JsonUI-Bucket": outside, "X-JsonUI-Platform": "android" });
  assert.equal(notChosen.text, "前の版");
  assert.equal(notChosen.response.headers.get("Cache-Control"), "private, max-age=30");
  assert.equal((await served(call, "home", { "X-JsonUI-Bucket": inside, "X-JsonUI-Platform": "ios" })).text, "前の版");

  // manifest は公開中のハッシュのまま、試す版のある画面に印を付ける
  const manifest = (await (await call("GET", "/v1/manifest", { admin: false })).json()) as { screens: Record<string, { rollout?: boolean }> };
  assert.equal(manifest.screens.home?.rollout, true);
  // 試す版は公開したことのない版なので、/v1/blobs には出さない
  assert.equal((await call("GET", `/v1/blobs/${second}.json`, { admin: false })).status, 404);
  // 管理 API の札に試す版が入る
  const entry = (await (await call("GET", "/v1/admin/screens/home")).json()) as { rollout: { hash: string } | null };
  assert.equal(entry.rollout?.hash, second);
});

test("試す版を公開すると全員に届き、試す版は止まる。下書きがその後変わっていても公開できる", async () => {
  const call = setup();
  const { second } = await publishedWithDraft(call);
  assert.equal((await setRollout(call, "home", { hash: second, percent: 10 })).status, 200);
  await draft(call, "home", JSON.stringify({ body: { type: "text", props: { text: "さらに次" } } }));
  // 試す版の条件だけ変える（今の試す版のハッシュなら、下書きと違ってよい）
  assert.equal((await setRollout(call, "home", { hash: second, percent: 20 })).status, 200);

  const published = await call("POST", "/v1/admin/screens/home/publish", { body: JSON.stringify({ hash: second }) });
  assert.equal(published.status, 200, await published.clone().text());
  assert.equal((await served(call, "home")).text, "新しい版");
  const entry = (await (await call("GET", "/v1/admin/screens/home")).json()) as { rollout: unknown; history: Array<{ kind: string; hash: string }> };
  assert.equal(entry.rollout, null);
  assert.deepEqual(entry.history[0], { ...entry.history[0], kind: "publish", hash: second });
  const after = await served(call, "home", { "X-JsonUI-Bucket": "abcdefgh" });
  assert.equal(after.response.headers.get("Cache-Control"), "public, max-age=30");
  assert.equal(after.response.headers.get("X-JsonUI-Variant"), "published");
});

test("巻き戻すと試す版も止まり、止めると全員に公開中の版を返す", async () => {
  const call = setup();
  const { first, second } = await publishedWithDraft(call);
  assert.equal((await setRollout(call, "home", { hash: second, percent: 100 })).status, 200);
  assert.equal((await served(call, "home")).text, "新しい版");
  assert.equal((await call("POST", "/v1/admin/screens/home/rollback", { body: JSON.stringify({ hash: first }) })).status, 200);
  assert.equal((await served(call, "home")).text, "前の版");

  assert.equal((await setRollout(call, "home", { hash: second, percent: 100 })).status, 200);
  assert.equal((await call("DELETE", "/v1/admin/screens/home/rollout")).status, 200);
  assert.equal((await served(call, "home")).text, "前の版");
  assert.equal((await call("DELETE", "/v1/admin/screens/home/rollout")).status, 404);
});

test("置けない試す版: 公開中と同じ版・知らない版・公開前の画面・無い画面・形の違う本文", async () => {
  const call = setup();
  const { first } = await publishedWithDraft(call);
  assert.equal((await setRollout(call, "home", { hash: first, percent: 10 })).status, 409);
  assert.equal((await setRollout(call, "home", { hash: "0".repeat(64), percent: 10 })).status, 409);
  assert.equal((await setRollout(call, "home", { hash: "xyz", percent: 10 })).status, 400);
  assert.equal((await setRollout(call, "home", { percent: 0 })).status, 400);
  const unpublished = await draft(call, "fresh", v2);
  assert.equal((await setRollout(call, "fresh", { hash: unpublished, percent: 10 })).status, 409);
  assert.equal((await setRollout(call, "missing", { hash: unpublished, percent: 10 })).status, 404);
  assert.equal((await call("GET", "/v1/admin/screens/home/rollout")).status, 405);
  // ログインしていなければ断る
  assert.equal((await call("PUT", "/v1/admin/screens/home/rollout", { body: "{}", admin: false })).status, 401);
});

test("画面を消すと試す版も消え、同じ名前で作り直しても前の試す版は出ない", async () => {
  const call = setup();
  const { second } = await publishedWithDraft(call);
  assert.equal((await setRollout(call, "home", { hash: second, percent: 100 })).status, 200);
  assert.equal((await call("DELETE", "/v1/admin/screens/home", { body: JSON.stringify({ hash: second }) })).status, 200);
  const again = await draft(call, "home", v1);
  assert.equal((await call("POST", "/v1/admin/screens/home/publish", { body: JSON.stringify({ hash: again }) })).status, 200);
  const result = await served(call, "home");
  assert.equal(result.text, "前の版");
  assert.equal(result.response.headers.get("X-JsonUI-Variant"), "published");
});

test("テーマとアプリの骨格は X-JsonUI-Variant を付けない（試す版は画面だけ）", async () => {
  const call = setup();
  const theme = await call("PUT", "/v1/admin/theme/draft", { body: JSON.stringify({ colors: {} }) });
  assert.equal(theme.status, 200, await theme.clone().text());
  const hash = ((await theme.json()) as { draftHash: string }).draftHash;
  assert.equal((await call("POST", "/v1/admin/theme/publish", { body: JSON.stringify({ hash }) })).status, 200);
  const served = await call("GET", "/v1/theme", { admin: false });
  assert.equal(served.status, 200);
  assert.equal(served.headers.get("X-JsonUI-Variant"), null);
});
