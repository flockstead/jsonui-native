import assert from "node:assert/strict";
import { test } from "node:test";
import { appToOpen, CHANGED, docsFrom, outboundStep, embedConfig, embedSelection, readInbound, readPickReply, screensOf, SET } from "../src/embed.ts";

test("?embed=1 のときだけ埋め込み。親の origin は既定で同じ origin", () => {
  assert.equal(embedConfig("https://app.example.com/editor/"), null);
  assert.equal(embedConfig("https://app.example.com/editor/?embed=0"), null);
  assert.deepEqual(embedConfig("https://app.example.com/editor/?embed=1"), { parentOrigin: "https://app.example.com", look: "default", hosting: false, pick: new Set(), roles: { keep: new Set() } });
  assert.equal(embedConfig("読めない"), null);
});

test("look=admin のときだけ管理画面に寄せた見た目。知らない値・空は既定", () => {
  const look = (query: string) => embedConfig(`https://e.example.com/?embed=1${query}`)?.look;
  assert.equal(look("&look=admin"), "admin");
  assert.equal(look(""), "default");
  assert.equal(look("&look="), "default");
  assert.equal(look("&look=Admin"), "default");
  assert.equal(look("&look=dark"), "default");
  // 埋め込みでなければ見た目も読まない。
  assert.equal(embedConfig("https://e.example.com/?look=admin"), null);
});

test("親の origin は https か手元の http の origin だけ", () => {
  const at = (parent: string) => embedConfig(`https://e.example.com/?embed=1&parent=${encodeURIComponent(parent)}`);
  assert.deepEqual(at("https://admin.example.com"), { parentOrigin: "https://admin.example.com", look: "default", hosting: false, pick: new Set(), roles: { keep: new Set() } });
  assert.deepEqual(at("http://localhost:3000"), { parentOrigin: "http://localhost:3000", look: "default", hosting: false, pick: new Set(), roles: { keep: new Set() } });
  assert.deepEqual(at("http://127.0.0.1:8787"), { parentOrigin: "http://127.0.0.1:8787", look: "default", hosting: false, pick: new Set(), roles: { keep: new Set() } });
  assert.equal(at("http://admin.example.com"), null);
  assert.equal(at("https://admin.example.com/path"), null);
  assert.equal(at("javascript:alert(1)"), null);
  assert.equal(at(""), null);
});

test("親の origin から来た、形の合う知らせだけを読む", () => {
  const config = { parentOrigin: "https://admin.example.com", look: "default" as const, hosting: false, pick: new Set<never>(), roles: { keep: new Set<string>() } };
  const sale = { version: 1, body: { type: "text", props: { text: "冬のセール ❤️ が" } } };
  const top = { version: 1, body: { type: "text", props: { text: "トップ" } } };
  const at = (data: unknown, origin = "https://admin.example.com") => readInbound(config, origin, data);
  assert.deepEqual(at({ type: SET, screens: { sale, top }, focus: "sale" }), { type: SET, screens: { sale, top }, focus: "sale" });
  // 組に無い focus・文字でない focus は無いものとして読む。
  assert.deepEqual(at({ type: SET, screens: { sale }, focus: "nope" }), { type: SET, screens: { sale }, focus: null });
  assert.deepEqual(at({ type: SET, screens: { sale }, focus: 1 }), { type: SET, screens: { sale }, focus: null });
  assert.deepEqual(at({ type: SET, screens: {} }), { type: SET, screens: {}, focus: null });
  assert.equal(at({ type: SET, screens: { sale } }, "https://evil.example.com"), null);
  assert.equal(at({ type: SET, screens: { sale: "x" } }), null);
  assert.equal(at({ type: SET, screens: { sale: [1] } }), null);
  assert.equal(at({ type: SET, screens: { "": sale } }), null);
  assert.equal(at({ type: SET, screens: [sale] }), null);
  assert.equal(at({ type: SET, document: sale }), null);
  assert.equal(at({ type: CHANGED, screens: { sale } }), null);
  assert.equal(at(null), null);
  assert.equal(at("jsonui-editor:set"), null);
});

