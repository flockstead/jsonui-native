// 画面を組む AI が読む参照（reference.ts と、その道具 reference-tools.ts）を確かめる。
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { BUILTIN_TYPES } from "../../editor/src/catalog.ts";
import { NODE_EVENTS } from "../../editor/src/release-keys.ts";
import { COMMON_EVENTS, COMPONENT_EVENTS, contractSummary, describeAction, describeComponent, describeFormat, describeFunction, examplePaths, exampleSets, MAX_EXAMPLE_CHARS, MAX_SECTION_CHARS, overview, readExample, readSpec, repoSources, specRows, specSections } from "../src/reference.ts";
import { createServer } from "../src/tools.ts";
import { checkScreens } from "../src/convert.ts";
import type { Result } from "../../editor/src/result.ts";

/** 読めた中身（読めなければ落とす）。 */
function valueOf<T>(result: Result<T>, message?: string): T {
  assert.ok(result.ok, result.ok ? message : `${message ?? ""} ${result.error}`);
  return result.value;
}

const sources = repoSources();

async function connect(): Promise<Client> {
  const server = createServer({ render: async () => ({ json: "{}", notes: [] }), allowPrivate: false }, "0.0.0-test");
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: "test", version: "0" });
  await client.connect(clientSide);
  return client;
}
const call = async (client: Client, name: string, args: Record<string, unknown>): Promise<CallToolResult> => (await client.callTool({ name, arguments: args })) as CallToolResult;

test("一覧は能力表の部品・アクション・関数を全部出し、組み込みの部品にはどれも名前と説明がある", () => {
  const result = overview(sources);
  assert.deepEqual(result.components.map((c) => c.type).sort(), sources.capabilities.components.map((c) => c.type).sort());
  for (const type of BUILTIN_TYPES) {
    const entry = result.components.find((c) => c.type === type);
    assert.ok(entry !== undefined && entry.description !== "", type);
  }
  assert.equal(result.actions.length, sources.capabilities.actions.length);
  assert.equal(result.functions.length, sources.capabilities.functions.length);
  assert.ok(result.styleProps.includes("padding"));
  assert.ok(result.templates.length > 0);
  assert.ok(result.spec.some((s) => s.id === "13"));
  assert.ok(result.examples.some((e) => e.name === "catalog" && e.app && e.theme && e.tests > 0));
});

test("どの組み込みの部品も、仕様の表の行か節と、JSON Schema か見本のどれかで説明できる", () => {
  for (const { type } of sources.capabilities.components) {
    const d = valueOf(describeComponent(sources, type));
    const spec = d.spec as unknown[];
    const sections = d.specSections as unknown[];
    assert.ok(spec.length + sections.length > 0, `${type} の仕様が見つからない`);
    assert.ok((d.examples as unknown[]).length > 0, `${type} を使う見本が無い`);
    assert.notEqual(d.snippet, null, type);
  }
});

test("部品の説明：toggle は部品の行だけ（関数の toggle の行を混ぜない）、icon は名前の一覧を持つ", () => {
  const toggle = valueOf(describeComponent(sources, "toggle"));
  for (const row of toggle.spec as Array<{ section: string }>) assert.match(row.section, /^1[34](\.|$)/);
  const fn = valueOf(describeFunction(sources, "toggle"));
  assert.deepEqual((fn.spec as Array<{ section: string }>).map((r) => r.section), ["5.4"]);
  const icon = valueOf(describeComponent(sources, "icon"));
  assert.ok(Array.isArray(icon.iconNames) && icon.iconNames.includes("home"));
  assert.ok("error" in describeComponent(sources, "carousel"));
});

test("どのアクション・関数も説明が返り、アクションは仕様の 1.3 節の行を持つ", () => {
  for (const { type } of sources.capabilities.actions) {
    const d = valueOf(describeAction(sources, type));
  }
  const navigate = valueOf(describeAction(sources, "navigate"));
  assert.ok((navigate.spec as Array<{ section: string }>).some((r) => r.section === "1.3"));
  for (const { name } of sources.capabilities.functions) assert.ok(describeFunction(sources, name).ok, name);
});

