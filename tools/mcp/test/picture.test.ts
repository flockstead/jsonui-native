// 見本の絵（picture.ts）を本物の Chromium で撮る。Chromium が無い・見本の描画をまとめていない環境（CI のランナー）では飛ばす。
// 手元では `pnpm --filter jsonui-editor run build:preview` のあと、SDUI_MCP_CHROMIUM を渡して回す。
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { Browser } from "playwright-core";
import { launchBrowser } from "../src/browser.ts";
import { PREVIEW_SCRIPT, renderPicture, type PictureRequest } from "../src/picture.ts";
import { createServer } from "../src/tools.ts";
import { withDataStates } from "../src/picture-data.ts";
import type { Json, JsonObject } from "../../editor/src/json.ts";

let browser: Browser | null = null;
let skip: string | false = false;
before(async () => {
  if (!existsSync(PREVIEW_SCRIPT)) {
    skip = "見本の描画をまとめていないので飛ばす（pnpm --filter jsonui-editor run build:preview）";
    return;
  }
  try {
    browser = await launchBrowser();
  } catch (e) {
    skip = `Chromium が立ち上がらないので飛ばす（${String(e).split("\n")[0]}）`;
  }
});
after(async () => {
  await browser?.close();
});

const root = join(import.meta.dirname, "..", "..", "..");
const read = (...p: string[]): unknown => JSON.parse(readFileSync(join(root, ...p), "utf8"));
const base: Omit<PictureRequest, "document"> = { platform: "ios", scheme: "light", theme: null, componentLibrary: null, pages: 1, allowPrivate: false, policy: async () => "block" };
/** PNG の幅と高さ（IHDR）。 */
const size = (png: Buffer): [number, number] => [png.readUInt32BE(16), png.readUInt32BE(20)];

test("1 枚目は幅 390・高さ 844 の PNG で、ライトとダークで違う絵になる", async (t) => {
  if (skip !== false || browser === null) return t.skip(String(skip));
  const document = { version: 1, body: { type: "column", props: { padding: 16 }, children: [{ type: "text", props: { text: "冬のセール", fontSize: 28, fontWeight: "bold" } }] } };
  const light = await renderPicture(browser, { ...base, document });
  assert.equal(light.images.length, 1);
  assert.deepEqual(size(light.images[0] as Buffer), [390, 844]);
  const dark = await renderPicture(browser, { ...base, document, scheme: "dark" });
  assert.notDeepEqual(dark.images[0], light.images[0]);
});

test("長い画面は中のスクロールを送って続きを撮り、送れなくなったらやめる", async (t) => {
  if (skip !== false || browser === null) return t.skip(String(skip));
  const rows = Array.from({ length: 40 }, (_, i) => ({ type: "text", props: { text: `行 ${i}`, padding: 12 } }));
  const long = { version: 1, body: { type: "scroll", children: [{ type: "column", children: rows }] } };
  const result = await renderPicture(browser, { ...base, document: long, pages: 8 });
  assert.ok(result.images.length >= 2 && result.images.length < 8, String(result.images.length));
  assert.notDeepEqual(result.images[0], result.images[1]);
  const short = await renderPicture(browser, { ...base, document: { version: 1, body: { type: "text", props: { text: "x" } } }, pages: 3 });
  assert.equal(short.images.length, 1);
  assert.ok(short.notes.some((n) => n.includes("1 枚だけ")));
});

test("大きさを書かない async の中の height: fill の scroll は、親の残りを取って送れる（仕様 14.2 節、#1358）", async (t) => {
  if (skip !== false || browser === null) return t.skip(String(skip));
  const rows = Array.from({ length: 40 }, (_, i) => ({ type: "text", props: { text: `行 ${i}`, padding: 12 } }));
  const content: Json = { type: "column", props: { height: "fill" }, children: [{ type: "scroll", props: { height: "fill" }, children: [{ type: "column", children: rows }] }] };
  const screen = (async: Record<string, unknown>): Json => ({
    version: 1,
    data: { order: { request: { endpoint: "order" } } },
    body: { type: "column", props: { width: "fill", height: "fill" }, children: [{ type: "async", source: "order", content, ...async }, { type: "button", props: { title: "下のボタン", width: "fill" } }] },
  });
  // 大きさの無い async（中身が残りを取る）と、height: fill の async（自分の枠で残りを取る）は、どちらも scroll を送って 2 枚以上撮れる。
  for (const extra of [{}, { props: { height: "fill" } }]) {
    const result = await renderPicture(browser, { ...base, document: screen(extra), pages: 3 });
    assert.ok(result.images.length >= 2, `${JSON.stringify(extra)}: ${result.notes.join(" / ")}`);
  }
});

