import assert from "node:assert/strict";
import { test } from "node:test";
import { createApi, DEMO_MAX_AGE } from "../src/api.ts";
import { Store } from "../src/store.ts";
import { createTestDatabase } from "./sqlite-d1.ts";

const api = createApi({
  store: new Store(createTestDatabase()),
  authenticate: async () => ({ ok: false, reason: "使わない" }),
  now: () => 0,
  randomBytes: (length) => new Uint8Array(length),
});
const get = (path: string, method = "GET") => api(new Request(`https://hosting.example${path}`, { method }));

test("無い経路は 404、書き込みは 405", async () => {
  for (const path of ["/v1/demo", "/v1/demo/other/products", "/v1/demo/__proto__"]) assert.equal((await get(path)).status, 404, path);
  assert.equal((await get("/v1/demo/other", "POST")).status, 405);
});

test("見本の SVG を、スクリプトを走らせない見出しを付けて返す（#679）", async () => {
  const svg = await get("/v1/demo/images/mark.svg");
  assert.equal(svg.status, 200);
  assert.equal(svg.headers.get("Content-Type"), "image/svg+xml");
  assert.equal(svg.headers.get("X-Content-Type-Options"), "nosniff");
  assert.match(svg.headers.get("Content-Security-Policy") ?? "", /default-src 'none'.*sandbox/);
  const text = new TextDecoder().decode(await svg.arrayBuffer());
  assert.match(text, /<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="160" height="64"/);
  assert.ok(!/<script/i.test(text));
});

test("見本の動く画像を、種類と繰り返しのコマを持つ中身で返す（ログインは要らない）", async () => {
  const webp = await get("/v1/demo/images/confetti.webp");
  assert.equal(webp.status, 200);
  assert.equal(webp.headers.get("Content-Type"), "image/webp");
  assert.equal(webp.headers.get("Cache-Control"), `public, max-age=${DEMO_MAX_AGE}`);
  assert.equal(webp.headers.get("Access-Control-Allow-Origin"), "*");
  const webpBytes = new Uint8Array(await webp.arrayBuffer());
  const ascii = (bytes: Uint8Array, from: number, length: number) => String.fromCharCode(...bytes.slice(from, from + length));
  // RIFF....WEBP の箱の中に、動く画像の印（ANIM・ANMF）がある
  assert.equal(ascii(webpBytes, 0, 4), "RIFF");
  assert.equal(ascii(webpBytes, 8, 4), "WEBP");
  const webpText = ascii(webpBytes, 0, webpBytes.length);
  assert.ok(webpText.includes("ANIM") && webpText.includes("ANMF"), "動く WebP");

  const gif = await get("/v1/demo/images/confetti.gif");
  assert.equal(gif.status, 200);
  assert.equal(gif.headers.get("Content-Type"), "image/gif");
  const gifBytes = new Uint8Array(await gif.arrayBuffer());
  assert.equal(ascii(gifBytes, 0, 6), "GIF89a");
  assert.ok(ascii(gifBytes, 0, gifBytes.length).includes("NETSCAPE2.0"), "繰り返す GIF");

  const head = await get("/v1/demo/images/confetti.gif", "HEAD");
  assert.equal(head.status, 200);
  assert.equal(head.headers.get("Content-Type"), "image/gif");
});

test("無い画像・名前の形が違う画像は 404", async () => {
  for (const path of [
    "/v1/demo/images",
    "/v1/demo/images/",
    "/v1/demo/images/unknown.webp",
    "/v1/demo/images/confetti.webp/extra",
    "/v1/demo/images/CONFETTI.WEBP",
    "/v1/demo/images/..%2Fcafe.json",
    "/v1/demo/images/toString",
    "/v1/demo/images/__proto__",
    "/v1/demo/images/%E7%B4%99%E5%90%B9%E9%9B%AA.webp",
  ]) {
    const response = await get(path);
    assert.equal(response.status, 404, path);
    assert.equal(response.headers.get("Content-Type"), "application/json; charset=utf-8", path);
  }
  assert.equal((await get("/v1/demo/images/confetti.webp", "POST")).status, 405);
});

