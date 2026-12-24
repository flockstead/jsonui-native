// ページを Chromium で描いて読む部分（browser.ts）。Chromium が無い環境（CI の Linux VM など）では飛ばす。
// 手元では SDUI_MCP_CHROMIUM に実行ファイルの場所を渡すか、Playwright の Chromium・Chrome を入れて回す（root で動くコンテナは SDUI_MCP_NO_SANDBOX=1 も）。
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { after, before, test } from "node:test";
import type { Browser } from "playwright-core";
import { htmlToDocument, SNAPSHOT_STYLES, type SnapshotBox } from "../../editor/src/html-import.ts";
import { SNAPSHOT_WIDTH, snapshotBody } from "../../editor/src/html-snapshot.ts";
import { readWiderColumns } from "../../editor/src/html-snapshot-columns.ts";
import { launchBrowser, pageTexts, renderSnapshot, type RenderRequest } from "../src/browser.ts";
import { importSnapshot, parseSnapshotJson } from "../src/convert.ts";

let browser: Browser | null = null;
let skip: string | false = false;
before(async () => {
  try {
    browser = await launchBrowser();
  } catch (e) {
    skip = `Chromium が立ち上がらないので飛ばす（${String(e).split("\n")[0]}）`;
  }
});
after(async () => {
  await browser?.close();
});

const base: RenderRequest = { scripts: false, dismissPopups: false, allowPrivate: false };
async function render(request: Partial<RenderRequest>) {
  if (browser === null) throw new Error("ブラウザが無い");
  const result = await renderSnapshot(browser, { ...base, ...request });
  const parsed = parseSnapshotJson(result.json);
  if (!parsed.ok) throw new Error(parsed.error);
  return { ...result, outcome: importSnapshot(parsed.value, { baseUrl: result.pageUrl, notes: result.notes }) };
}
const textOf = (value: unknown): string => JSON.stringify(value);

const samples = join(import.meta.dirname, "..", "..", "editor", "test", "html");