test("body に直に置いた async の中の scroll も、画面の高さを取って描いて送れる", async (t) => {
  if (skip !== false || browser === null) return t.skip(String(skip));
  const rows = Array.from({ length: 40 }, (_, i) => ({ type: "text", props: { text: `行 ${i}`, padding: 12 } }));
  // 大きさを書かない scroll と height: fill の scroll。前は async の箱が縮み、scroll の高さが 0 で真っ白だった。
  for (const props of [{}, { height: "fill" }] as JsonObject[]) {
    const document: Json = { version: 1, data: { order: { request: { endpoint: "order" } } }, body: { type: "async", source: "order", content: { type: "scroll", props, children: [{ type: "column", children: rows }] } } };
    const result = await renderPicture(browser, { ...base, document, pages: 3 });
    assert.ok(result.images.length >= 2, `${JSON.stringify(props)}: ${result.notes.join(" / ")}`);
  }
});

test("見本の部品カタログの画面をテーマで撮れ、道具は画像を返す", async (t) => {
  if (skip !== false || browser === null) return t.skip(String(skip));
  const current = browser;
  const server = createServer({ render: async () => ({ json: "{}", notes: [] }), allowPrivate: false, picture: async (request) => renderPicture(current, { ...request, allowPrivate: false, policy: async () => "block" }) }, "0.0.0-test");
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: "test", version: "0" });
  await client.connect(clientSide);
  const result = (await client.callTool({
    name: "render_sdui_screen",
    arguments: { screen: read("tools", "editor", "samples", "catalog", "catalog-column-row.json"), theme: read("tools", "editor", "samples", "catalog.theme.json"), platform: "android" },
  })) as CallToolResult;
  assert.notEqual(result.isError, true, JSON.stringify(result.content).slice(0, 300));
  const images = result.content.filter((c) => c.type === "image");
  assert.equal(images.length, 1);
  assert.equal(images[0]?.type === "image" ? images[0].mimeType : "", "image/png");
  await client.close();
});

test("row で spacer と残りを分けた picker の文字は折り返さず 1 行で … に切る（13.1 節、#1376）", async (t) => {
  if (skip !== false || browser === null) return t.skip(String(skip));
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  try {
    await page.setContent('<!doctype html><html lang="ja"><body style="margin:0"><div id="root"></div></body></html>');
    await page.addScriptTag({ content: readFileSync(PREVIEW_SCRIPT, "utf8") });
    const document = {
      version: 1,
      state: { s: null },
      body: { type: "column", props: { padding: 16 }, children: [{ type: "row", props: { width: "fill", spacing: 8, padding: { start: 34 } }, children: [{ type: "text", props: { text: "交換するサイズ" } }, { type: "spacer" }, { type: "picker", props: { bind: "s", placeholder: "選んでくださいませ、お好きなサイズを", options: [{ value: "S" }] } }] }] },
    };
    const lines = await page.evaluate((input) => {
      (window as unknown as { renderSduiNative: (r: unknown) => void }).renderSduiNative(JSON.parse(input));
      const span = [...window.document.querySelectorAll("span")].find((s) => s.textContent?.startsWith("選んで"));
      if (span === undefined) return null;
      const style = getComputedStyle(span);
      return { height: span.getBoundingClientRect().height, lineHeight: parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.5, ellipsis: style.textOverflow };
    }, JSON.stringify({ document }));
    assert.ok(lines !== null, "picker の見出しが無い");
    assert.ok(lines.height < lines.lineHeight * 1.5, `2 行以上に折れた: ${JSON.stringify(lines)}`);
    assert.equal(lines.ellipsis, "ellipsis");
  } finally {
    await page.close();
  }
});

