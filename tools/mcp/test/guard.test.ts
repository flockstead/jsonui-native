// 届け先の制限（guard.ts）。AI が渡す URL は信用できない入力なので、手元の機械・私的な網を既定で開かない。
import assert from "node:assert/strict";
import { test } from "node:test";
import { checkUrl, isPrivateHost, proxyFromEnv, requestPolicy, resolvesPrivate } from "../src/guard.ts";

test("http・https の公開の URL は開く", () => {
  for (const raw of ["https://example.com/lp", "http://example.com:8080/a?b=1", "https://例え.テスト/セール"]) {
    const result = checkUrl(raw, false);
    assert.ok(result.ok, raw);
  }
});

test("http・https 以外・読めない URL・利用者名の入った URL は開かない", () => {
  for (const raw of ["file:///etc/passwd", "javascript:alert(1)", "data:text/html,<p>x</p>", "ftp://example.com/", "chrome://settings", "", "example.com", "https://user:pass@example.com/"]) {
    const result = checkUrl(raw, true);
    assert.equal(result.ok, false, raw);
  }
});

test("手元の機械・私的なアドレスは既定で開かず、許せば開く", () => {
  const blocked = [
    "http://localhost:5173/",
    "http://LOCALHOST./",
    "http://app.localhost/",
    "http://printer.local/",
    "http://metadata.google.internal/",
    "http://127.0.0.1/",
    "http://127.1.2.3/",
    "http://0.0.0.0/",
    "http://10.0.0.5/",
    "http://172.16.0.1/",
    "http://172.31.255.255/",
    "http://192.168.1.1/",
    "http://169.254.169.254/latest/meta-data/",
    "http://100.64.0.1/",
    "http://[::1]/",
    "http://[::]/",
    "http://[fd00::1]/",
    "http://[fe80::1]/",
    "http://[::ffff:127.0.0.1]/",
    "http://[::ffff:7f00:1]/",
    "http://[::ffff:a00:1]/",
    "http://2130706433/", // 10 進の 127.0.0.1（URL が 127.0.0.1 に直す）
    "http://0x7f.1/",
    "http://192.0.0.8/",
    "http://198.18.0.1/",
    "http://198.19.255.255/",
    "http://[64:ff9b::7f00:1]/",
    "http://[64:ff9b::10.0.0.1]/",
    "http://[2002:7f00:1::]/",
    "http://[2002:c0a8:101::1]/",
  ];
  for (const raw of blocked) {
    assert.equal(checkUrl(raw, false).ok, false, raw);
    assert.ok(checkUrl(raw, true).ok, raw);
  }
});

test("私的な網の境のすぐ外は公開のアドレスとして開く", () => {
  for (const host of ["172.15.255.255", "172.32.0.1", "100.63.255.255", "100.128.0.1", "169.253.0.1", "192.169.0.1", "11.0.0.1", "8.8.8.8", "2001:db8::1", "[2606:4700::1111]", "fbff::1", "fec0::1", "::ffff:8.8.8.8", "192.0.1.1", "198.17.255.255", "198.20.0.1", "64:ff9b::808:808", "2002:808:808::1"]) {
    assert.equal(isPrivateHost(host), false, host);
  }
});

// 名前を引く関数は差し替える（DNS に出ない・決まった答えで確かめる）。
const fakeLookup = (table: Record<string, string[]>) => {
  const asked: string[] = [];
  const lookup = async (host: string): Promise<string[]> => {
    asked.push(host);
    const found = table[host];
    if (found === undefined) throw new Error("ENOTFOUND");
    return found;
  };
  return { lookup, asked };
};

