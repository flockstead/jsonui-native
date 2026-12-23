import assert from "node:assert/strict";
import { test } from "node:test";
import worker, { type Env } from "../src/index.ts";
import { cacheable, clientKey, limited, RETRY_AFTER_SECONDS, STALE_IF_ERROR_SECONDS, unknownQuery } from "../src/public-guard.ts";
// @ts-expect-error 型の無い置くための台本（deploy.mjs と同じ .mjs）。
import { PUBLIC_REQUESTS_PER_MINUTE, publicWorkerConfig } from "../scripts/public-config.mjs";
import { createTestDatabase } from "./sqlite-d1.ts";

// 配信用の Worker を大量アクセスから守る判定（src/public-guard.ts）。

test("数える鍵: IPv4 はそのまま、IPv6 は /64、IPv4 を包んだ形は中の IPv4、読めなければまとめて 1 つ", () => {
  const cases: Array<[string | null, string]> = [
    ["192.0.2.1", "192.0.2.1"],
    [" 192.0.2.1 ", "192.0.2.1"],
    ["2001:db8:1:2:3:4:5:6", "2001:db8:1:2::/64"],
    ["2001:DB8:1:2:ffff:ffff:ffff:ffff", "2001:db8:1:2::/64"],
    ["2001:0db8:0001:0002::9", "2001:db8:1:2::/64"],
    ["2001:db8::1", "2001:db8:0:0::/64"],
    ["2001:db8::", "2001:db8:0:0::/64"],
    ["::1", "0:0:0:0::/64"],
    ["::ffff:192.0.2.1", "192.0.2.1"],
    ["", "unknown"],
    [null, "unknown"],
    ["2001:db8", "unknown"],
    ["1::2::3", "unknown"],
    ["1:2:3:4:5:6:7:8:9", "unknown"],
    ["2001:zzz::1", "unknown"],
  ];
  for (const [ip, key] of cases) assert.equal(clientKey(ip), key, String(ip));
});

/** 本物と同じ形の、上限まで通す束縛。 */
function counter(limit: number) {
  const counts = new Map<string, number>();
  return {
    counts,
    async limit({ key }: { key: string }) {
      counts.set(key, (counts.get(key) ?? 0) + 1);
      return { success: (counts.get(key) as number) <= limit };
    },
  };
}

test("上限までは通し、超えたら 429。ほかの相手は巻き込まない", async () => {
  const limiter = counter(2);
  const from = (ip: string) => new Request("https://hosting.example/v1/manifest", { headers: { "CF-Connecting-IP": ip } });
  assert.equal(await limited(from("192.0.2.1"), limiter), null);
  assert.equal(await limited(from("192.0.2.1"), limiter), null);
  const refused = await limited(from("192.0.2.1"), limiter);
  assert.equal(refused?.status, 429);
  assert.equal(refused?.headers.get("Retry-After"), String(RETRY_AFTER_SECONDS));
  assert.equal(refused?.headers.get("Cache-Control"), "no-store");
  assert.equal(await limited(from("192.0.2.2"), limiter), null);
});

test("束縛が無い・数える仕組みが失敗したときは通す", async () => {
  const request = new Request("https://hosting.example/v1/manifest");
  assert.equal(await limited(request, undefined), null);
  assert.equal(await limited(request, { limit: async () => { throw new Error("落ちた"); } }), null);
});

test("使わないクエリは断り、配信が読むクエリと見本の API は通す", async () => {
  const status = (path: string) => unknownQuery(new URL(`https://hosting.example${path}`))?.status ?? null;
  for (const path of ["/v1/manifest?x=1", "/v1/theme?locale=ja", "/v1/screens/home?channel=draft&x=", "/v1/blobs/a.json?channel=draft"]) assert.equal(status(path), 400, path);
  for (const path of ["/v1/manifest", "/v1/manifest?", "/v1/theme?channel=draft", "/v1/screens/home?channel=draft&locale=en", "/v1/apps/a?locale=en", "/v1/demo/cafe/products?x=1", "/v1/unknown?x=1"]) assert.equal(status(path), null, path);
  const refused = unknownQuery(new URL(`https://hosting.example/v1/manifest?${"a".repeat(1000)}=1`));
  assert.ok((await (refused as Response).text()).length < 200);
});

test("共有してよい成功の応答だけに、失敗のときに古い中身を返す印を付ける", async () => {
  const response = (status: number, cache: string) => new Response(status === 304 ? null : "{}", { status, headers: { "Cache-Control": cache, ETag: '"a"' } });
  const marked = cacheable(response(200, "public, max-age=30"));
  assert.equal(marked.headers.get("Cloudflare-CDN-Cache-Control"), `public, max-age=30, stale-if-error=${STALE_IF_ERROR_SECONDS}`);
  assert.equal(marked.headers.get("Cache-Control"), "public, max-age=30");
  assert.equal(marked.headers.get("ETag"), '"a"');
  assert.equal(await marked.text(), "{}");
  for (const [status, cache] of [[200, "private, max-age=30"], [200, "private, no-store"], [404, "no-store"], [304, "public, max-age=30"]] as const) {
    assert.equal(cacheable(response(status, cache)).headers.get("Cloudflare-CDN-Cache-Control"), null, `${status} ${cache}`);
  }
});

test("配信用の Worker だけが数える。断るときは D1 を読まない", async () => {
  const assets = { fetch: async () => new Response("editor") };
  const env: Env = { DB: createTestDatabase(), ROLE: "public", PUBLIC_LIMITER: counter(1), ASSETS: assets };
  const get = (e: Env) => worker.fetch(new Request("https://hosting.example/v1/manifest", { headers: { "CF-Connecting-IP": "192.0.2.1" } }), e);
  const first = await get(env);
  assert.equal(first.status, 200);
  assert.match(first.headers.get("Cloudflare-CDN-Cache-Control") ?? "", /stale-if-error/);
  const broken = { prepare: () => { throw new Error("D1 を読んだ"); } } as unknown as Env["DB"];
  assert.equal((await get({ ...env, DB: broken })).status, 429);
  const editor: Env = { DB: createTestDatabase(), PUBLIC_LIMITER: counter(0), ASSETS: assets };
  const response = await get(editor);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cloudflare-CDN-Cache-Control"), null);
});

test("配信用の設定: 静的ファイルを外し、キャッシュと数える束縛を付ける", () => {
  const base = { name: "x", main: "src/index.ts", assets: { directory: "d" }, vars: { BASE_LOCALE: "ja" } };
  const config = publicWorkerConfig(base, { name: "cdn", vars: { EXPORT_REPOSITORY: "a/b" } });
  assert.equal(config.assets, undefined);
  assert.equal(config.name, "cdn");
  assert.deepEqual(config.vars, { BASE_LOCALE: "ja", ROLE: "public", EXPORT_REPOSITORY: "a/b" });
  assert.deepEqual(config.cache, { enabled: true });
  assert.deepEqual(config.ratelimits[0].name, "PUBLIC_LIMITER");
  assert.deepEqual(config.ratelimits[0].simple, { limit: PUBLIC_REQUESTS_PER_MINUTE, period: 60 });
  // 土台（エディタの Worker と手元）は変えない。
  assert.deepEqual(Object.keys(base), ["name", "main", "assets", "vars"]);
});
