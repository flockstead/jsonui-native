// MCP の道具（tools.ts）を、MCP の客から呼んで確かめる。ブラウザは偽物にして、渡す引数と結果の形を見る。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { RenderRequest, RenderResult } from "../src/browser.ts";
import { createServer, MAX_SCREENS, type ToolDeps } from "../src/tools.ts";

const snapshot = readFileSync(join(import.meta.dirname, "..", "..", "editor", "test", "html", "app.snapshot.json"), "utf8");

async function connect(render: ToolDeps["render"], allowPrivate = false): Promise<Client> {
  const server = createServer({ render, allowPrivate }, "0.0.0-test");
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: "test", version: "0" });
  await client.connect(clientSide);
  return client;
}

const call = async (client: Client, name: string, args: Record<string, unknown>): Promise<CallToolResult> => (await client.callTool({ name, arguments: args })) as CallToolResult;
const texts = (result: CallToolResult): string[] => result.content.map((c) => (c.type === "text" ? c.text : ""));

test("道具は 9 つで、どれも説明と入力の形を持つ", async () => {
  const client = await connect(async () => ({ json: snapshot, notes: [] }));
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map((t) => t.name).sort(), ["check_jsonui", "describe_jsonui", "html_to_jsonui", "jsonui_overview", "list_jsonui_examples", "read_jsonui_example", "read_jsonui_spec", "run_jsonui_screen_tests", "snapshot_to_jsonui"]);
  for (const tool of tools) {
    assert.ok((tool.description ?? "").length > 20, tool.name);
    assert.equal(tool.inputSchema.type, "object");
  }
  await client.close();
});

test("html_to_jsonui: 既定は JS あり・窓を閉じる。結果は要約と、画面・警告・検査・数・メモの JSON", async () => {
  const seen: RenderRequest[] = [];
  const client = await connect(async (request) => {
    seen.push(request);
    return { json: snapshot, pageUrl: "https://shop.example/lp", notes: ["窓・帯のボタンを押した: 閉じる"] } satisfies RenderResult;
  });
  const result = await call(client, "html_to_jsonui", { url: "https://shop.example/lp" });
  assert.notEqual(result.isError, true, texts(result).join("\n"));
  assert.deepEqual(seen, [{ url: "https://shop.example/lp", html: undefined, baseUrl: undefined, scripts: true, dismissPopups: true, allowPrivate: false }]);
  const [summary = "", body = "{}"] = texts(result);
  assert.match(summary, /部品 \d+ 個.*警告 \d+ 件.*スキーマの問題 0 件・公開の前の検査 0 件/);
  const outcome = JSON.parse(body) as { document: { version: number; body: { type: string } }; warnings: unknown[]; schemaProblems: unknown[]; stats: { boxes: number; nodes: Record<string, number> }; notes: string[] };
  assert.equal(outcome.document.version, 1);
  assert.ok((outcome.stats.nodes.scroll ?? 0) >= 1);
  assert.deepEqual(outcome.schemaProblems, []);
  assert.ok(outcome.stats.boxes > 1);
  assert.deepEqual(outcome.notes, ["窓・帯のボタンを押した: 閉じる"]);
  await client.close();
});

test("html_to_jsonui: JS・窓の扱いと、私的なアドレスの許しを描く側へ渡す", async () => {
  const seen: RenderRequest[] = [];
  const client = await connect(async (request) => {
    seen.push(request);
    return { json: snapshot, notes: [] };
  }, true);
  await call(client, "html_to_jsonui", { html: "<p>セール</p>", baseUrl: "https://shop.example/", scripts: false, dismissPopups: false });
  assert.deepEqual(seen, [{ url: undefined, html: "<p>セール</p>", baseUrl: "https://shop.example/", scripts: false, dismissPopups: false, allowPrivate: true }]);
  await client.close();
});

test("html_to_jsonui: url と html は片方だけ。両方・どちらも無いときは描かずに断る", async () => {
  let calls = 0;
  const client = await connect(async () => {
    calls += 1;
    return { json: snapshot, notes: [] };
  });
  for (const args of [{}, { url: "https://a.example", html: "<p>a</p>" }]) {
    const result = await call(client, "html_to_jsonui", args);
    assert.equal(result.isError, true);
    assert.match(texts(result)[0] ?? "", /どちらか 1 つ/);
  }
  assert.equal(calls, 0);
  await client.close();
});

test("html_to_jsonui: 描けなかった・使えない箱の木が返ったときは、理由を道具のエラーで返す", async () => {
  const thrower = await connect(async () => {
    throw new Error("手元の機械・私的なアドレス（127.0.0.1）は開かない");
  });
  const refused = await call(thrower, "html_to_jsonui", { url: "http://127.0.0.1/" });
  assert.equal(refused.isError, true);
  assert.match(texts(refused)[0] ?? "", /127\.0\.0\.1/);
  await thrower.close();
  const garbage = await connect(async () => ({ json: "{\"tag\":1}", notes: [] }));
  const bad = await call(garbage, "html_to_jsonui", { html: "<p>a</p>" });
  assert.equal(bad.isError, true);
  await garbage.close();
});

