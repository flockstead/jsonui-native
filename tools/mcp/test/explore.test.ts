// 状態をたどる道具（explore.ts）。jar への引数と結果の読み方は偽のプロセスで、本物の判定は jar があるときだけ確かめる
// （jar は (cd kotlin && ./gradlew :jsonui-test-cli:cliJar) で作るか JSONUI_TEST_JAR で指す。無ければ飛ばす）。
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { exploreRuntimeFromEnv, exploreScreen, parseExploreOutput, type ProcessRunner } from "../src/explore.ts";
import type { Json } from "../../editor/src/json.ts";
import { REPO_ROOT } from "../src/reference.ts";
import { createServer, type ToolDeps } from "../src/tools.ts";

// 見つけるもの 0 の画面（見本の部品カタログ。エディタ・jar のテストが、見本を全部たどって 0 件を確かめている）。
const sound = JSON.parse(readFileSync(join(REPO_ROOT, "tools", "editor", "samples", "catalog", "catalog-list.json"), "utf8")) as Json;

async function connect(explore: ToolDeps["explore"]): Promise<Client> {
  const server = createServer({ render: async () => ({ json: "{}", notes: [] }), allowPrivate: false, explore }, "0.0.0-test");
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: "test", version: "0" });
  await client.connect(clientSide);
  return client;
}

const call = async (client: Client, args: Record<string, unknown>): Promise<CallToolResult> => (await client.callTool({ name: "explore_jsonui_screen", arguments: args })) as CallToolResult;

// 押すと無いキーを読む画面（表 schema/samples/screen-explore の 2 行目と同じ形）。
const broken: Json = {
  body: {
    type: "column",
    children: [
      { type: "text", id: "label", props: { text: "${state.opened ? state.detail.title : '閉じている'}" } },
      { type: "button", id: "open", props: { title: "開く" }, onTap: [{ type: "setState", path: "opened", value: true }] },
    ],
  },
  state: { opened: false },
};

test("jar が無ければ理由を返し、JSONUI_TEST_JAR・JSONUI_JAVA を読む", () => {
  const dir = mkdtempSync(join(tmpdir(), "explore-env-"));
  const missing = exploreRuntimeFromEnv({}, dir);
  assert.ok(!missing.ok && missing.error.includes("cliJar"));
  const jar = join(dir, "x.jar");
  writeFileSync(jar, "");
  assert.deepEqual(exploreRuntimeFromEnv({ JSONUI_TEST_JAR: jar, JSONUI_JAVA: "/opt/java/bin/java" }, "/nowhere"), { ok: true, value: { jar, java: "/opt/java/bin/java" } });
  assert.deepEqual(exploreRuntimeFromEnv({ JSONUI_TEST_JAR: jar }, "/nowhere"), { ok: true, value: { jar, java: "java" } });
});

test("jar に画面・契約・束・上限を渡し、--json の結果を読む", async () => {
  let seen: readonly string[] = [];
  let files: Record<string, unknown> = {};
  const run: ProcessRunner = async (command, args) => {
    assert.equal(command, "/j/java");
    seen = args;
    const at = (flag: string): string => args[args.indexOf(flag) + 1] ?? "";
    files = {
      screen: JSON.parse(readFileSync(join(args[3] ?? "", "screen.json"), "utf8")),
      data: JSON.parse(readFileSync(at("--data"), "utf8")),
      library: JSON.parse(readFileSync(at("--component-library"), "utf8")),
      given: JSON.parse(readFileSync(at("--given"), "utf8")),
    };
    const out = { screens: [{ file: "screen.json", findings: [{ kind: "deadEnd", code: "", location: "body", message: "m", steps: [], test: null }], states: 3, timedOut: false, truncated: true, truncatedBy: ["maxStates"], notExplored: [{ node: "stay", location: "body.children.1", reason: "range" }] }] };
    return { code: 1, stdout: `${JSON.stringify(out)}\n`, stderr: "Picked up JAVA_TOOL_OPTIONS: x\n" };
  };
  const outcome = await exploreScreen({ java: "/j/java", jar: "/j/t.jar" }, { screen: broken, data: { d: 1 }, componentLibrary: { components: {} }, given: { env: { now: 5 } }, limits: { maxDepth: 2, maxRuns: 4 } }, run);
  assert.deepEqual(seen.slice(0, 3), ["-jar", "/j/t.jar", "explore"]);
  assert.ok(seen.includes("--json"));
  assert.deepEqual([seen[seen.indexOf("--max-depth") + 1], seen[seen.indexOf("--max-runs") + 1], seen.includes("--max-states")], ["2", "4", false]);
  assert.deepEqual(files, { screen: broken, data: { d: 1 }, library: { components: {} }, given: { env: { now: 5 } } });
  assert.deepEqual(outcome, { ok: true, value: { findings: [{ kind: "deadEnd", code: "", location: "body", message: "m", steps: [], test: null }], states: 3, truncated: true, truncatedBy: ["maxStates"], notExplored: [{ node: "stay", location: "body.children.1", reason: "range" }], timedOut: false } });
});