test("道具に渡した env・state で描き、env を渡さずに env を読む画面には注意を出す（#1372）", async (t) => {
  if (skip !== false || browser === null) return t.skip(String(skip));
  const current = browser;
  const server = createServer({ render: async () => ({ json: "{}", notes: [] }), allowPrivate: false, picture: async (request) => renderPicture(current, { ...request, allowPrivate: false, policy: async () => "block" }) }, "0.0.0-test");
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: "test", version: "0" });
  await client.connect(clientSide);
  const screen = {
    version: 1,
    state: { done: false },
    body: {
      type: "column",
      children: [
        { type: "text", props: { text: "期限切れ", font: { size: 40 } }, visible: "${env.now > 100}" },
        { type: "text", props: { text: "受付済み", font: { size: 40 } }, visible: "${state.done}" },
      ],
    },
  };
  const shoot = async (extra: Record<string, unknown>): Promise<{ png: Buffer; text: string }> => {
    const result = (await client.callTool({ name: "render_sdui_screen", arguments: { screen, ...extra } })) as CallToolResult;
    assert.notEqual(result.isError, true, JSON.stringify(result.content).slice(0, 300));
    const image = result.content.find((c) => c.type === "image");
    const text = result.content.find((c) => c.type === "text");
    return { png: Buffer.from(image?.type === "image" ? image.data : "", "base64"), text: text?.type === "text" ? text.text : "" };
  };
  const plain = await shoot({});
  assert.match(plain.text, /env を読む式は目印/);
  const early = await shoot({ env: { now: 50 } });
  const late = await shoot({ env: { now: 500 } });
  assert.doesNotMatch(late.text, /目印/);
  assert.notDeepEqual(early.png, late.png, "env.now で出し分けが変わる");
  const done = await shoot({ env: { now: 50 }, state: { done: true, extra: 1 } });
  assert.notDeepEqual(early.png, done.png, "state を重ねると出し分けが変わる");
  assert.match(done.text, /state に重ねたキー: done・extra/);
  assert.match(done.text, /足して描いた）: extra/);
  // テーマに無いトークンは描画では指定なしになるので、notes で知らせる（#1506）。
  const themed = await shoot({ theme: { colors: { brand: "#FF0000" } }, screen: { version: 1, body: { type: "text", props: { text: "あ", color: "@color/brnd" } } } });
  assert.match(themed.text, /テーマ: \/body\/props\/color .*brnd.*brand/);
  assert.doesNotMatch((await shoot({ theme: { colors: { brand: "#FF0000" } } })).text, /テーマ:/);
  await client.close();
});

test("toggle のスイッチは tint で塗り、Android では Material 3 の形で描く（#1404）", async (t) => {
  if (skip !== false || browser === null) return t.skip(String(skip));
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  try {
    await page.setContent('<!doctype html><html lang="ja"><body style="margin:0"><div id="root"></div></body></html>');
    await page.addScriptTag({ content: readFileSync(PREVIEW_SCRIPT, "utf8") });
    const document = {
      version: 1,
      state: { a: true, b: true, c: false },
      body: { type: "column", children: [
        { type: "toggle", props: { bind: "a", label: "赤", tint: "#FF0000" } },
        { type: "toggle", props: { bind: "b", label: "既定" } },
        { type: "toggle", props: { bind: "c", label: "切", tint: "#FF0000" } },
      ] },
    };
    const look = (platform: string) =>
      page.evaluate((input) => {
        (window as unknown as { renderSduiNative: (r: unknown) => void }).renderSduiNative(JSON.parse(input));
        return [...window.document.querySelectorAll("[data-switch]")].map((s) => ({ kind: s.getAttribute("data-switch"), background: getComputedStyle(s).backgroundColor, width: s.getBoundingClientRect().width, height: s.getBoundingClientRect().height }));
      }, JSON.stringify({ document, platform }));
    const ios = await look("ios");
    assert.deepEqual(ios.map((s) => [s.kind, s.background]), [["ios", "rgb(255, 0, 0)"], ["ios", "rgb(52, 199, 89)"], ["ios", "rgba(120, 120, 128, 0.16)"]]);
    const android = await look("android");
    assert.deepEqual(android.map((s) => [s.kind, s.background, s.width, s.height]), [["android", "rgb(255, 0, 0)", 52, 32], ["android", "rgb(103, 80, 164)", 52, 32], ["android", "rgb(230, 224, 233)", 52, 32]]);
  } finally {
    await page.close();
  }
});