test("名前を引いた先が私的なアドレスか、引けない名前なら止める", async () => {
  const { lookup, asked } = fakeLookup({ "shop.example": ["93.184.216.34"], "inner.example": ["93.184.216.34", "10.1.2.3"], "empty.example": [] });
  const cache = new Map<string, Promise<boolean>>();
  assert.equal(await resolvesPrivate("localhost", cache, lookup), true);
  assert.equal(await resolvesPrivate("127.0.0.1", cache, lookup), true);
  assert.equal(await resolvesPrivate("8.8.8.8", cache, lookup), false);
  assert.equal(await resolvesPrivate("shop.example", cache, lookup), false);
  assert.equal(await resolvesPrivate("inner.example", cache, lookup), true);
  assert.equal(await resolvesPrivate("empty.example", cache, lookup), true);
  assert.equal(await resolvesPrivate("no-such-host.invalid", cache, lookup), true);
  // 同じ名前は一度だけ引く。
  assert.equal(await resolvesPrivate("shop.example", cache, lookup), false);
  assert.deepEqual(asked, ["shop.example", "inner.example", "empty.example", "no-such-host.invalid"]);
});

test("requestPolicy: ページの中の読み込み 1 つずつを、届け先で通すか止めるか決める", async () => {
  const { lookup } = fakeLookup({ "shop.example": ["93.184.216.34"], "cdn.example": ["2606:4700::1111"], "rebind.example": ["127.0.0.1"] });
  const strict = requestPolicy(false, lookup);
  const open = requestPolicy(true, lookup);
  const table: [string, "allow" | "block", "allow" | "block"][] = [
    ["https://shop.example/セール", "allow", "allow"],
    ["http://cdn.example/a.png", "allow", "allow"],
    ["wss://shop.example/live", "allow", "allow"],
    ["data:image/png;base64,AAAA", "allow", "allow"],
    ["blob:https://shop.example/1", "allow", "allow"],
    ["about:blank", "allow", "allow"],
    ["http://rebind.example/", "block", "allow"],
    ["http://127.0.0.1:8080/", "block", "allow"],
    ["ws://localhost:3000/", "block", "allow"],
    ["http://169.254.169.254/latest/meta-data/", "block", "allow"],
    ["http://unknown.example/", "block", "allow"],
    ["https://user:pw@shop.example/", "block", "block"],
    ["file:///etc/passwd", "block", "block"],
    ["chrome://version", "block", "block"],
    ["ftp://shop.example/", "block", "block"],
    ["not a url", "block", "block"],
  ];
  for (const [raw, expectStrict, expectOpen] of table) {
    assert.equal(await strict(raw), expectStrict, raw);
    assert.equal(await open(raw), expectOpen, raw);
  }
});

test("requestPolicy: プロキシの内側では、手元で引けない名前は通し、私的なアドレス・localhost は止める", async () => {
  const { lookup } = fakeLookup({ "rebind.example": ["10.0.0.1"] });
  const proxied = requestPolicy(false, lookup, { behindProxy: true });
  assert.equal(await proxied("https://unknown.example/"), "allow");
  assert.equal(await proxied("https://rebind.example/"), "block");
  assert.equal(await proxied("http://127.0.0.1/"), "block");
  assert.equal(await proxied("http://localhost:8080/"), "block");
  assert.equal(await proxied("http://[::1]/"), "block");
  assert.equal(await requestPolicy(false, lookup)("https://unknown.example/"), "block");
});

test("proxyFromEnv: 環境変数のプロキシを Chromium の形にする", () => {
  assert.equal(proxyFromEnv({}), undefined);
  assert.equal(proxyFromEnv({ HTTPS_PROXY: "" }), undefined);
  assert.deepEqual(proxyFromEnv({ HTTPS_PROXY: "http://127.0.0.1:3128" }), { server: "http://127.0.0.1:3128" });
  assert.deepEqual(proxyFromEnv({ https_proxy: "proxy.example:8080", no_proxy: "localhost, .internal ,," }), { server: "http://proxy.example:8080", bypass: "localhost,.internal" });
  assert.deepEqual(proxyFromEnv({ HTTP_PROXY: "http://us%40r:p%3Ass@proxy.example:8080/" }), { server: "http://proxy.example:8080", username: "us@r", password: "p:ss" });
  // HTTPS_PROXY を HTTP_PROXY より先に見る。
  assert.equal(proxyFromEnv({ HTTPS_PROXY: "http://a.example:1", HTTP_PROXY: "http://b.example:2" })?.server, "http://a.example:1");
  assert.equal(proxyFromEnv({ HTTPS_PROXY: "http://[bad" }), undefined);
});
