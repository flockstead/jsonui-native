import assert from "node:assert/strict";
import { test } from "node:test";
import { authenticator, type Env } from "../src/index.ts";
import { createTestDatabase } from "./sqlite-d1.ts";

const db = createTestDatabase();
const noKeys = async () => [];
const request = (url: string, headers: Record<string, string> = {}) => new Request(url, { headers });

test("Access の設定が無ければ、管理 API は断る", async () => {
  const env: Env = { DB: db };
  const result = await authenticator(env, noKeys)(request("https://hosting.example/v1/admin/me", { "Cf-Access-Jwt-Assertion": "x.y.z" }));
  assert.deepEqual(result, { ok: false, reason: "Access が未設定" });
});

test("Access の署名ヘッダが無ければ断る", async () => {
  const env: Env = { DB: db, ACCESS_TEAM_DOMAIN: "example.cloudflareaccess.com", ACCESS_AUD: "aud" };
  const result = await authenticator(env, noKeys)(request("https://hosting.example/v1/admin/me"));
  assert.deepEqual(result, { ok: false, reason: "Access の署名が無い" });
});

test("insecure-local は localhost 宛てだけで効き、他の宛先では Access を確かめる", async () => {
  const env: Env = { DB: db, AUTH_MODE: "insecure-local" };
  for (const url of ["http://localhost:8787/v1/admin/me", "http://127.0.0.1:8787/v1/admin/me", "http://[::1]:8787/v1/admin/me"]) {
    assert.deepEqual(await authenticator(env, noKeys)(request(url)), { ok: true, email: "local@localhost" }, url);
  }
  for (const url of ["https://hosting.example/v1/admin/me", "https://localhost.example/v1/admin/me", "http://127.0.0.2/v1/admin/me"]) {
    assert.deepEqual(await authenticator(env, noKeys)(request(url)), { ok: false, reason: "Access が未設定" }, url);
  }
  // 別の値では飛ばさない。
  const other: Env = { DB: db, AUTH_MODE: "insecure" };
  assert.equal((await authenticator(other, noKeys)(request("http://localhost:8787/v1/admin/me"))).ok, false);
});

test("ROLE=public の Worker は配信 API だけを返し、管理 API・エディタ・符号化した admin は 404", async () => {
  const { default: worker } = await import("../src/index.ts");
  const assets = { fetch: async () => new Response("editor") };
  const env: Env = { DB: db, ROLE: "public", AUTH_MODE: "insecure-local", ASSETS: assets };
  for (const path of ["/v1/admin/me", "/v1/%61dmin/me", "/", "/index.html", "/v1", "/v1/", "/v1/unknown"]) {
    const response = await worker.fetch(new Request(`http://localhost${path}`), env);
    assert.equal(response.status, 404, path);
  }
  const manifest = await worker.fetch(new Request("http://localhost/v1/manifest"), env);
  assert.equal(manifest.status, 200);
  assert.equal((await worker.fetch(new Request("http://localhost/v1/screens/home"), env)).status, 404);
  // 役割を指定しない Worker（エディタ用）は、静的ファイルと管理 API を返す。
  const admin: Env = { DB: db, AUTH_MODE: "insecure-local", ASSETS: assets };
  assert.equal(await (await worker.fetch(new Request("http://localhost/"), admin)).text(), "editor");
  assert.equal((await worker.fetch(new Request("http://localhost/v1/admin/me"), admin)).status, 200);
});

test("ROLE=public の Worker も、公開したテーマ（/v1/theme）を返す", async () => {
  const { default: worker } = await import("../src/index.ts");
  const assets = { fetch: async () => new Response("editor") };
  const admin: Env = { DB: db, AUTH_MODE: "insecure-local", ASSETS: assets };
  const pub: Env = { DB: db, ROLE: "public", AUTH_MODE: "insecure-local", ASSETS: assets };
  const theme = { colors: { brand: { light: "#6B4A2F", dark: "#D9B08C" } } };
  const saved = await worker.fetch(new Request("http://localhost/v1/admin/theme/draft", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(theme) }), admin);
  assert.equal(saved.status, 200);
  const { draftHash } = (await saved.json()) as { draftHash: string };
  const published = await worker.fetch(new Request("http://localhost/v1/admin/theme/publish", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ hash: draftHash }) }), admin);
  assert.equal(published.status, 200);
  const got = await worker.fetch(new Request("http://localhost/v1/theme"), pub);
  assert.equal(got.status, 200);
  assert.deepEqual(await got.json(), theme);
  // 管理 API のテーマは、配信用の Worker からは返さない。似た名前の道も通さない。
  for (const path of ["/v1/admin/theme", "/v1/themes", "/v1/theme/x"]) {
    assert.equal((await worker.fetch(new Request(`http://localhost${path}`), pub)).status, 404, path);
  }
});

test("ROLE=public の Worker も、公開した部品の束（/v1/components/<名前>）を返す", async () => {
  const { default: worker } = await import("../src/index.ts");
  const assets = { fetch: async () => new Response("editor") };
  const admin: Env = { DB: db, AUTH_MODE: "insecure-local", ASSETS: assets };
  const pub: Env = { DB: db, ROLE: "public", AUTH_MODE: "insecure-local", ASSETS: assets };
  const library = { version: 1, components: { card: { body: { type: "text", props: { text: "x" } } } } };
  const put = (path: string, method: string, body: unknown) => worker.fetch(new Request(`http://localhost${path}`, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }), admin);
  const saved = await put("/v1/admin/components/pubshop/draft", "PUT", library);
  assert.equal(saved.status, 200);
  const { draftHash } = (await saved.json()) as { draftHash: string };
  assert.equal((await put("/v1/admin/components/pubshop/publish", "POST", { hash: draftHash })).status, 200);
  const got = await worker.fetch(new Request("http://localhost/v1/components/pubshop"), pub);
  assert.equal(got.status, 200);
  assert.deepEqual(await got.json(), library);
  assert.equal((await worker.fetch(new Request("http://localhost/v1/admin/components"), pub)).status, 404);
});

test("ROLE=public の Worker も、公開した名前付きのテーマ（/v1/themes/<名前>）を返す", async () => {
  const { default: worker } = await import("../src/index.ts");
  const assets = { fetch: async () => new Response("editor") };
  const admin: Env = { DB: db, AUTH_MODE: "insecure-local", ASSETS: assets };
  const pub: Env = { DB: db, ROLE: "public", AUTH_MODE: "insecure-local", ASSETS: assets };
  const theme = { colors: { shopBg: "#FBF8F3" } };
  const put = (path: string, method: string, body: unknown) => worker.fetch(new Request(`http://localhost${path}`, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }), admin);
  const saved = await put("/v1/admin/themes/pubshop/draft", "PUT", theme);
  assert.equal(saved.status, 200);
  const { draftHash } = (await saved.json()) as { draftHash: string };
  assert.equal((await put("/v1/admin/themes/pubshop/publish", "POST", { hash: draftHash })).status, 200);
  const got = await worker.fetch(new Request("http://localhost/v1/themes/pubshop"), pub);
  assert.equal(got.status, 200);
  assert.deepEqual(await got.json(), theme);
  assert.equal((await worker.fetch(new Request("http://localhost/v1/admin/themes"), pub)).status, 404);
});