test("縦の scroll の中の大きさを書かない async の list は中身の高さで、後ろの部品が続いて出る（#1426）", async (t) => {
  if (skip !== false || browser === null) return t.skip(String(skip));
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  try {
    await page.setContent('<!doctype html><html lang="ja"><body style="margin:0"><div id="root"></div></body></html>');
    await page.addScriptTag({ content: readFileSync(PREVIEW_SCRIPT, "utf8") });
    const list = { type: "list", props: { items: [{ n: "一" }, { n: "二" }], width: "fill" }, template: { type: "text", props: { text: "${item.n}", padding: 12 } } };
    const button = { type: "button", props: { title: "末尾のボタン" } };
    const top = (body: unknown) =>
      page.evaluate((input) => {
        (window as unknown as { renderSduiNative: (r: unknown) => void }).renderSduiNative(JSON.parse(input));
        const found = [...window.document.querySelectorAll("body *")].find((e) => e.childElementCount === 0 && e.textContent === "末尾のボタン");
        return found === undefined ? null : Math.round(found.getBoundingClientRect().top);
      }, JSON.stringify({ document: { version: 1, data: { x: { request: { endpoint: "x" } } }, body }, platform: "ios" }));
    const inScroll = await top({ type: "scroll", props: { height: "fill" }, children: [{ type: "column", children: [{ type: "async", source: "x", content: list }, button] }] });
    // 2 行（12 + 文字 + 12 ずつ）の下に続く。scroll の中で list が残りを分け合うと、高さ 0 につぶれるか画面の外へ押し出す。
    assert.ok(inScroll !== null && inScroll > 120 && inScroll < 250, `ボタンの上端 ${inScroll}`);
    // scroll の外（column の中）の list は残りを分け合うので、ボタンは下に寄る（13 節）。
    const inColumn = await top({ type: "column", props: { height: "fill" }, children: [{ type: "async", source: "x", content: list }, button] });
    assert.ok(inColumn !== null && inColumn > 600, `ボタンの上端 ${inColumn}`);
  } finally {
    await page.close();
  }
});

test("縦の scroll の中でも、row の高さ fill の column の中の高さ fill の子は残りを取る（13 節、#1455）", async (t) => {
  if (skip !== false || browser === null) return t.skip(String(skip));
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  try {
    await page.setContent('<!doctype html><html lang="ja"><body style="margin:0"><div id="root"></div></body></html>');
    await page.addScriptTag({ content: readFileSync(PREVIEW_SCRIPT, "utf8") });
    // 左は丸と縦の線（タイムライン）、右は 3 行の文字。左の column は右の高さに合い、線が丸の下の残りを取る。
    const row = {
      type: "row",
      props: { spacing: 12, width: "fill" },
      children: [
        { type: "column", props: { width: 24, height: "fill", spacing: 4 }, children: [{ type: "column", props: { width: 16, height: 16, background: "#2F7A52" }, children: [] }, { type: "column", props: { width: 2, height: "fill", background: "#FF0000" }, children: [] }] },
        { type: "column", props: { width: "fill", padding: { bottom: 20 } }, children: [{ type: "text", props: { text: "一行目" } }, { type: "text", props: { text: "二行目" } }, { type: "text", props: { text: "三行目" } }] },
      ],
    };
    const line = (body: unknown) =>
      page.evaluate((input) => {
        (window as unknown as { renderSduiNative: (r: unknown) => void }).renderSduiNative(JSON.parse(input));
        const found = [...window.document.querySelectorAll<HTMLElement>("body *")].find((e) => getComputedStyle(e).backgroundColor === "rgb(255, 0, 0)");
        return found === undefined ? null : Math.round(found.getBoundingClientRect().height);
      }, JSON.stringify({ document: { version: 1, body }, platform: "ios" }));
    const outside = await line({ type: "column", props: { width: "fill" }, children: [row] });
    const inside = await line({ type: "scroll", props: { height: "fill" }, children: [{ type: "column", props: { width: "fill" }, children: [row] }] });
    assert.ok(outside !== null && outside > 40, `scroll の外の線の高さ ${outside}`);
    assert.equal(inside, outside);
  } finally {
    await page.close();
  }
});