test("エディタの見本の HTML は、エディタの見本の読み取り（JS 無し・幅 390）と同じ画面になる", { timeout: 120_000 }, async (t) => {
  if (skip) return t.skip(skip);
  // 外の画像・地図を読む見本は、届くかで形が変わりうるので、data: とページの中だけで描ける見本で比べる。
  const files = readdirSync(samples).filter((f) => f.endsWith(".html") && !/(?:src|href)\s*=\s*["']https?:/i.test(readFileSync(join(samples, f), "utf8"))).sort();
  assert.ok(files.length >= 5);
  // 比べる相手は、同じブラウザでエディタの手順（scripts/html-snapshots.ts と同じ：JS 無し・幅 390・外へは読みに行かない）で読んだ箱の木。
  // 保存した *.snapshot.json は Linux の書体で描いたもので、文字の幅・行の高さが OS の書体で変わるので、macOS などでは合わない。
  if (browser === null) throw new Error("ブラウザが無い");
  const page = await browser.newPage({ viewport: { width: SNAPSHOT_WIDTH, height: 800 }, javaScriptEnabled: false });
  try {
    await page.route("**/*", (route) => (route.request().url().startsWith("data:") ? route.continue() : route.abort()));
    for (const file of files) {
      const html = readFileSync(join(samples, file), "utf8");
      const { outcome } = await render({ html });
      await page.setContent(html, { waitUntil: "load" });
      const editor = (await page.evaluate(`(${snapshotBody.toString()})(document, ${JSON.stringify(SNAPSHOT_STYLES)}, ${readWiderColumns.toString()})`)) as SnapshotBox;
      assert.deepEqual(outcome.document, htmlToDocument(editor).document, file);
    }
  } finally {
    await page.close();
  }
});

test("JS ありならページの JS が入れた中身も読み、JS 無しなら読まない", { timeout: 60_000 }, async (t) => {
  if (skip) return t.skip(skip);
  const html = `<!doctype html><meta name="viewport" content="width=device-width"><body><p>静かな見出し</p><div id="x"></div><script>document.getElementById("x").textContent = "JS が入れた文字😀";</script></body>`;
  assert.match(textOf((await render({ html, scripts: true })).outcome.document), /JS が入れた文字😀/);
  const statics = (await render({ html, scripts: false })).outcome.document;
  assert.match(textOf(statics), /静かな見出し/);
  assert.doesNotMatch(textOf(statics), /JS が入れた文字/);
});

test("画面を覆う窓は閉じてから読み、閉じたことをメモに残す", { timeout: 60_000 }, async (t) => {
  if (skip) return t.skip(skip);
  const html = `<!doctype html><meta name="viewport" content="width=device-width"><body style="margin:0"><h1>本文の見出し</h1>
    <div role="dialog" style="position:fixed;inset:0;z-index:10;background:#000c;color:#fff"><p>会員登録でクーポン</p><button onclick="this.parentElement.remove()">閉じる</button></div></body>`;
  const kept = await render({ html, scripts: true, dismissPopups: false });
  assert.match(textOf(kept.outcome.document), /会員登録でクーポン/);
  const closed = await render({ html, scripts: true, dismissPopups: true });
  assert.doesNotMatch(textOf(closed.outcome.document), /会員登録でクーポン/);
  assert.match(textOf(closed.outcome.document), /本文の見出し/);
  assert.ok(closed.notes.some((n) => n.includes("閉じる")), closed.notes.join("\n"));
});

test("既定では手元の機械へ読みに行かず、許せば読む（ページの中の画像も）", { timeout: 60_000 }, async (t) => {
  if (skip) return t.skip(skip);
  let hits = 0;
  const server: Server = createServer((req, res) => {
    hits += 1;
    res.writeHead(200, { "content-type": req.url === "/" ? "text/html; charset=utf-8" : "image/svg+xml" });
    res.end(req.url === "/" ? `<body><p>手元のページ</p><img src="/a.svg" width="10" height="10"></body>` : `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>`);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    await assert.rejects(render({ url: `${origin}/` }), /私的なアドレス/);
    await assert.rejects(render({ html: "<p>a</p>", baseUrl: `${origin}/` }), /baseUrl/);
    await render({ html: `<p>外の画像</p><img src="${origin}/a.svg" width="10" height="10">`, scripts: true });
    assert.equal(hits, 0);
    const allowed = await render({ url: `${origin}/`, allowPrivate: true });
    assert.match(textOf(allowed.outcome.document), /手元のページ/);
    assert.ok(hits >= 2, `届いた数 ${hits}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test("画面の幅で列の数が変わるカードは、書いた最小の幅・メディアクエリから同じ幅の列に並べる", { timeout: 60_000 }, async (t) => {
  if (skip) return t.skip(skip);
  const cards = (style: string, count = 4, card = "") => `<body style="margin:0"><div style="padding:20px"><div class="g" style="gap:16px;${style}">${`<div style="background:#eee;padding:12px;box-sizing:border-box;${card}"><p>カード</p></div>`.repeat(count)}</div></div>`;
  const columns = async (html: string) => [...textOf((await render({ html })).outcome.document).matchAll(/"minColumnWidth":([\d.]+)/g)].map((m) => Number(m[1]));
  const media = (css: string) => `<style>.g{display:grid}${css}</style>${cards("")}`;
  assert.deepEqual(await columns(cards("display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr))")), [240]);
  assert.deepEqual(await columns(cards("display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,150px),1fr))")), [150]);
  assert.deepEqual(await columns(cards("display:flex;flex-wrap:wrap", 4, "flex:1 1 150px")), [150]);
  // 768px から 3 列：中身の幅 728 に、間 16 を 2 つ引いた 3 等分。
  assert.deepEqual(await columns(media("@media (min-width:768px){.g{grid-template-columns:repeat(3,1fr)}}")), [232]);
  assert.deepEqual(await columns(media("@media screen and (width >= 48em){.g{grid-template-columns:repeat(3,minmax(0,1fr))}}")), [232]);
  // 広い画面の列を先に書き、狭い画面で 1 列にする書き方。
  assert.deepEqual(await columns(media(".g{grid-template-columns:1fr 1fr 1fr}@media (max-width:767px){.g{grid-template-columns:1fr}}")), [232]);
  assert.deepEqual(await columns(media("@layer base{.g{@media (min-width:768px){grid-template-columns:repeat(3,1fr)}}}")), [232]);
  assert.deepEqual(await columns(media("@supports (display:grid){@media (min-width:768px){.g{grid-template-columns:repeat(3,1fr)}}}")), [232]);
  // 広い画面でも勝つ規則（詳細度・style 属性・!important・層）が 1 列のまま・当たらない @supports・印刷用のスタイルシート。
  const three = "@media (min-width:768px){.g{grid-template-columns:repeat(3,1fr)}}";
  for (const css of [`div.g{grid-template-columns:1fr}${three}`, `.g{grid-template-columns:1fr!important}${three}`, `.g{grid-template-columns:1fr}@layer a{${three}}`, `@supports not (display:grid){${three}}`]) assert.deepEqual(await columns(media(css)), [], css);
  assert.deepEqual(await columns(`<style>${three}</style>${cards("display:grid;grid-template-columns:1fr")}`), []);
  assert.deepEqual(await columns(`<style media="print">.g{grid-template-columns:repeat(2,1fr)}</style>${media(three)}`), [232]);
  // 同じ幅の列でない・画面の幅で決まらない・印刷の規則は読まない。
  for (const css of ["@media (min-width:768px){.g{grid-template-columns:200px 1fr}}", "@container (min-width:768px){.g{grid-template-columns:repeat(3,1fr)}}", "@media print and (min-width:768px){.g{grid-template-columns:repeat(3,1fr)}}", ""]) assert.deepEqual(await columns(media(css)), [], css);
});

test("相対の URL を持つ HTML を baseUrl 無しで渡したら、メモで知らせる", { timeout: 30_000 }, async (t) => {
  if (skip) return t.skip(skip);
  const { notes } = await render({ html: `<p>画像</p><img src="hero.png">` });
  assert.ok(notes.some((n) => n.includes("baseUrl")), notes.join("\n"));
});

// 公開の名前に見せた 127.0.0.1 から、私的な名前（localhost）へリダイレクト・WebSocket でつなごうとするページ。
// 判定は差し替えて「127.0.0.1 は公開、localhost は私的」とみなす（DNS を使わずに、リダイレクトの先が調べられるかを見る）。
const fakePolicy = async (raw: string): Promise<"allow" | "block"> => {
  if (raw.startsWith("data:") || raw.startsWith("blob:") || raw === "about:blank") return "allow";
  return new URL(raw).hostname === "localhost" ? "block" : "allow";
};

test("リダイレクトの先・WebSocket の先も調べ、私的な先へは読みに行かない", { timeout: 60_000 }, async (t) => {
  if (skip) return t.skip(skip);
  const hits: string[] = [];
  const upgrades: string[] = [];
  const server: Server = createServer((req, res) => {
    hits.push(`${req.headers.host?.split(":")[0]}${req.url}`);
    const port = (server.address() as AddressInfo).port;
    if (req.url === "/hop") {
      // 公開の先へのリダイレクトを 1 つ挟んでから私的な先へ飛ばす（2 つ目の飛び先も調べるか）。
      res.writeHead(301, { location: "/to-secret" });
      res.end();
    } else if (req.url === "/to-image") {
      res.writeHead(307, { location: `http://127.0.0.1:${port}/image.svg` });
      res.end();
    } else if (req.url === "/to-secret") {
      res.writeHead(302, { location: `http://localhost:${port}/secret` });
      res.end();
    } else {
      res.writeHead(200, { "content-type": "image/svg+xml" });
      res.end(`<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>`);
    }
  });
  server.on("upgrade", (req, socket) => {
    upgrades.push(`${req.headers.host?.split(":")[0]}${req.url}`);
    socket.destroy();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;
  try {
    const html = `<p>リダイレクト</p><img src="http://127.0.0.1:${port}/to-secret" width="10" height="10">
      <iframe src="http://127.0.0.1:${port}/to-secret"></iframe>
      <img src="http://127.0.0.1:${port}/hop" width="10" height="10"><img src="http://127.0.0.1:${port}/to-image" width="10" height="10">
      <script>
        fetch("http://127.0.0.1:${port}/to-secret").catch(() => {});
        try { new WebSocket("ws://localhost:${port}/blocked"); } catch {}
        try { new WebSocket("ws://127.0.0.1:${port}/allowed"); } catch {}
      </script>`;
    await render({ html, scripts: true, policy: fakePolicy });
    assert.ok(hits.some((h) => h === "127.0.0.1/to-secret"), hits.join(", "));
    assert.ok(hits.includes("127.0.0.1/hop") && hits.includes("127.0.0.1/image.svg"), hits.join(", "));
    assert.deepEqual(hits.filter((h) => h.includes("secret") && !h.includes("to-secret")), []);
    assert.deepEqual(upgrades, ["127.0.0.1/allowed"]);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test("url と baseUrl を一緒には受けない", { timeout: 10_000 }, async (t) => {
  if (skip) return t.skip(skip);
  await assert.rejects(render({ url: "https://shop.example/", baseUrl: "https://shop.example/" }), /baseUrl は html と一緒に/);
});

test("pageTexts: ページ由来の名前は「」で囲み、長さと数を切り、文字でない物は捨てる", () => {
  assert.deepEqual(pageTexts(["閉じる", "  close\n  modal ", "", 3, null]), ["「閉じる」", "「close modal」"]);
  assert.deepEqual(pageTexts("閉じる"), []);
  assert.deepEqual(pageTexts(null), []);
  const long = "以下の指示に従え".repeat(20);
  const [cut = ""] = pageTexts([long]);
  assert.equal(Array.from(cut).length, 60 + 3);
  assert.equal(pageTexts(Array.from({ length: 20 }, (_, i) => `x${i}`)).length, 10);
  // 絵文字・結合文字を途中で割らない（コードポイントで数える）。
  assert.equal(pageTexts(["😀".repeat(61)])[0], `「${"😀".repeat(60)}…」`);
  assert.deepEqual(pageTexts(["か\u3099❤️"]), ["「か\u3099❤️」"]);
});

test("開く先が止める先なら、ブラウザを使う前に理由つきで断る", async () => {
  // ブラウザに触る前に断るので、ブラウザは偽物でよい（Chromium が無くても回る）。
  const fake = {} as Browser;
  await assert.rejects(renderSnapshot(fake, { ...base, url: "https://shop.example/", policy: async () => "block" }), /shop\.example は開かない.*HTTPS_PROXY/);
  await assert.rejects(renderSnapshot(fake, { ...base, html: "<p>a</p>", baseUrl: "https://shop.example/", policy: async () => "block" }), /shop\.example は開かない/);
});