test("骨格は、無いキーなら今のまま（undefined）、形が合わなければ無し（null）", () => {
  const config = { parentOrigin: "https://admin.example.com", look: "default" as const, hosting: false, pick: new Set<never>(), roles: { keep: new Set<string>() } };
  const sale = { version: 1 };
  const app = { version: 1, initialTab: "home", tabs: [{ id: "home", label: "ホーム", icon: "home", route: "sale" }] };
  const at = (data: unknown) => readInbound(config, "https://admin.example.com", data);
  assert.deepEqual(at({ type: SET, screens: { sale }, app: { name: "main", document: app } })?.app, { name: "main", document: app });
  assert.equal(at({ type: SET, screens: { sale } })?.app, undefined);
  assert.equal(at({ type: SET, screens: { sale }, app: null })?.app, null);
  assert.equal(at({ type: SET, screens: { sale }, app: { name: "", document: app } })?.app, null);
  assert.equal(at({ type: SET, screens: { sale }, app: { name: "main", document: [app] } })?.app, null);
  assert.equal(at({ type: SET, screens: { sale }, app: app })?.app, null);
});

test("テーマは、無いキーなら今のまま（undefined）、object でなければ無し（null）、骨格とは別に読む", () => {
  const config = { parentOrigin: "https://admin.example.com", look: "default" as const, hosting: false, pick: new Set<never>(), roles: { keep: new Set<string>() } };
  const sale = { version: 1 };
  const theme = { appearance: "light", colors: { sale: "#D0021B", text: { light: "#111", dark: "#EEE" } } };
  const at = (data: unknown) => readInbound(config, "https://admin.example.com", data);
  assert.deepEqual(at({ type: SET, screens: { sale }, theme })?.theme, theme);
  assert.equal(at({ type: SET, screens: { sale }, theme })?.app, undefined);
  assert.equal(at({ type: SET, screens: { sale } })?.theme, undefined);
  assert.equal(at({ type: SET, screens: { sale }, theme: null })?.theme, null);
  assert.equal(at({ type: SET, screens: { sale }, theme: [theme] })?.theme, null);
  assert.equal(at({ type: SET, screens: { sale }, theme: "light" })?.theme, null);
  assert.deepEqual(at({ type: SET, screens: { sale }, theme: {} })?.theme, {});
  assert.equal(readInbound(config, "https://evil.example.com", { type: SET, screens: { sale }, theme }), null);
});

test("画面の組は受けた順のまま行き来する", () => {
  const screens = { "winter-sale": { version: 1 }, top: { version: 1, title: "トップ" } };
  const docs = docsFrom(screens);
  assert.deepEqual([...docs.keys()], ["winter-sale", "top"]);
  assert.deepEqual(screensOf(docs), screens);
  assert.equal(JSON.stringify(screensOf(docs)), JSON.stringify(screens));
});

test("選びは画面と部品のパスにする。線や何も選んでいないときは画面なし", () => {
  const path = [{ slot: "children", index: 0 }];
  const other = [{ slot: "children", index: 1 }];
  assert.deepEqual(embedSelection({ kind: "part", screen: "top", path, others: [other] }), { screen: "top", paths: [other, path] });
  assert.deepEqual(embedSelection({ kind: "screen", screen: "top" }), { screen: "top", paths: [] });
  assert.deepEqual(embedSelection({ kind: "edge", id: "e1" }), { screen: null, paths: [] });
  assert.deepEqual(embedSelection(null), { screen: null, paths: [] });
});

test("送るか：受けた値に戻す変更（A→B→A）も親へ送る（#1340）", () => {
  // 親から A を受け、まだ描かれていない間は送らない。描かれたら applying を外す。
  assert.deepEqual(outboundStep("old", "A", "A"), { send: false, shared: "A", applying: "A" });
  assert.deepEqual(outboundStep("A", "A", "A"), { send: false, shared: "A", applying: null });
  // 人の手で B に。送って、B を親とそろった値にする。
  const toB = outboundStep("B", "A", null);
  assert.deepEqual(toB, { send: true, shared: "B", applying: null });
  // A に戻す。親は B を持っているので送る。
  assert.deepEqual(outboundStep("A", toB.shared, null), { send: true, shared: "A", applying: null });
  // そろっている値と同じなら送らない。
  assert.deepEqual(outboundStep("B", "B", null), { send: false, shared: "B", applying: null });
});

test("親が持つ選び手（?pick=）を読み、知らない種類は捨てる", () => {
  assert.deepEqual(embedConfig("https://app.example.com/editor/?embed=1&pick=image,product,files,collection")?.pick, new Set(["image", "product", "collection"]));
  assert.deepEqual(embedConfig("https://app.example.com/editor/?embed=1")?.pick, new Set());
});