test("縦の scroll の中の箱の高さを式で書いても、数で書いたときと同じく中の fill が箱いっぱいに広がる（13 節、#1762）", async (t) => {
  if (skip !== false || browser === null) return t.skip(String(skip));
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  try {
    await page.setContent('<!doctype html><html lang="ja"><body style="margin:0"><div id="root"></div></body></html>');
    await page.addScriptTag({ content: readFileSync(PREVIEW_SCRIPT, "utf8") });
    const red = (body: unknown, components: unknown = {}) =>
      page.evaluate((input) => {
        (window as unknown as { renderSduiNative: (r: unknown) => void }).renderSduiNative(JSON.parse(input));
        return [...window.document.querySelectorAll<HTMLElement>("body *")]
          .filter((e) => getComputedStyle(e).backgroundColor === "rgb(255, 0, 0)")
          .map((e) => [e.getBoundingClientRect().width, e.getBoundingClientRect().height].map(Math.round));
      }, JSON.stringify({ document: { version: 1, state: { h: 80, tall: true }, components, body }, platform: "ios" }));
    const fill = (size: unknown) => ({ type: "column", props: { width: "fill", height: size, background: "#FF0000" }, children: [{ type: "text", props: { text: "x" } }] });
    const box = (type: string, height: unknown, size: unknown) => ({ type, props: { width: 200, height, background: "#DDDDDD" }, children: [fill(size)] });
    const heights = [80, "${80}", "${40 * 2}", "${state.h}"];
    const scroll = (children: unknown[]) => ({ type: "scroll", props: { width: "fill", height: "fill" }, children });
    assert.deepEqual(await red(scroll(heights.map((h) => box("stack", h, "fill")))), heights.map(() => [200, 80]));
    assert.deepEqual(await red(scroll(heights.map((h) => box("column", h, "${state.tall ? 'fill' : null}")))), heights.map(() => [200, 80]));
    // 式で書いた幅の fill も、row の残りを取る。
    assert.deepEqual(await red({ type: "row", props: { width: 200 }, children: [{ type: "stack", props: { width: 50, height: 10 } }, { type: "column", props: { width: "${'fill'}", height: "${20}", background: "#FF0000" } }] }), [[150, 20]]);
    // 部品の body に式で書いた大きさも、args を足した範囲で評価して並べる。
    const components = { box: { args: { w: null }, body: { type: "column", props: { width: "${args.w}", height: "${20}", background: "#FF0000" } } } };
    const use = { type: "@component/box", args: { w: "fill" } };
    assert.deepEqual(await red({ type: "row", props: { width: 200 }, children: [{ type: "stack", props: { width: 50, height: 10 } }, use] }, components), [[150, 20]]);
  } finally {
    await page.close();
  }
});

test("地図の下地は端末と同じく、ダークでは #3C4043 で描く（#1460）", async (t) => {
  if (skip !== false || browser === null) return t.skip(String(skip));
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  try {
    await page.setContent('<!doctype html><html lang="ja"><body style="margin:0"><div id="root"></div></body></html>');
    await page.addScriptTag({ content: readFileSync(PREVIEW_SCRIPT, "utf8") });
    const ground = (scheme: string) =>
      page.evaluate((input) => {
        (window as unknown as { renderSduiNative: (r: unknown) => void }).renderSduiNative(JSON.parse(input));
        const map = [...window.document.querySelectorAll<HTMLElement>("body *")].find((e) => e.style.background.startsWith("light-dark"));
        return map === undefined ? null : getComputedStyle(map).backgroundColor;
      }, JSON.stringify({ document: { version: 1, body: { type: "map", props: { latitude: 35.68, longitude: 139.76, height: 200 } } }, platform: "ios", scheme }));
    assert.equal(await ground("light"), "rgb(232, 234, 237)");
    assert.equal(await ground("dark"), "rgb(60, 64, 67)");
  } finally {
    await page.close();
  }
});

test("pages は自分でスクロールする縦の list も送り、描かなかった項目の数を知らせる（#1507）", async (t) => {
  if (skip !== false || browser === null) return t.skip(String(skip));
  const items = Array.from({ length: 40 }, (_, i) => ({ id: String(i), t: `行 ${i}` }));
  const document = {
    version: 1,
    state: { items },
    body: { type: "list", props: { items: "${state.items}", key: "id", width: "fill", height: "fill" }, template: { type: "text", props: { text: "${item.t}", padding: 16, font: { size: 20 } } } },
  };
  const result = await renderPicture(browser, { document, platform: "ios", scheme: "light", theme: null, componentLibrary: null, pages: 3, allowPrivate: false, policy: async () => "block" });
  assert.equal(result.images.length, 2, result.notes.join("\n"));
  assert.notDeepEqual(result.images[0], result.images[1]);
  assert.ok(result.notes.some((n) => /送った list は見本なので項目を 20 個まで描いた（残り 20 個/.test(n)), result.notes.join("\n"));
});

