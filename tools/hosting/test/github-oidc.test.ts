import assert from "node:assert/strict";
import { test } from "node:test";
import { exportRoute } from "../src/export-api.ts";
import { createGithubOidcVerifier, GITHUB_OIDC_ISSUER } from "../src/github-oidc.ts";
import { Store } from "../src/store.ts";
import { createTestDatabase } from "./sqlite-d1.ts";

// D1 の書き出し（#720）を取りに来る GitHub Actions の OIDC トークンの検証。

const NOW = Date.UTC(2026, 11, 6, 6, 0, 0);
const seconds = NOW / 1000;
const config = { audience: "jsonui-hosting-export", repository: "Example-Org/Screens", repositoryId: "42", workflow: ".github/workflows/deploy-hosting.yml" };

async function makeKey(kid: string) {
  const pair = (await crypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["sign", "verify"],
  )) as CryptoKeyPair;
  return { pair, jwk: { ...(await crypto.subtle.exportKey("jwk", pair.publicKey)), kid } };
}

async function sign(privateKey: CryptoKey, payload: object, header: object = { alg: "RS256", kid: "k1" }): Promise<string> {
  const input = `${Buffer.from(JSON.stringify(header)).toString("base64url")}.${Buffer.from(JSON.stringify(payload)).toString("base64url")}`;
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", privateKey, new TextEncoder().encode(input));
  return `${input}.${Buffer.from(new Uint8Array(signature)).toString("base64url")}`;
}

const good = {
  iss: GITHUB_OIDC_ISSUER,
  aud: "jsonui-hosting-export",
  repository: "Example-Org/Screens",
  repository_id: "42",
  ref: "refs/heads/main",
  workflow_ref: "Example-Org/Screens/.github/workflows/deploy-hosting.yml@refs/heads/main",
  job_workflow_ref: "Example-Org/Screens/.github/workflows/deploy-hosting.yml@refs/heads/main",
  event_name: "schedule",
  actor: "example-user",
  exp: seconds + 300,
  nbf: seconds - 5,
};

test("main の deploy-hosting.yml の定期実行・手動実行のトークンは通す。リポジトリ名の大文字小文字は区別しない", async () => {
  const key = await makeKey("k1");
  const verify = createGithubOidcVerifier(config, async () => [key.jwk], () => NOW);
  assert.deepEqual(await verify(await sign(key.pair.privateKey, good)), { ok: true, actor: "example-user" });
  const lower = { ...good, repository: "example-org/screens", event_name: "workflow_dispatch", workflow_ref: good.workflow_ref.toLowerCase() };
  assert.equal((await verify(await sign(key.pair.privateKey, lower))).ok, true);
});

test("別のリポジトリ・ブランチ・workflow・きっかけ・宛先・発行元・期限切れのトークンは断る", async () => {
  const key = await makeKey("k1");
  const verify = createGithubOidcVerifier(config, async () => [key.jwk], () => NOW);
  const cases: Array<[object, string]> = [
    [{ repository: "someone/Screens" }, "別のリポジトリのトークン"],
    [{ repository: undefined }, "別のリポジトリのトークン"],
    // 名前は合っていても、消された名前を取り直した別のリポジトリ（ID が違う）は断る。
    [{ repository_id: "43" }, "別のリポジトリのトークン"],
    [{ repository_id: 42 }, "別のリポジトリのトークン"],
    [{ repository_id: undefined }, "別のリポジトリのトークン"],
    [{ ref: "refs/heads/feature" }, "main でないトークン"],
    [{ ref: "refs/pull/1/merge" }, "main でないトークン"],
    [{ workflow_ref: "Example-Org/Screens/.github/workflows/ci.yml@refs/heads/main" }, "別の workflow のトークン"],
    [{ workflow_ref: "Example-Org/Screens/.github/workflows/deploy-hosting.yml@refs/heads/other" }, "別の workflow のトークン"],
    [{ job_workflow_ref: "evil/repo/.github/workflows/x.yml@refs/heads/main" }, "別の workflow のトークン"],
    [{ job_workflow_ref: undefined }, "別の workflow のトークン"],
    [{ event_name: "pull_request" }, "受けないきっかけのトークン"],
    [{ event_name: "push" }, "受けないきっかけのトークン"],
    [{ aud: "other" }, "別のアプリ宛ての署名"],
    [{ iss: "https://example.com" }, "発行元が違う"],
    [{ exp: seconds - 120 }, "期限切れ"],
  ];
  for (const [patch, reason] of cases) {
    assert.deepEqual(await verify(await sign(key.pair.privateKey, { ...good, ...patch })), { ok: false, reason }, JSON.stringify(patch));
  }
  assert.deepEqual(await verify(null), { ok: false, reason: "GitHub の OIDC トークンの署名が無い" });
  const other = await makeKey("k1");
  assert.deepEqual(await verify(await sign(other.pair.privateKey, good)), { ok: false, reason: "署名が合わない" });
  assert.deepEqual(await verify(await sign(key.pair.privateKey, good, { alg: "HS256", kid: "k1" })), { ok: false, reason: "署名の方式が RS256 でない" });
});