test("見本の動画を返し、Range で一部だけも返す（AVPlayer は Range で読む）", async () => {
  const range = (path: string, header: string, method = "GET") =>
    api(new Request(`https://hosting.example${path}`, { method, headers: { Range: header } }));
  const whole = await get("/v1/demo/videos/ripple.mp4");
  assert.equal(whole.status, 200);
  assert.equal(whole.headers.get("Content-Type"), "video/mp4");
  assert.equal(whole.headers.get("Accept-Ranges"), "bytes");
  assert.equal(whole.headers.get("Access-Control-Allow-Origin"), "*");
  const bytes = new Uint8Array(await whole.arrayBuffer());
  const size = bytes.length;
  assert.equal(whole.headers.get("Content-Length"), String(size));
  // MP4 の最初の箱は ftyp
  assert.equal(String.fromCharCode(...bytes.slice(4, 8)), "ftyp");

  const first = await range("/v1/demo/videos/ripple.mp4", "bytes=0-1");
  assert.equal(first.status, 206);
  assert.equal(first.headers.get("Content-Range"), `bytes 0-1/${size}`);
  assert.deepEqual(new Uint8Array(await first.arrayBuffer()), bytes.slice(0, 2));

  const tail = await range("/v1/demo/videos/ripple.mp4", "bytes=-10");
  assert.equal(tail.status, 206);
  assert.equal(tail.headers.get("Content-Range"), `bytes ${size - 10}-${size - 1}/${size}`);
  assert.deepEqual(new Uint8Array(await tail.arrayBuffer()), bytes.slice(size - 10));

  // 終わりが大きさを越えれば最後まで。始めだけなら最後まで。
  const over = await range("/v1/demo/videos/ripple.mp4", `bytes=${size - 3}-${size + 100}`);
  assert.equal(over.headers.get("Content-Range"), `bytes ${size - 3}-${size - 1}/${size}`);
  const open = await range("/v1/demo/videos/ripple.mp4", `bytes=${size - 1}-`);
  assert.equal(open.status, 206);
  assert.equal((await open.arrayBuffer()).byteLength, 1);

  // 始めが大きさちょうど・末尾の長さ 0 は 416。読めない形・範囲が 2 つは全体を 200 で返す。
  for (const header of [`bytes=${size}-`, "bytes=-0"]) {
    const response = await range("/v1/demo/videos/ripple.mp4", header);
    assert.equal(response.status, 416, header);
    assert.equal(response.headers.get("Content-Range"), `bytes */${size}`, header);
  }
  for (const header of ["bytes=0-1,4-5", "items=0-1", "bytes=-", "bytes=5-2", "bytes=0x0-1", "bytes=1e2-"]) {
    assert.equal((await range("/v1/demo/videos/ripple.mp4", header)).status, 200, header);
  }
  const head = await range("/v1/demo/videos/ripple.mp4", "bytes=0-1", "HEAD");
  assert.equal(head.status, 206);
  assert.equal((await head.arrayBuffer()).byteLength, 0);

  // 再生前に出す最初のコマの画像は画像の経路で返す（動画は画像の経路では返さない）。
  const poster = await get("/v1/demo/images/ripple.jpg");
  assert.equal(poster.status, 200);
  assert.equal(poster.headers.get("Content-Type"), "image/jpeg");
  assert.equal((await get("/v1/demo/images/ripple.mp4")).status, 404);
  assert.equal((await get("/v1/demo/videos/ripple.jpg")).status, 404);
});

test("無い動画・名前の形が違う動画は 404", async () => {
  for (const path of ["/v1/demo/videos", "/v1/demo/videos/", "/v1/demo/videos/unknown.mp4", "/v1/demo/videos/ripple.mp4/extra", "/v1/demo/videos/RIPPLE.MP4", "/v1/demo/videos/toString", "/v1/demo/videos/__proto__", "/v1/demo/videos/..%2Fcafe.json"]) {
    assert.equal((await get(path)).status, 404, path);
  }
  assert.equal((await get("/v1/demo/videos/ripple.mp4", "POST")).status, 405);
});