test("jar の誤り（終わりの番号 2）は、JVM の知らせと一時のフォルダの名前を除いて返す", async () => {
  const run: ProcessRunner = async (_c, args) => ({ code: 2, stdout: "", stderr: `Picked up _JAVA_OPTIONS: y\nscreen.json: 画面のルートが読めない: ${args[3]}\n` });
  const outcome = await exploreScreen({ java: "java", jar: "t.jar" }, { screen: {} }, run);
  assert.ok(!outcome.ok);
  assert.ok(outcome.error.startsWith("screen.json: 画面のルートが読めない"), outcome.error);
  assert.ok(!outcome.error.includes("jsonui-explore-"), outcome.error);
  const crashed = await exploreScreen({ java: "java", jar: "t.jar" }, { screen: {} }, async () => ({ code: null, stdout: "", stderr: "" }));
  assert.ok(!crashed.ok && crashed.error.includes("時間切れ"));
});

test("出力に画面が無ければ（ルートに body も type も無い）そう返す", () => {
  assert.deepEqual(parseExploreOutput('{"screens":[]}'), { ok: false, error: "画面として読めない（ルートに body か type が要る）" });
  assert.equal(parseExploreOutput("not json").ok, false);
});

test("道具 explore_jsonui_screen は jar があるときだけ出て、要約と結果を返す", async () => {
  const none = await connect(undefined);
  assert.ok(!(await none.listTools()).tools.some((t) => t.name === "explore_jsonui_screen"));
  await none.close();
  const client = await connect(async (request) => {
    assert.deepEqual(request.limits, { maxDepth: 3, maxStates: undefined, maxRuns: undefined });
    return { ok: true, value: { findings: [], states: 2, truncated: false, truncatedBy: [], notExplored: [], timedOut: false } };
  });
  const result = await call(client, { screen: broken, maxDepth: 3 });
  assert.ok(!result.isError);
  assert.equal(result.content[0]?.type === "text" ? result.content[0].text : "", "状態 2 個・見つけたもの 0 件");
  const failed = await (await connect(async () => ({ ok: false, error: "読めない" }))).callTool({ name: "explore_jsonui_screen", arguments: { screen: {} } });
  assert.equal(failed.isError, true);
  await client.close();
});

const runtime = exploreRuntimeFromEnv(process.env, REPO_ROOT);
const skip = runtime.ok ? false : runtime.error;

test("本物の jar：押した後の無いキーの読みを、手順とそのまま回せるテストで返す", { skip }, async () => {
  if (!runtime.ok) return;
  const outcome = await exploreScreen(runtime.value, { screen: broken });
  assert.ok(outcome.ok, JSON.stringify(outcome));
  const read = outcome.value.findings.find((f) => f.kind === "undefinedRead");
  assert.ok(read, JSON.stringify(outcome.value.findings));
  assert.equal(read.code, "state.detail");
  assert.deepEqual(read.steps.map((s) => [s.node, s.event]), [["open", "onTap"]]);
  assert.ok(read.test !== null);
});

test("本物の jar：誤りの無い画面（見本の一覧）は、見つけたもの 0 で打ち切らない", { skip }, async () => {
  if (!runtime.ok) return;
  const outcome = await exploreScreen(runtime.value, { screen: sound });
  assert.ok(outcome.ok, JSON.stringify(outcome));
  assert.deepEqual(outcome.value, { findings: [], states: outcome.value.states, truncated: false, truncatedBy: [], notExplored: [], timedOut: false });
});

test("本物の jar：given の env から始め、env で出したボタンの先もたどる（#1373）", { skip }, async () => {
  if (!runtime.ok) return;
  const screen = { version: 1, state: { n: 0 }, body: { type: "button", id: "send", visible: "${env.now < 100}", props: { title: "送る" }, onTap: { type: "setState", path: "n", value: "${state.n + 'a'}" } } } as unknown as Json;
  const without = await exploreScreen(runtime.value, { screen });
  assert.ok(without.ok && without.value.findings.length === 0, JSON.stringify(without));
  const early = await exploreScreen(runtime.value, { screen, given: { env: { now: 50 } } });
  assert.ok(early.ok, JSON.stringify(early));
  assert.deepEqual(early.value.findings.map((f) => f.kind), ["typeMismatch"]);
});