test("仕様の節：番号と言葉で引け、コードの囲みの中の # は見出しにしない、長い節は切る", () => {
  const index = valueOf(readSpec(sources, "schema-v1", undefined));
  assert.ok("sections" in index && index.sections.some((s) => s.id === "13.1"));
  const byNumber = valueOf(readSpec(sources, "schema-v1", "13.1"));
  assert.ok("text" in byNumber && byNumber.title.startsWith("13.1"));
  assert.ok(byNumber.text.startsWith("### 13.1"));
  const byWord = valueOf(readSpec(sources, "screen-tests", "expect"));
  assert.ok("text" in byWord && byWord.title.includes("expect"));
  assert.ok("error" in readSpec(sources, "schema-v1", "99.9"));
  const fenced = specSections("# A\n```\n# not a heading\n```\n## B\ntext");
  assert.deepEqual(fenced.map((s) => s.title), ["A", "B"]);
  assert.equal(fenced[0]?.end, 6);
  const line = `${"あ".repeat(99)}\n`;
  const big = valueOf(readSpec({ ...sources, specs: { ...sources.specs, "schema-v1": `## 1. 長い\n${line.repeat(MAX_SECTION_CHARS / 100 + 5)}` } }, "schema-v1", "1"));
  assert.ok("text" in big && big.truncated);
  assert.ok(big.text.length <= MAX_SECTION_CHARS && big.text.length > MAX_SECTION_CHARS - 100);
  assert.ok(big.text.endsWith("あ"), "行の途中で切った");
});

test("仕様の表の行は 1 つ目の欄の名前で引き、関数の行は 名前( で当たる", () => {
  assert.ok(specRows(sources, "length", ["5.4"]).length === 1);
  assert.deepEqual(specRows(sources, "len", ["5.4"]), []);
});

test("見本：組の名前から読め、組に無い名前・パスは読まない", () => {
  const sets = exampleSets(sources);
  const catalog = sets.find((s) => s.name === "catalog");
  assert.ok(catalog !== undefined && catalog.screens.includes("catalog/catalog-list") && catalog.tests.includes("tests/catalog/catalog-list"));
  const list = valueOf(readExample(sources, "catalog/catalog-list"));
  assert.ok("json" in list && (list.json as { version?: number }).version === 1);
  assert.ok(readExample(sources, "catalog.theme").ok);
  assert.ok(readExample(sources, "contract").ok);
  for (const bad of ["../package", "catalog/../../../package", "/etc/passwd", "catalog/catalog-list.json", ""]) assert.ok("error" in readExample(sources, bad), bad);
  for (const path of examplePaths(sources).values()) assert.ok(path.endsWith(".json"));
});

test("見本：画面のテストを読むと、回すのに渡すもの（契約の見本・部品の束）を添える（#1543）", () => {
  // 束の無い組は束を言わない。
  assert.equal(exampleSets(sources).find((s) => s.name === "catalog")?.components, null);
  const read = valueOf(readExample(sources, "tests/catalog/catalog-data"));
  assert.ok("note" in read && read.note !== undefined && read.note.includes("contract") && !read.note.includes("componentLibrary"));
  assert.ok(!("note" in valueOf(readExample(sources, "catalog/catalog-data"))));
});

test("道具：一覧・説明・仕様・見本を MCP の客から読める。説明は 1 つだけ渡す", async () => {
  const client = await connect();
  const o = await call(client, "jsonui_overview", {});
  assert.notEqual(o.isError, true);
  assert.ok(Array.isArray((o.structuredContent as { components?: unknown[] }).components));
  const d = await call(client, "describe_jsonui", { component: "list" });
  assert.notEqual(d.isError, true);
  assert.equal(((d.structuredContent as { description: { type: string } }).description).type, "list");
  assert.equal((await call(client, "describe_jsonui", { component: "list", action: "navigate" })).isError, true);
  assert.equal((await call(client, "describe_jsonui", {})).isError, true);
  assert.equal((await call(client, "describe_jsonui", { template: "listRow" })).isError, undefined);
  const s = await call(client, "read_jsonui_spec", { section: "15" });
  assert.match((s.structuredContent as { title: string }).title, /テーマ/);
  const l = await call(client, "list_jsonui_examples", {});
  assert.ok(((l.structuredContent as { sets: unknown[] }).sets).length > 0);
  const e = await call(client, "read_jsonui_example", { name: "catalog/catalog-list" });
  assert.notEqual(e.isError, true);
  assert.equal((await call(client, "read_jsonui_example", { name: "../x" })).isError, true);
  await client.close();
});