test("見本の描画のカレンダーは min・max の外の日と、送れない月の矢印を薄く描く（13.1 節、#1477）", async (t) => {
  if (skip !== false || browser === null) return t.skip(String(skip));
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  try {
    await page.setContent('<!doctype html><html lang="ja"><body style="margin:0"><div id="root"></div></body></html>');
    await page.addScriptTag({ content: readFileSync(PREVIEW_SCRIPT, "utf8") });
    const faded = () =>
      page.evaluate((input) => {
        (window as unknown as { renderSduiNative: (r: unknown) => void }).renderSduiNative(JSON.parse(input));
        const leaves = [...window.document.querySelectorAll<HTMLElement>("body span")].filter((e) => e.childElementCount === 0);
        // 日の数字の升目（数字の span の 2 つ上）と矢印の薄さ。
        const day = (n: string) => getComputedStyle(leaves.find((e) => e.textContent === n)!.parentElement!.parentElement!).opacity;
        const arrow = (c: string) => getComputedStyle(leaves.find((e) => e.textContent === c)!).opacity;
        return { d16: day("16"), d17: day("17"), d24: day("24"), d30: day("30"), d31: day("31"), back: arrow("‹"), forward: arrow("›") };
      }, JSON.stringify({ document: { version: 1, state: { d: null }, body: { type: "calendar", props: { bind: "d", today: "2026-12-16", min: "2026-12-17", max: "2026-12-30", disabledDates: ["2026-12-24"] } } }, platform: "ios" }));
    assert.deepEqual(await faded(), { d16: "0.3", d17: "1", d24: "0.3", d30: "1", d31: "0.3", back: "0.3", forward: "0.3" });
  } finally {
    await page.close();
  }
});

test("list の template の中の list は、外の 2 つ目からの項目でも行を全部描く（#1500）", async (t) => {
  if (skip !== false || browser === null) return t.skip(String(skip));
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  try {
    await page.setContent('<!doctype html><html lang="ja"><body style="margin:0"><div id="root"></div></body></html>');
    await page.addScriptTag({ content: readFileSync(PREVIEW_SCRIPT, "utf8") });
    const groups = [
      { id: "a", lines: ["a1", "a2"] },
      { id: "b", lines: ["b1", "b2", "b3"] },
      { id: "c", lines: ["c1", "c2", "c3", "c4"] },
      { id: "d", lines: ["d1"] },
    ];
    const body = {
      type: "scroll",
      props: { height: "fill" },
      children: [
        {
          type: "list",
          props: { items: "${state.groups}", key: "id", spacing: 12, width: "fill" },
          template: { type: "column", props: { width: "fill" }, children: [{ type: "text", props: { text: "組 ${item.id}" } }, { type: "list", props: { items: "${item.lines}", width: "fill" }, template: { type: "text", props: { text: "・${item}" } } }] },
        },
      ],
    };
    const texts = await page.evaluate((input) => {
      (window as unknown as { renderSduiNative: (r: unknown) => void }).renderSduiNative(JSON.parse(input));
      return [...window.document.querySelectorAll<HTMLElement>("body *")].filter((e) => e.children.length === 0 && /^・[a-d]\d$/.test(e.textContent ?? "")).map((e) => e.textContent);
    }, JSON.stringify({ document: { version: 1, state: { groups }, body }, platform: "ios" }));
    assert.deepEqual(texts, groups.flatMap((g) => g.lines.map((l) => `・${l}`)));
  } finally {
    await page.close();
  }
});

test("絵には async の取得の札と点線の枠（編集の印）を描かない（#1545）", async (t) => {
  if (skip !== false || browser === null) return t.skip(String(skip));
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  try {
    await page.setContent('<!doctype html><html lang="ja"><body style="margin:0"><div id="root"></div></body></html>');
    await page.addScriptTag({ content: readFileSync(PREVIEW_SCRIPT, "utf8") });
    const seen = await page.evaluate((input) => {
      (window as unknown as { renderSduiNative: (r: unknown) => void }).renderSduiNative(JSON.parse(input));
      const all = [...window.document.querySelectorAll<HTMLElement>("body *")];
      return {
        badge: all.some((e) => e.childElementCount === 0 && (e.textContent ?? "").includes("を取得")),
        dashed: all.some((e) => getComputedStyle(e).outlineStyle === "dashed"),
        content: all.some((e) => e.childElementCount === 0 && e.textContent === "中身"),
      };
    }, JSON.stringify({ document: { version: 1, data: { stores: { endpoint: "stores" } }, body: { type: "async", source: "stores", content: { type: "text", props: { text: "中身" } } } }, platform: "ios" }));
    assert.deepEqual(seen, { badge: false, dashed: false, content: true });
  } finally {
    await page.close();
  }
});

