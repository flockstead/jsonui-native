import assert from "node:assert/strict";
import { test } from "node:test";
import { embedConfig, readTokenReply, TOKEN, type EmbedConfig } from "../src/embed.ts";
import { bearerFetch, cachedToken } from "../src/hosting-fetch.ts";

const config: EmbedConfig = { parentOrigin: "https://shop.example.com", look: "admin", hosting: true, pick: new Set(), roles: { keep: new Set() } };

test("?hosting=1 のときだけ、親が管理 API を持つ埋め込み", () => {
  assert.equal(embedConfig("https://shop.example.com/editor/?embed=1&hosting=1")?.hosting, true);
  assert.equal(embedConfig("https://shop.example.com/editor/?embed=1")?.hosting, false);
  assert.equal(embedConfig("https://shop.example.com/editor/?embed=1&hosting=true")?.hosting, false);
  assert.equal(embedConfig("https://shop.example.com/editor/?hosting=1"), null);
});

test("トークンの答え：親の origin から、ヘッダーに入る文字だけ", () => {
  assert.deepEqual(readTokenReply(config, config.parentOrigin, { type: TOKEN, id: 1, token: "eyJ.a.b" }), { id: 1, token: "eyJ.a.b" });
  assert.deepEqual(readTokenReply(config, config.parentOrigin, { type: TOKEN, id: 1, token: "a\nb" }), { id: 1, token: null });
  assert.deepEqual(readTokenReply(config, config.parentOrigin, { type: TOKEN, id: 1, token: "" }), { id: 1, token: null });
  assert.deepEqual(readTokenReply(config, config.parentOrigin, { type: TOKEN, id: 1 }), { id: 1, token: null });
  assert.equal(readTokenReply(config, "https://evil.example.com", { type: TOKEN, id: 1, token: "x" }), null);
  assert.equal(readTokenReply(config, config.parentOrigin, { type: "jsonui-editor:meta", id: 1, token: "x" }), null);
});

test("トークンを Authorization に付け、401 なら新しいトークンで 1 回だけ送り直す", async () => {
  const seen: Array<{ auth: string | null; fresh: boolean; body: unknown }> = [];
  let calls = 0;
  const base = async (_input: string, init?: RequestInit) => {
    calls += 1;
    const auth = new Headers(init?.headers).get("Authorization");
    seen.push({ auth, fresh: false, body: init?.body });
    return new Response("{}", { status: auth === "Bearer new" ? 200 : 401 });
  };
  const fetcher = bearerFetch(base, async (fresh) => (fresh ? "new" : "old"));
  const response = await fetcher("/v1/admin/screens", { method: "PUT", body: "{\"a\":1}", headers: { "Content-Type": "application/json" } });
  assert.equal(response.status, 200);
  assert.deepEqual(seen.map((s) => s.auth), ["Bearer old", "Bearer new"]);
  assert.deepEqual(seen.map((s) => s.body), ["{\"a\":1}", "{\"a\":1}"]);
  // 新しいトークンでも断られたら、それ以上は送らない。
  calls = 0;
  const refused = await bearerFetch(base, async () => "bad")("/v1/admin/me");
  assert.equal(refused.status, 401);
  assert.equal(calls, 2);
  // トークンが無ければ付けない。
  seen.length = 0;
  await bearerFetch(base, async () => null)("/v1/admin/me");
  assert.equal(seen[0]?.auth, null);
});

test("トークンは決めた間だけ覚え、重なった頼みは 1 つにし、出せなかったものは覚えない", async () => {
  let now = 0;
  let asked = 0;
  let answer: string | null = "t1";
  const token = cachedToken(async () => (asked += 1, answer), 30_000, () => now);
  const [a, b] = await Promise.all([token(false), token(false)]);
  assert.deepEqual([a, b, asked], ["t1", "t1", 1]);
  now = 29_999;
  assert.equal(await token(false), "t1");
  assert.equal(asked, 1);
  now = 30_000;
  answer = "t2";
  assert.equal(await token(false), "t2");
  assert.equal(await token(true), "t2");
  assert.equal(asked, 3);
  answer = null;
  assert.equal(await token(true), null);
  answer = "t3";
  assert.equal(await token(false), "t3");
  assert.equal(asked, 5);
});