test("部品の見本は、その部品の名前の部品カタログの画面を先に出す", () => {
  const qr = valueOf(describeComponent(sources, "qrCode"));
  assert.equal((qr.examples as string[])[0], "catalog/catalog-qr-code");
  assert.equal((qr.snippet as { screen: string }).screen, "catalog/catalog-qr-code");
});

test("どの関数も 5.4 節の表の行を持つ（1 つの欄に 2 つ並ぶ uppercase も）、9 節に並ぶアクションは 9 節の行も持つ", () => {
  for (const { name } of sources.capabilities.functions) {
    const d = valueOf(describeFunction(sources, name));
    assert.ok((d.spec as unknown[]).length > 0, `${name} の行が無い`);
  }
  const haptic = valueOf(describeAction(sources, "haptic"));
  assert.ok((haptic.spec as Array<{ section: string }>).some((r) => r.section === "9"), JSON.stringify(haptic.spec));
});

test("部品の JSON Schema は nodeRules から引く（column は linearProps）", () => {
  const column = valueOf(describeComponent(sources, "column"));
  assert.ok(column.schema !== null && typeof column.schema === "object" && "linearProps" in column.schema);
  for (const { type } of sources.capabilities.components) {
    const d = valueOf(describeComponent(sources, type));
    assert.ok(d.schema !== null, `${type} の決まりが無い`);
  }
});

test("見本の書き方は文書の順で最初の所を取り、props・アクションを残して、深い子だけ数にする", () => {
  const button = valueOf(describeComponent(sources, "button"));
  const snippet = button.snippet as { screen: string; node: Record<string, unknown> };
  const screen = valueOf(readExample(sources, snippet.screen));
  assert.ok("json" in screen);
  const first = JSON.stringify(screen.json).match(/\{"type":"button"[^]*?\}/)?.[0] ?? "";
  assert.ok(first.includes(JSON.stringify(snippet.node.props ?? null).slice(0, 20)), "最初のボタンではない");
  const list = valueOf(describeComponent(sources, "column"));
  const text = JSON.stringify(list.snippet);
  assert.ok(!text.includes('"…"'), text);
});

test("見本の大きいものは断り、pointer で一部を読める", () => {
  // 上限より大きい契約に差し替えて、断ることを見る。
  const contractPath = join(mkdtempSync(join(tmpdir(), "reference-")), "contract.json");
  const row = "x".repeat(MAX_EXAMPLE_CHARS - JSON.stringify({ a: "" }).length);
  writeFileSync(contractPath, JSON.stringify({ a: row }));
  assert.ok(readExample({ ...sources, contractPath }, "contract").ok, "上限ちょうどは読める");
  writeFileSync(contractPath, JSON.stringify({ a: `${row}x` }));
  const big = readExample({ ...sources, contractPath }, "contract");
  assert.ok(!big.ok && big.error.includes("pointer"));
  const part = valueOf(readExample(sources, "catalog/catalog-icon", "/body/type"));
  assert.ok("json" in part && typeof part.json === "string");
  assert.ok("error" in readExample(sources, "catalog/catalog-icon", "/nope"));
  assert.ok("error" in readExample(sources, "catalog/catalog-icon", "body"));
});

test("道具：アクション・関数の説明、仕様の見出しの一覧、無い節は失敗", async () => {
  const client = await connect();
  for (const args of [{ action: "navigate" }, { function: "length" }]) assert.notEqual((await call(client, "describe_jsonui", args)).isError, true);
  const index = await call(client, "read_jsonui_spec", { file: "screen-tests" });
  assert.ok(Array.isArray((index.structuredContent as { sections?: unknown[] }).sections));
  assert.equal((await call(client, "read_jsonui_spec", { section: "99.9" })).isError, true);
  assert.notEqual((await call(client, "read_jsonui_example", { name: "catalog/catalog-icon", pointer: "/body/props" })).isError, true);
  await client.close();
});

test("アクションは JSON Schema の決まりと、中の小さな定義（alert のボタン）を持つ。大きな共通の定義は添えない", () => {
  const alert = valueOf(describeAction(sources, "alert")) as { schema: { rule: { required: string[] }; alertButton?: { properties?: Record<string, unknown> }; actionList?: unknown } };
  assert.deepEqual(alert.schema.rule.required, ["title"]);
  assert.ok(alert.schema.alertButton?.properties?.role, JSON.stringify(alert.schema));
  assert.equal(alert.schema.actionList, undefined);
  const request = valueOf(describeAction(sources, "request")) as { schema: { rule: unknown; actionList?: unknown } };
  assert.ok(request.schema.rule !== null && request.schema.actionList === undefined);
  const icon = valueOf(describeComponent(sources, "icon")) as { iconNote?: string };
  assert.match(icon.iconNote ?? "", /\.fill/);
});