test("選び手の答えは親の origin からで、1 行の文字だけ受ける", () => {
  const config = embedConfig("https://app.example.com/editor/?embed=1&pick=product");
  assert.ok(config !== null);
  assert.deepEqual(readPickReply(config, "https://app.example.com", { type: "jsonui-editor:picked", id: 3, value: "winter-jacket" }), { id: 3, value: "winter-jacket" });
  assert.deepEqual(readPickReply(config, "https://app.example.com", { type: "jsonui-editor:picked", id: 3, value: null }), { id: 3, value: null });
  assert.deepEqual(readPickReply(config, "https://app.example.com", { type: "jsonui-editor:picked", id: 3, value: "a\nb" }), { id: 3, value: null });
  assert.deepEqual(readPickReply(config, "https://app.example.com", { type: "jsonui-editor:picked", id: 3, value: "x".repeat(2049) }), { id: 3, value: null });
  assert.equal(readPickReply(config, "https://evil.example.com", { type: "jsonui-editor:picked", id: 3, value: "a" }), null);
  assert.equal(readPickReply(config, "https://app.example.com", { type: "jsonui-editor:token", id: 3, value: "a" }), null);
});

test("?tz= の店の時間帯は、知っている名前だけ受ける", async () => {
  const { embedConfig, knownTimeZone } = await import("../src/embed.ts");
  assert.equal(embedConfig("https://app.example.com/editor/?embed=1&tz=Asia/Tokyo")?.timeZone, "Asia/Tokyo");
  assert.equal(Object.hasOwn(embedConfig("https://app.example.com/editor/?embed=1&tz=Nowhere/Land") ?? {}, "timeZone"), false);
  assert.equal(knownTimeZone("Nowhere/Land"), null);
  assert.equal(knownTimeZone(""), null);
  assert.equal(knownTimeZone(null), null);
});

test("翻訳の入口を親が持つ（translate=menu）・開いたらすぐ翻訳の画面（translate=open）。ほかの値は無いものとする", () => {
  assert.equal(embedConfig("https://app.example.com/editor/?embed=1&translate=menu")?.translate, "menu");
  assert.equal(embedConfig("https://app.example.com/editor/?embed=1&translate=open")?.translate, "open");
  assert.equal(Object.hasOwn(embedConfig("https://app.example.com/editor/?embed=1&translate=x") ?? {}, "translate"), false);
  assert.equal(Object.hasOwn(embedConfig("https://app.example.com/editor/?embed=1") ?? {}, "translate"), false);
});

test("?launch・?keep で、アプリが名前で使う画面を受ける（#1709）", () => {
  const roles = embedConfig("https://app.example.com/editor/?embed=1&launch=launch&failure=error&keep=home,product,,ほーむ,-x")?.roles;
  assert.equal(roles?.launch, "launch");
  assert.equal(roles?.failure, "error");
  assert.deepEqual(roles?.keep, new Set(["home", "product"]));
  // 画面の名前として読めない値は捨てる。
  assert.equal(Object.hasOwn(embedConfig("https://app.example.com/editor/?embed=1&launch=起動")?.roles ?? {}, "launch"), false);
  assert.equal(Object.hasOwn(embedConfig("https://app.example.com/editor/?embed=1&launch=")?.roles ?? {}, "launch"), false);
});

test("配信につないだ埋め込みは、アプリが 1 つだけならそれを開く（#1709 の起動画面の見え方）", () => {
  const hosted = embedConfig("https://e.example.com/?embed=1&hosting=1");
  const local = embedConfig("https://e.example.com/?embed=1");
  assert.equal(appToOpen(hosted, "none", null, ["main"]), "main");
  assert.equal(appToOpen(hosted, "none", null, []), null);
  assert.equal(appToOpen(hosted, "none", null, ["a", "b"]), null);
  assert.equal(appToOpen(hosted, "loading", null, ["main"]), null);
  assert.equal(appToOpen(hosted, "saved", "main", ["main"]), null);
  assert.equal(appToOpen(hosted, "loadFailed", null, ["main"]), null);
  assert.equal(appToOpen(local, "none", null, ["main"]), null);
  assert.equal(appToOpen(null, "none", null, ["main"]), null);
});
