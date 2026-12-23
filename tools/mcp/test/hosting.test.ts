// 配信に下書きを置く（hosting.ts）。管理 API は、下書きの保存の決まり（If-None-Match: * は新しく、If-Match は置き換え）を
// まねた偽物で確かめる（本物の Worker との突き合わせは README の手順で手元の Worker に回す）。
import assert from "node:assert/strict";
import { test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { Json } from "../../editor/src/json.ts";
import { hostingFromEnv, saveDraft, type HostingConfig } from "../src/hosting.ts";
import { createServer } from "../src/tools.ts";

/** 管理 API の下書きの所だけをまねる。送られた見出しも覚える。 */
function fakeHosting(): { config: HostingConfig; drafts: Map<string, string>; seen: Array<{ method: string; path: string; headers: Record<string, string> }> } {
  const drafts = new Map<string, string>();
  const seen: Array<{ method: string; path: string; headers: Record<string, string> }> = [];
  let n = 0;
  const fake = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = new URL(String(input));
    const headers = Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v]));
    const method = init?.method ?? "GET";
    seen.push({ method, path: url.pathname, headers });
    if (headers["cf-access-token"] !== "tok") return new Response("", { status: 302, headers: { location: "https://team.cloudflareaccess.com/" } });
    const match = /^\/v1\/admin\/(screens|apps|components|themes|tests)\/([^/]+)(\/draft)?$/.exec(url.pathname);
    if (match === null) return Response.json({ message: "その API は無い" }, { status: 404 });
    const key = `${match[1]}/${match[2]}`;
    if (method === "GET") {
      const hash = drafts.get(key);
      return hash === undefined ? Response.json({ message: "無い" }, { status: 404 }) : Response.json({ name: match[2], draftHash: hash });
    }
    const body = JSON.parse(String(init?.body)) as Json;
    if (body === null || typeof body !== "object") return Response.json({ message: "画面ドキュメントはオブジェクト", problems: [{ path: "", message: "x" }] }, { status: 422 });
    if (headers["if-none-match"] === "*" && drafts.has(key)) return Response.json({}, { status: 412 });
    if (headers["if-match"] !== undefined && headers["if-match"] !== `"${drafts.get(key)}"`) return Response.json({}, { status: 412 });
    const hash = String(++n).padStart(64, "0");
    drafts.set(key, hash);
    return Response.json({ name: match[2], draftHash: hash });
  };
  return { config: { baseUrl: new URL("https://editor.example"), token: async () => "tok", fetch: fake as typeof fetch }, drafts, seen };
}

const screen = { version: 1, body: { type: "text", props: { text: "冬のセール" } } } as unknown as Json;

test("新しい名前には置き、もうある名前は replace が無ければ断る。replace なら今のハッシュで置き換える", async () => {
  const { config, drafts, seen } = fakeHosting();
  const first = await saveDraft(config, "screen", "winter-sale", screen, false);
  assert.ok(first.ok && first.value.created && first.value.editorUrl === "https://editor.example/");
  assert.equal(seen.at(-1)?.headers["if-none-match"], "*");
  assert.equal(seen.at(-1)?.headers["content-type"], "application/json");
  const again = await saveDraft(config, "screen", "winter-sale", screen, false);
  assert.ok(!again.ok && again.error.includes("replace"));
  const replaced = await saveDraft(config, "screen", "winter-sale", screen, true);
  assert.ok(replaced.ok && !replaced.value.created);
  assert.equal(seen.at(-1)?.headers["if-match"], `"${"1".padStart(64, "0")}"`);
  assert.equal(drafts.size, 1);
  const missing = await saveDraft(config, "screen", "spring-sale", screen, true);
  assert.ok(!missing.ok && missing.error.includes("まだ無い"));
});

test("種類ごとのパスに置き、名前の形・配信の検査の失敗・ログイン切れを理由つきで返す", async () => {
  const { config, seen } = fakeHosting();
  for (const [kind, path] of [["app", "apps"], ["components", "components"], ["theme", "themes"], ["tests", "tests"]] as const) {
    assert.ok((await saveDraft(config, kind, "shop", { components: {} } as unknown as Json, false)).ok);
    assert.equal(seen.at(-1)?.path, `/v1/admin/${path}/shop/draft`);
  }
  for (const bad of ["", "-x", "a/b", "冬", "a".repeat(65), "../x"]) assert.equal((await saveDraft(config, "screen", bad, screen, false)).ok, false, bad);
  const rejected = await saveDraft(config, "screen", "broken", 3 as unknown as Json, false);
  assert.ok(!rejected.ok && rejected.error.includes("422") && rejected.error.includes("オブジェクト"));
  const loggedOut = await saveDraft({ ...config, token: async () => "old" }, "screen", "x", screen, false);
  assert.ok(!loggedOut.ok && loggedOut.error.includes("ログイン"));
});

test("設定：URL が無ければ道具を出さず、https（手元だけ http://localhost）だけを受ける。手元はトークン無し", () => {
  assert.equal(hostingFromEnv({}), null);
  assert.equal(hostingFromEnv({ JSONUI_HOSTING_URL: "http://editor.example" })?.ok, false);
  assert.equal(hostingFromEnv({ JSONUI_HOSTING_URL: "https://u:p@editor.example" })?.ok, false);
  assert.equal(hostingFromEnv({ JSONUI_HOSTING_URL: "::" })?.ok, false);
  const local = hostingFromEnv({ JSONUI_HOSTING_URL: "http://localhost:8787" });
  assert.ok(local?.ok === true && local.value.token === null);
  const fixed = hostingFromEnv({ JSONUI_HOSTING_URL: "https://editor.example", JSONUI_HOSTING_TOKEN: "abc" });
  assert.ok(fixed?.ok === true && fixed.value.token !== null);
});

test("道具：設定があるときだけ save_jsonui_draft が出て、置いた結果を返す", async () => {
  const connect = async (hosting?: HostingConfig): Promise<Client> => {
    const server = createServer({ render: async () => ({ json: "{}", notes: [] }), allowPrivate: false, hosting }, "0.0.0-test");
    const [a, b] = InMemoryTransport.createLinkedPair();
    await server.connect(b);
    const client = new Client({ name: "t", version: "0" });
    await client.connect(a);
    return client;
  };
  const without = await connect();
  assert.ok(!(await without.listTools()).tools.some((t) => t.name === "save_jsonui_draft"));
  await without.close();
  const { config } = fakeHosting();
  const client = await connect(config);
  const tool = (await client.listTools()).tools.find((t) => t.name === "save_jsonui_draft");
  assert.equal(tool?.annotations?.readOnlyHint, false);
  assert.equal(tool?.annotations?.destructiveHint, false);
  const result = (await client.callTool({ name: "save_jsonui_draft", arguments: { kind: "screen", name: "winter-sale", document: screen } })) as CallToolResult;
  assert.notEqual(result.isError, true);
  assert.equal((result.structuredContent as { name: string }).name, "winter-sale");
  const twice = (await client.callTool({ name: "save_jsonui_draft", arguments: { kind: "screen", name: "winter-sale", document: screen } })) as CallToolResult;
  assert.equal(twice.isError, true);
  await client.close();
});