test("GET /v1/export は Bearer のトークンを確かめてから D1 の中身を返す。断った理由は応答に出さない", async () => {
  const store = new Store(createTestDatabase());
  const seen: Array<string | null> = [];
  const verify = async (token: string | null) => (seen.push(token), token === "good" ? { ok: true as const, actor: "a" } : { ok: false as const, reason: "秘密の理由" });
  const call = (headers: Record<string, string>, method = "GET") => exportRoute(new Request("https://cdn.example/v1/export", { method, headers }), store, verify);

  const ok = await call({ Authorization: "Bearer good" });
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(await ok.json(), { entries: [], bodies: {}, rollouts: {}, releases: [], positions: {}, meta: {} });

  for (const headers of [{} as Record<string, string>, { Authorization: "good" }, { Authorization: "Basic good" }, { Authorization: "Bearer bad" }]) {
    const denied = await call(headers);
    assert.equal(denied.status, 401);
    assert.doesNotMatch(await denied.text(), /秘密の理由/);
  }
  assert.deepEqual(seen, ["good", null, null, null, "bad"]);
  assert.equal((await call({ Authorization: "Bearer good" }, "POST")).status, 405);
});

test("GET /v1/export?bodies= は札が指している本文だけを 20 個まで返す。形が違えば 400、認証より前には読まない", async () => {
  const db = createTestDatabase();
  const store = new Store(db);
  const hash = "a".repeat(64);
  const loose = "b".repeat(64);
  db.raw.exec(`INSERT INTO blobs (hash, body, version, size, created_at) VALUES ('${hash}', '{"x":"❤️"}', 1, 1, 't'), ('${loose}', '{}', 1, 1, 't')`);
  db.raw.exec(`INSERT INTO screens (name, draft_hash, updated_at) VALUES ('home', '${hash}', 't')`);
  const verify = async (token: string | null) => (token === "good" ? { ok: true as const, actor: "a" } : { ok: false as const, reason: "x" });
  const get = (query: string, token = "good") => exportRoute(new Request(`https://cdn.example/v1/export${query}`, { headers: { Authorization: `Bearer ${token}` } }), store, verify);

  assert.deepEqual(await (await get(`?bodies=${hash},${loose},${hash}`)).json(), { bodies: { [hash]: '{"x":"❤️"}' } });
  assert.equal((await get(`?bodies=${hash}`, "bad")).status, 401);
  const many = Array.from({ length: 21 }, (_, i) => i.toString(16).padStart(64, "0"));
  for (const query of ["?bodies=", "?bodies=zz", `?bodies=${hash.toUpperCase()}`, `?bodies=${many.join(",")}`]) {
    assert.equal((await get(query)).status, 400, query);
  }
  assert.equal((await get(`?bodies=${many.slice(0, 20).join(",")}`)).status, 200);
  const index = (await (await get("")).json()) as { entries: Array<{ name: string }>; bodies: object };
  assert.deepEqual([index.entries.map((e) => e.name), index.bodies], [["home"], {}]);
});