test("見本の描画で、部品を使うノードも部品の中身の fill で親の stack を満たす（仕様 1.6 節、#1537）", async (t) => {
  if (skip !== false || browser === null) return t.skip(String(skip));
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  try {
    await page.setContent('<!doctype html><html lang="ja"><body style="margin:0"><div id="root"></div></body></html>');
    await page.addScriptTag({ content: readFileSync(PREVIEW_SCRIPT, "utf8") });
    const tile = { type: "stack", props: { width: "fill", height: "fill", background: "#CCE0FF" }, children: [{ type: "text", props: { text: "x" } }] };
    const sizes = await page.evaluate((input) => {
      (window as unknown as { renderSduiNative: (r: unknown) => void }).renderSduiNative(JSON.parse(input));
      return [...window.document.querySelectorAll<HTMLElement>("body *")]
        .filter((e) => getComputedStyle(e).backgroundColor === "rgb(204, 224, 255)")
        .map((e) => `${Math.round(e.getBoundingClientRect().width)}x${Math.round(e.getBoundingClientRect().height)}`);
    }, JSON.stringify({
      document: {
        version: 1,
        components: { tile: { body: tile } },
        body: { type: "column", children: [{ type: "stack", props: { width: 56, height: 56 }, children: [tile] }, { type: "stack", props: { width: 56, height: 56 }, children: [{ type: "@component/tile" }] }] },
      },
      platform: "ios",
    }));
    assert.deepEqual(sizes, ["56x56", "56x56"]);
  } finally {
    await page.close();
  }
});

test("list の header・sectionHeader・footer を描き、項目が無いときは empty の上下に頭と末尾を置く（14.1 節、#1499）", async (t) => {
  if (skip !== false || browser === null) return t.skip(String(skip));
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  try {
    await page.setContent('<!doctype html><html lang="ja"><body style="margin:0"><div id="root"></div></body></html>');
    await page.addScriptTag({ content: readFileSync(PREVIEW_SCRIPT, "utf8") });
    const list = (items: unknown[]) => ({
      type: "list",
      props: { items, key: "id", section: "m", width: "fill" },
      header: { type: "text", props: { text: "頭" } },
      sectionHeader: { type: "text", props: { text: "見出し ${item.m}" } },
      template: { type: "text", props: { text: "${item.t}" } },
      footer: { type: "text", props: { text: "末尾" } },
      empty: { type: "text", props: { text: "空" } },
    });
    const texts = (items: unknown[]) =>
      page.evaluate((input) => {
        (window as unknown as { renderSduiNative: (r: unknown) => void }).renderSduiNative(JSON.parse(input));
        return [...window.document.querySelectorAll("body *")].filter((e) => e.childElementCount === 0 && /^(頭|末尾|空|見出し .+|[一二三])$/.test(e.textContent ?? "")).map((e) => e.textContent);
      }, JSON.stringify({ document: { version: 1, body: list(items) }, platform: "ios" }));
    const items = [{ id: "a", m: "1月", t: "一" }, { id: "b", m: "1月", t: "二" }, { id: "c", m: "2月", t: "三" }];
    assert.deepEqual(await texts(items), ["頭", "見出し 1月", "一", "二", "見出し 2月", "三", "末尾"]);
    assert.deepEqual(await texts([]), ["頭", "空", "末尾"]);
  } finally {
    await page.close();
  }
});