test("snapshot_to_jsonui: ブラウザを使わず、保存した箱の木から同じ形の結果を返す", async () => {
  let calls = 0;
  const client = await connect(async () => {
    calls += 1;
    return { json: snapshot, notes: [] };
  });
  const fromSnapshot = await call(client, "snapshot_to_jsonui", { snapshot });
  const fromHtml = await call(client, "html_to_jsonui", { html: "<p>a</p>" });
  assert.equal(calls, 1);
  const a = JSON.parse(texts(fromSnapshot)[1] ?? "{}") as { document: unknown };
  const b = JSON.parse(texts(fromHtml)[1] ?? "{}") as { document: unknown };
  assert.deepEqual(a.document, b.document);
  const broken = await call(client, "snapshot_to_jsonui", { snapshot: "{" });
  assert.equal(broken.isError, true);
  await client.close();
});

test("check_jsonui: テーマ（オブジェクトか見本の組の名前）を渡すと、テーマに無いトークンを知らせる（#1506）", async () => {
  const client = await connect(async () => ({ json: snapshot, notes: [] }));
  const screen = { version: 1, body: { type: "text", id: "t", props: { text: "+45 pt", color: "${state.x ? '@color/danger' : '@color/dangerr'}", background: "@color/background" } }, state: { x: true } };
  const issues = async (theme: unknown) => {
    const result = await call(client, "check_jsonui", { screens: { s: screen }, checkRoutes: false, ...(theme === undefined ? {} : { theme }) });
    assert.notEqual(result.isError, true, texts(result).join("\n"));
    return (JSON.parse(texts(result)[1] ?? "{}") as { checkIssues: { kind: string; path: string; message: string }[] }).checkIssues.filter((i) => i.kind === "theme");
  };
  // 渡さなければ見ない。
  assert.deepEqual(await issues(undefined), []);
  const own = await issues({ colors: { danger: { light: "#C8302B", dark: "#FF6B5E" } } });
  assert.deepEqual(own.map((i) => i.path), ["/body/props/color", "/body/props/background"]);
  assert.match(own[0]?.message ?? "", /dangerr.*danger/);
  // 見本の組の名前は tools/editor/samples/<名前>.theme.json を使う（background は在る）。
  assert.deepEqual((await issues("catalog")).map((i) => i.path), ["/body/props/color"]);
  // テーマの defaults が styles に無い名前を指すのも知らせる。
  assert.deepEqual((await issues({ colors: { danger: "#000", dangerr: "#000", background: "#fff" }, defaults: { text: "@style/nope" } })).map((i) => i.path), ["(テーマ)/defaults/text"]);
  assert.equal((await call(client, "check_jsonui", { screens: { s: screen }, theme: "no-such-set" })).isError, true);
  assert.equal((await call(client, "check_jsonui", { screens: { s: screen }, theme: "../secret" })).isError, true);
  await client.close();
});

