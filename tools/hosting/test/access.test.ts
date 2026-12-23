import assert from "node:assert/strict";
import { test } from "node:test";
import { createAccessVerifier, KEY_MAX_AGE_MS, type AccessConfig } from "../src/access.ts";

const config: AccessConfig = { teamDomain: "example.cloudflareaccess.com", audience: "aud-123" };
const NOW = Date.UTC(2026, 10, 21, 12, 0, 0);
const seconds = NOW / 1000;

function base64Url(bytes: Uint8Array | string): string {
  const buffer = typeof bytes === "string" ? Buffer.from(bytes) : Buffer.from(bytes);
  return buffer.toString("base64url");
}

async function makeKey(kid: string) {
  const pair = (await crypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["sign", "verify"],
  )) as CryptoKeyPair;
  const jwk = { ...(await crypto.subtle.exportKey("jwk", pair.publicKey)), kid };
  return { pair, jwk };
}

async function sign(privateKey: CryptoKey, header: object, payload: object): Promise<string> {
  const input = `${base64Url(JSON.stringify(header))}.${base64Url(JSON.stringify(payload))}`;
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", privateKey, new TextEncoder().encode(input));
  return `${input}.${base64Url(new Uint8Array(signature))}`;
}

const goodPayload = {
  iss: "https://example.cloudflareaccess.com",
  aud: ["aud-123"],
  email: "me@example.com",
  exp: seconds + 3600,
  nbf: seconds - 10,
};

test("正しい署名・発行元・宛先・期限なら、メールアドレスを返す", async () => {
  const key = await makeKey("k1");
  const verify = createAccessVerifier(config, async () => [key.jwk], () => NOW);
  const token = await sign(key.pair.privateKey, { alg: "RS256", kid: "k1" }, goodPayload);
  assert.deepEqual(await verify(token), { ok: true, email: "me@example.com" });
  // aud が文字列 1 つでも受ける。
  const single = await sign(key.pair.privateKey, { alg: "RS256", kid: "k1" }, { ...goodPayload, aud: "aud-123" });
  assert.equal((await verify(single)).ok, true);
});

test("署名が無い・壊れている・形が違うものは断る", async () => {
  const key = await makeKey("k1");
  const verify = createAccessVerifier(config, async () => [key.jwk], () => NOW);
  for (const token of [null, "", "a.b", "a.b.c.d", "!!.!!.!!", `${base64Url("{}")}.${base64Url("{}")}.`]) {
    assert.equal((await verify(token)).ok, false, String(token));
  }
});

test("別の鍵で署名したもの・中身を書き換えたものは断る", async () => {
  const key = await makeKey("k1");
  const other = await makeKey("k1");
  const verify = createAccessVerifier(config, async () => [key.jwk], () => NOW);
  const forged = await sign(other.pair.privateKey, { alg: "RS256", kid: "k1" }, goodPayload);
  assert.deepEqual(await verify(forged), { ok: false, reason: "署名が合わない" });
  const token = await sign(key.pair.privateKey, { alg: "RS256", kid: "k1" }, goodPayload);
  const [h, , s] = token.split(".");
  const tampered = `${h}.${base64Url(JSON.stringify({ ...goodPayload, email: "attacker@example.com" }))}.${s}`;
  assert.deepEqual(await verify(tampered), { ok: false, reason: "署名が合わない" });
});

test("alg を none・HS256 にすり替えたものは断る", async () => {
  const key = await makeKey("k1");
  const verify = createAccessVerifier(config, async () => [key.jwk], () => NOW);
  for (const alg of ["none", "HS256", "RS512"]) {
    const token = `${base64Url(JSON.stringify({ alg, kid: "k1" }))}.${base64Url(JSON.stringify(goodPayload))}.`;
    assert.equal((await verify(token)).ok, false, alg);
  }
});

test("発行元・宛先・メールが違うものは断る", async () => {
  const key = await makeKey("k1");
  const verify = createAccessVerifier(config, async () => [key.jwk], () => NOW);
  const cases: Array<[object, string]> = [
    [{ iss: "https://evil.cloudflareaccess.com" }, "発行元が違う"],
    [{ aud: ["other-app"] }, "別のアプリ宛ての署名"],
    [{ email: undefined }, "メールアドレスが無い"],
  ];
  for (const [patch, reason] of cases) {
    const token = await sign(key.pair.privateKey, { alg: "RS256", kid: "k1" }, { ...goodPayload, ...patch });
    assert.deepEqual(await verify(token), { ok: false, reason });
  }
});

test("期限: exp + 60 秒の手前までは受け、ちょうどから断る。nbf は 60 秒先まで受ける", async () => {
  const key = await makeKey("k1");
  const verify = createAccessVerifier(config, async () => [key.jwk], () => NOW);
  const at = async (patch: object) =>
    (await verify(await sign(key.pair.privateKey, { alg: "RS256", kid: "k1" }, { ...goodPayload, ...patch }))).ok;
  assert.equal(await at({ exp: seconds - 59 }), true);
  assert.equal(await at({ exp: seconds - 60 }), false);
  assert.equal(await at({ exp: seconds - 61 }), false);
  assert.equal(await at({ exp: undefined }), false);
  assert.equal(await at({ nbf: seconds + 60 }), true);
  assert.equal(await at({ nbf: seconds + 61 }), false);
});