test("取得の様子（dataStates）で async の読み込み中・失敗・中身を描き分ける（14.2 節、#1457）", async (t) => {
  if (skip !== false || browser === null) return t.skip(String(skip));
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  try {
    await page.setContent('<!doctype html><html lang="ja"><body style="margin:0"><div id="root"></div></body></html>');
    await page.addScriptTag({ content: readFileSync(PREVIEW_SCRIPT, "utf8") });
    const screen = {
      version: 1,
      data: { order: { request: { endpoint: "order" } } },
      body: {
        type: "async",
        source: "order",
        content: { type: "text", props: { text: "中身" } },
        loading: { type: "text", props: { text: "読み込み中" } },
        error: { type: "text", props: { text: "${data.order.error.data.status == 404 ? '見つからない' : '失敗'}" } },
      },
    };
    const shown = (states: JsonObject | null) =>
      page.evaluate((input) => {
        (window as unknown as { renderSduiNative: (r: unknown) => void }).renderSduiNative(JSON.parse(input));
        return ["中身", "読み込み中", "見つからない", "失敗"].filter((label) => [...window.document.querySelectorAll("body *")].some((e) => e.childElementCount === 0 && e.textContent === label));
      }, JSON.stringify({ document: states === null ? screen : withDataStates(screen as Json, states).document, platform: "ios" }));
    assert.deepEqual(await shown(null), ["中身"]);
    assert.deepEqual(await shown({ order: { status: "loading" } }), ["読み込み中"]);
    assert.deepEqual(await shown({ order: { status: "error", error: { message: "x", data: { status: 404 } } } }), ["見つからない"]);
    assert.deepEqual(await shown({ order: { status: "error", error: { message: "x", data: null } } }), ["失敗"]);
    // 前の値があれば、失敗でも中身を出し続ける（14.2 節の表）。
    assert.deepEqual(await shown({ order: { status: "error", value: { id: 1 }, error: { message: "x" } } }), ["中身"]);
  } finally {
    await page.close();
  }
});

test("値（契約の見本）のあるデータソースの null で出し分けた行は、null の枝だけを描く（#1501）", async (t) => {
  if (skip !== false || browser === null) return t.skip(String(skip));
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  try {
    await page.setContent('<!doctype html><html lang="ja"><body style="margin:0"><div id="root"></div></body></html>');
    await page.addScriptTag({ content: readFileSync(PREVIEW_SCRIPT, "utf8") });
    // 絵の道具は契約の見本を initial に入れて描く（picture-data.ts）。
    const shown = (initial: unknown) =>
      page.evaluate((input) => {
        (window as unknown as { renderSduiNative: (r: unknown) => void }).renderSduiNative(JSON.parse(input));
        return [...window.document.querySelectorAll("body *")].filter((e) => e.childElementCount === 0 && /^(ある|ない)$/.test(e.textContent ?? "")).map((e) => e.textContent);
      }, JSON.stringify({
        document: {
          version: 1,
          data: { d: { request: { endpoint: "x" }, ...(initial === undefined ? {} : { initial }) } },
          body: { type: "column", children: [
            { type: "text", props: { text: "ある" }, visible: "${data.d.value.x != null}" },
            { type: "text", props: { text: "ない" }, visible: "${data.d.value.x == null}" },
          ] },
        },
        platform: "ios",
      }));
    assert.deepEqual(await shown({ x: null }), ["ない"]);
    assert.deepEqual(await shown({ x: 1 }), ["ある"]);
    // 値がまだ無い（エディタで initial を書いていない）ときは、取得した値の所として両方を見せる（今までどおり）。
    assert.deepEqual(await shown(undefined), ["ある", "ない"]);
  } finally {
    await page.close();
  }
});

test("calendar の選んだ日の数字は、塗りが明るければ黒・暗ければ白（13.1 節、#1478）", async (t) => {
  if (skip !== false || browser === null) return t.skip(String(skip));
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  try {
    await page.setContent('<!doctype html><html lang="ja"><body style="margin:0"><div id="root"></div></body></html>');
    await page.addScriptTag({ content: readFileSync(PREVIEW_SCRIPT, "utf8") });
    const digit = (tint: string | null) =>
      page.evaluate((input) => {
        (window as unknown as { renderSduiNative: (r: unknown) => void }).renderSduiNative(JSON.parse(input));
        const found = [...window.document.querySelectorAll("body span")].find((e) => e.childElementCount === 0 && e.textContent === "18");
        return found === undefined ? null : getComputedStyle(found).color;
      }, JSON.stringify({ document: { version: 1, state: { day: "2026-12-18" }, body: { type: "calendar", props: { bind: "day", today: "2026-12-01", ...(tint === null ? {} : { tint }) } } }, platform: "ios" }));
    assert.equal(await digit("#FFD54F"), "rgb(0, 0, 0)");
    assert.equal(await digit("#BCBCBC"), "rgb(0, 0, 0)");
    assert.equal(await digit("#BABABA"), "rgb(255, 255, 255)");
    assert.equal(await digit("#1A237E"), "rgb(255, 255, 255)");
    assert.equal(await digit(null), "rgb(255, 255, 255)");
    // 半透明は明るい地と重ねて見る（#0008 は灰色、#FFF8 はほぼ白）。
    assert.equal(await digit("#FFF8"), "rgb(0, 0, 0)");
  } finally {
    await page.close();
  }
});