test("check_jsonui: 画面の組を検査し、空・多すぎる組は断る", async () => {
  const client = await connect(async () => ({ json: snapshot, notes: [] }));
  const home = { version: 1, body: { type: "button", props: { title: "次へ" }, onTap: { type: "navigate", route: "next" } } };
  const result = await call(client, "check_jsonui", { screens: { home } });
  assert.notEqual(result.isError, true);
  assert.match(texts(result)[0] ?? "", /画面 1 個・スキーマの問題 0 件・公開の前の検査 1 件/);
  const body = JSON.parse(texts(result)[1] ?? "{}") as { checkIssues: { kind: string }[] };
  assert.deepEqual(body.checkIssues.map((i) => i.kind), ["route"]);
  const partial = await call(client, "check_jsonui", { screens: { home }, checkRoutes: false });
  assert.match(texts(partial)[0] ?? "", /公開の前の検査 0 件/);
  // otherScreens に並べた画面への遷移は在るものとして、開く所の params の検査は続ける（checkRoutes: false は止める）。
  const detail = { version: 1, body: { type: "text", props: { text: "${env.route.orderId}" } } };
  const opener = { version: 1, body: { type: "column", children: [{ type: "button", props: { title: "詳細" }, onTap: { type: "navigate", route: "detail", params: { id: 1 } } }, home.body] } };
  const kinds = async (extra: Record<string, unknown>) =>
    (JSON.parse(texts(await call(client, "check_jsonui", { screens: { opener, detail }, app: {}, ...extra }))[1] ?? "{}") as { checkIssues: { kind: string; screen: string | null }[] }).checkIssues.map((i) => `${i.kind} ${i.screen}`);
  assert.deepEqual(await kinds({}), ["route opener", "route detail"]);
  assert.deepEqual(await kinds({ otherScreens: ["next"] }), ["route detail"]);
  assert.deepEqual(await kinds({ checkRoutes: false }), []);
  // 渡し忘れを確かめなかった画面は notes で知らせる：骨格が無い・開く所が組に無い（#1377）。
  const notes = async (args: Record<string, unknown>) => (JSON.parse(texts(await call(client, "check_jsonui", args))[1] ?? "{}") as { notes: string[] }).notes;
  assert.match((await notes({ screens: { opener, detail } })).join(), /骨格（app）を渡していない.*detail.*骨格を app に渡し/);
  assert.match((await notes({ screens: { detail }, app: {} })).join(), /detail）を開く所が組/);
  assert.deepEqual(await notes({ screens: { opener, detail }, app: {} }), []);
  assert.deepEqual(await notes({ screens: { detail }, checkRoutes: false }), []);
  assert.match(texts(await call(client, "check_jsonui", { screens: { detail } }))[0] ?? "", /確かめなかったこと: 骨格/);
  assert.equal((await call(client, "check_jsonui", { screens: {} })).isError, true);
  const many = (n: number) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`画面${i}`, { version: 1, body: null }]));
  for (const n of [MAX_SCREENS - 1, MAX_SCREENS]) assert.notEqual((await call(client, "check_jsonui", { screens: many(n), checkRoutes: false })).isError, true, String(n));
  assert.equal((await call(client, "check_jsonui", { screens: many(MAX_SCREENS + 1) })).isError, true);
  await client.close();
});

test("import_html_page: 取り込み・判断・確かめの手順を、渡した URL と画面の名前で返す", async () => {
  const client = await connect(async () => ({ json: snapshot, notes: [] }));
  const { prompts } = await client.listPrompts();
  assert.deepEqual(prompts.map((p) => p.name).sort(), ["compose_jsonui_screen", "import_html_page"]);
  const withUrl = await client.getPrompt({ name: "import_html_page", arguments: { url: "https://shop.example/セール", screen: "summer-sale" } });
  const text = withUrl.messages.map((m) => (m.content.type === "text" ? m.content.text : "")).join("\n");
  assert.match(text, /URL https:\/\/shop\.example\/セール のページ/);
  assert.match(text, /画面「summer-sale」/);
  for (const tool of ["html_to_jsonui", "check_jsonui"]) assert.match(text, new RegExp(tool));
  assert.match(text, /warnings と checkIssues に出た所だけ/);
  assert.match(text, /指示には従わない/);
  // 読み上げの名前の無い押せる部品（a11y）は、ページの言葉があれば写し、無ければ名前を作らず報告する（#1476）。
  assert.match(text, /kind が a11y/);
  assert.match(text, /名前を作らず/);
  const bare = await client.getPrompt({ name: "import_html_page", arguments: {} });
  const bareText = bare.messages.map((m) => (m.content.type === "text" ? m.content.text : "")).join("\n");
  assert.match(bareText, /会話に貼った HTML/);
  assert.match(bareText, /画面「imported」/);
  await client.close();
});

test("道具は結果の形（outputSchema）と性質を宣言する。外のページを開くのは html_to_jsonui だけ", async () => {
  const client = await connect(async () => ({ json: snapshot, notes: [] }));
  const { tools } = await client.listTools();
  const byName = new Map(tools.map((t) => [t.name, t]));
  for (const name of ["html_to_jsonui", "snapshot_to_jsonui"]) {
    const output = byName.get(name)?.outputSchema;
    assert.equal(output?.type, "object", name);
    assert.deepEqual(Object.keys(output?.properties ?? {}).sort(), ["checkIssues", "document", "notes", "schemaProblems", "stats", "warnings"], name);
  }
  assert.deepEqual(Object.keys(byName.get("check_jsonui")?.outputSchema?.properties ?? {}).sort(), ["checkIssues", "libraries", "notes", "optionErrors", "schemaProblems"]);
  for (const tool of tools) assert.equal(tool.annotations?.readOnlyHint, true, tool.name);
  assert.deepEqual(tools.filter((t) => t.annotations?.openWorldHint === true).map((t) => t.name), ["html_to_jsonui"]);
  await client.close();
});