test("データの契約の見本は、当てる request と説明を一覧に出す", async () => {
  const contract = contractSummary(sources);
  assert.equal(contract.name, "contract");
  assert.ok(contract.responses.some((r) => JSON.stringify(r.match) === JSON.stringify({ endpoint: "product" })), JSON.stringify(contract.responses));
  const server = createServer({ render: async () => ({ json: "{}", notes: [] }), allowPrivate: false }, "0");
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(b);
  const client = new Client({ name: "t", version: "0" });
  await client.connect(a);
  const listed = (await client.callTool({ name: "list_jsonui_examples", arguments: {} })) as CallToolResult;
  assert.deepEqual((listed.structuredContent as { contract: unknown }).contract, contract);
  await client.close();
});

test("アプリの能力宣言・データの契約の書式を、使えるキー・JSON Schema・見本で読める。見本は検査が読める（#1403）", async () => {
  const caps = valueOf(describeFormat("app-capabilities")) as { keys: string[]; schema: { properties: Record<string, unknown> }; example: Record<string, unknown> };
  assert.ok(caps.keys.includes("env") && caps.keys.includes("custom") && !caps.keys.includes("$schema"), JSON.stringify(caps.keys));
  assert.equal(caps.example.$schema, undefined);
  const contract = valueOf(describeFormat("data-contract")) as { keys: string[]; example: { responses: unknown[] }; exampleNote?: string };
  assert.deepEqual(contract.keys, ["responses"]);
  assert.ok(contract.example.responses.length > 0 && contract.example.responses.length <= 3);
  assert.match((describeFormat("nope") as { error: string }).error, /app-capabilities/);
  // 見本どおりに書けば、検査は読めない所を出さない。知らないキーには使えるキーが添わる。
  const checked = checkScreens({ s: { version: 1, body: { type: "text", props: { text: "a" } } } }, null, { checkRoutes: true, capabilities: caps.example as never, data: contract.example as never });
  assert.deepEqual(checked.optionErrors, []);
  const wrong = checkScreens({ s: { version: 1, body: { type: "text", props: { text: "a" } } } }, null, { checkRoutes: true, capabilities: { envKeys: ["a"] } as never, data: { response: [] } as never });
  assert.ok(wrong.optionErrors.some((e) => /envKeys（使えるキー: .*env/.test(e.message)), JSON.stringify(wrong.optionErrors));
  assert.ok(wrong.optionErrors.some((e) => /使えるキー: responses/.test(e.message)), JSON.stringify(wrong.optionErrors));
});

test("props を持たない部品（async）は、ノードの直下のキーと説明の節の書き出しを出す（#1431）", () => {
  const d = valueOf(describeComponent(sources, "async"));
  assert.deepEqual(d.nodeKeys, { keys: ["source", "content", "loading", "error"], required: ["source", "content"], note: "props の中でなく、ノードの直下に書く（type と同じ並び）" });
  assert.match(String(d.specText), /`source`（ノードのキー。データソースの名前）/);
  // props のある部品は表の行があるので、節の書き出しは出さない。ノードの直下のキーは出す。
  const list = valueOf(describeComponent(sources, "list"));
  assert.equal(list.specText, undefined);
  assert.ok((list.nodeKeys as { keys: string[] }).keys.includes("template"));
});

test("describe の events は部品ごとのイベントを出し、名前はエディタの検査が知るものと同じ（#1458）", () => {
  const scroll = valueOf(describeComponent(sources, "scroll"));
  const events = scroll.events as { own: Array<{ name: string }>; common: Array<{ name: string }> };
  assert.deepEqual(events.own.map((e) => e.name), ["onRefresh"]);
  assert.ok(events.common.some((e) => e.name === "onTap"));
  const named = new Set([...COMMON_EVENTS, ...Object.values(COMPONENT_EVENTS).flat()].map((e) => e.name));
  // 表の名前は検査の名前に全部あり、検査の名前は表のどこかにある（片方だけ足すと赤）。
  assert.deepEqual([...named].sort(), [...NODE_EVENTS].sort());
  for (const type of Object.keys(COMPONENT_EVENTS)) assert.ok(sources.capabilities.components.some((c) => c.type === type), `${type} は部品に無い`);
});