test("知らない kid が来たら鍵を取り直す。ただし 60 秒に 1 回まで", async () => {
  const k1 = await makeKey("k1");
  const k2 = await makeKey("k2");
  let served = [k1.jwk];
  let fetches = 0;
  let now = NOW;
  const verify = createAccessVerifier(config, async () => (fetches++, served), () => now);
  const t1 = await sign(k1.pair.privateKey, { alg: "RS256", kid: "k1" }, goodPayload);
  const t2 = await sign(k2.pair.privateKey, { alg: "RS256", kid: "k2" }, goodPayload);
  assert.equal((await verify(t1)).ok, true);
  assert.equal(fetches, 1);
  served = [k1.jwk, k2.jwk];
  assert.deepEqual(await verify(t2), { ok: false, reason: "知らない鍵で署名されている" });
  assert.equal(fetches, 1);
  now += 60_000;
  assert.equal((await verify(t2)).ok, true);
  assert.equal(fetches, 2);
});

test("鍵を取れないときは断る（通さない）", async () => {
  const key = await makeKey("k1");
  const verify = createAccessVerifier(config, async () => {
    throw new Error("network down");
  }, () => NOW);
  const token = await sign(key.pair.privateKey, { alg: "RS256", kid: "k1" }, goodPayload);
  const result = await verify(token);
  assert.equal(result.ok, false);
});

test("知っている kid でも 1 時間経ったら鍵を取り直し、外された鍵の署名は断る", async () => {
  const k1 = await makeKey("k1");
  let served = [k1.jwk];
  let fetches = 0;
  let now = NOW;
  const verify = createAccessVerifier(config, async () => (fetches++, served), () => now);
  const token = await sign(k1.pair.privateKey, { alg: "RS256", kid: "k1" }, { ...goodPayload, exp: seconds + 7200 });
  assert.equal((await verify(token)).ok, true);
  now += KEY_MAX_AGE_MS - 1;
  assert.equal((await verify(token)).ok, true);
  assert.equal(fetches, 1);
  const k2 = await makeKey("k2");
  served = [k2.jwk];
  now += 1;
  assert.deepEqual(await verify(token), { ok: false, reason: "知らない鍵で署名されている" });
  assert.equal(fetches, 2);
});

test("鍵が 1 つも無い応答・取り直しの失敗では、今の鍵を捨てない", async () => {
  const k1 = await makeKey("k1");
  let mode: "ok" | "empty" | "throw" = "ok";
  let now = NOW;
  const verify = createAccessVerifier(
    config,
    async () => {
      if (mode === "throw") throw new Error("down");
      return mode === "empty" ? [] : [k1.jwk];
    },
    () => now,
  );
  const token = await sign(k1.pair.privateKey, { alg: "RS256", kid: "k1" }, { ...goodPayload, exp: seconds + 4 * 3600 });
  assert.equal((await verify(token)).ok, true);
  mode = "empty";
  now += KEY_MAX_AGE_MS;
  assert.equal((await verify(token)).ok, true);
  mode = "throw";
  now += KEY_MAX_AGE_MS;
  assert.equal((await verify(token)).ok, true);
});
test("鍵を取っている最中に来た別の要求も、取り終わるのを待って通す（同時に 2 つ来ても正しい署名を断らない）", { timeout: 5000 }, async () => {
  const key = await makeKey("k1");
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let fetches = 0;
  // 鍵の取得（Access の certs への fetch）が返るまでに、同じ isolate へ次の要求が届く。
  const verify = createAccessVerifier(
    config,
    async () => {
      fetches++;
      await gate;
      return [key.jwk];
    },
    () => NOW,
  );
  const token = await sign(key.pair.privateKey, { alg: "RS256", kid: "k1" }, goodPayload);
  const first = verify(token);
  const second = verify(token);
  release();
  assert.deepEqual(await Promise.all([first, second]), [
    { ok: true, email: "me@example.com" },
    { ok: true, email: "me@example.com" },
  ]);
  assert.equal(fetches, 1);
});

test("1 時間後の取り直しに失敗したら、間隔（60 秒）を空けた次の要求でまた取りに行く（外された鍵をもう 1 時間使わない）", async () => {
  const k1 = await makeKey("k1");
  const k2 = await makeKey("k2");
  let mode: "ok" | "throw" = "ok";
  let served = [k1.jwk];
  let fetches = 0;
  let now = NOW;
  const verify = createAccessVerifier(
    config,
    async () => {
      fetches++;
      if (mode === "throw") throw new Error("down");
      return served;
    },
    () => now,
  );
  const token = await sign(k1.pair.privateKey, { alg: "RS256", kid: "k1" }, { ...goodPayload, exp: seconds + 4 * 3600 });
  assert.equal((await verify(token)).ok, true);
  assert.equal(fetches, 1);
  // 1 時間後の取り直しが失敗する。手元の鍵での検証は続ける。
  mode = "throw";
  now += KEY_MAX_AGE_MS;
  assert.equal((await verify(token)).ok, true);
  assert.equal(fetches, 2);
  // その間に Cloudflare が k1 を外した。取り直しの間隔が過ぎた次の要求で取り直し、外された鍵の署名は断る。
  mode = "ok";
  served = [k2.jwk];
  now += 60_000;
  assert.deepEqual(await verify(token), { ok: false, reason: "知らない鍵で署名されている" });
  assert.equal(fetches, 3);
});