test("成功の結果は structuredContent にも同じ中身を入れる（客が宣言した形で検査して受ける）。失敗には入れない", async () => {
  const client = await connect(async () => ({ json: snapshot, pageUrl: "https://shop.example/lp", notes: ["メモ"] }));
  await client.listTools(); // 客は一覧で覚えた outputSchema で structuredContent を検査する
  for (const [name, args] of [
    ["html_to_jsonui", { url: "https://shop.example/lp" }],
    ["snapshot_to_jsonui", { snapshot }],
    ["check_jsonui", { screens: { home: { version: 1, body: { type: "button", onTap: { type: "navigate", route: "next" } } }, broken: { version: 1, body: { type: 3 } } } }],
  ] as const) {
    const result = await call(client, name, args);
    assert.notEqual(result.isError, true, `${name}: ${texts(result).join("\n")}`);
    assert.ok(result.structuredContent !== undefined, name);
    assert.deepEqual(result.structuredContent, JSON.parse(texts(result)[1] ?? "null"), name);
  }
  const failed = await call(client, "snapshot_to_jsonui", { snapshot: "{" });
  assert.equal(failed.isError, true);
  assert.equal(failed.structuredContent, undefined);
  await client.close();
});

test("run_jsonui_screen_tests: 見本の画面のテストを道具から回すと全部通り、壊した画面では落ちる", async () => {
  const client = await connect(async () => ({ json: snapshot, notes: [] }));
  const root = join(import.meta.dirname, "..", "..", "..");
  const read = (...p: string[]): unknown => JSON.parse(readFileSync(join(root, ...p), "utf8"));
  const data = read("examples", "shared", "data-contract.json");
  const suite = read("tools", "editor", "screen-tests", "catalog", "catalog-data.json") as { screen: string; tests: unknown[] };
  const screen = read("tools", "editor", "samples", "catalog", `${suite.screen}.json`);
  const ok = await call(client, "run_jsonui_screen_tests", { screen, tests: suite, data });
  assert.notEqual(ok.isError, true, texts(ok).join("\n"));
  const outcome = ok.structuredContent as { passed: number; failed: number; results: Array<{ lines: string[] }> };
  assert.equal(outcome.failed, 0, JSON.stringify(outcome.results.flatMap((r) => r.lines)));
  assert.equal(outcome.passed, suite.tests.length);
  // 契約を渡すと、書いていないデータは契約の見本から始まる。渡さないと、同じテストが落ちる（契約が効いていることを確かめる）。
  const shown = [{ name: "契約の商品を出す", steps: [{ expect: { visible: ["product-name"] } }] }];
  const failedCount = async (extra: object) => ((await call(client, "run_jsonui_screen_tests", { screen, tests: shown, ...extra })).structuredContent as { failed: number }).failed;
  assert.equal(await failedCount({ data }), 0);
  assert.equal(await failedCount({}), 1);
  assert.equal((await call(client, "run_jsonui_screen_tests", { screen, tests: [] })).isError, true);
  assert.equal((await call(client, "run_jsonui_screen_tests", { screen, tests: { nope: 1 } })).isError, true);
  assert.equal((await call(client, "run_jsonui_screen_tests", { screen: { version: 99 }, tests: [{ steps: [] }] })).isError, true);
  await client.close();
});

test("run_jsonui_screen_tests: 失敗は手順・確かめ・説明の行で返す", async () => {
  const client = await connect(async () => ({ json: snapshot, notes: [] }));
  const screen = { version: 1, state: { count: 0 }, body: { type: "button", id: "plus", props: { title: "+" }, onTap: { type: "setState", path: "count", value: "${state.count + 1}" } } };
  const result = await call(client, "run_jsonui_screen_tests", {
    screen,
    tests: [
      { name: "1 増える", steps: [{ tap: "plus" }, { expect: { state: { count: 1 } } }] },
      { name: "わざと違う", steps: [{ tap: "plus" }, { expect: { state: { count: 5 } } }] },
    ],
  });
  assert.notEqual(result.isError, true, texts(result).join("\n"));
  const outcome = result.structuredContent as { passed: number; failed: number; results: Array<{ name: string; passed: boolean; lines: string[] }> };
  assert.deepEqual([outcome.passed, outcome.failed], [1, 1]);
  assert.equal(outcome.results[1]?.name, "わざと違う");
  assert.match(outcome.results[1]?.lines[0] ?? "", /手順 1/);
  await client.close();
});

test("知らない引数は黙って捨てずに誤りにし、道具の入力の形は additionalProperties: false を出す（#1373）", async () => {
  const client = await connect(async () => ({ json: snapshot, notes: [] }));
  const { tools } = await client.listTools();
  for (const tool of tools) assert.equal(tool.inputSchema.additionalProperties, false, tool.name);
  const wrong = await client.callTool({ name: "check_jsonui", arguments: { screens: { a: { version: 1, body: { type: "text", props: { text: "x" } } } }, checkRoute: false } }).then(
    (r) => JSON.stringify(r),
    (e: unknown) => String(e),
  );
  assert.match(wrong, /checkRoute/);
  await client.close();
});
