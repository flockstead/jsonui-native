// 言葉から組む手順（compose-prompt.ts と skills/jsonui-compose/SKILL.md）を確かめる。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { COMPOSE_SKILL, composeGuide, composeInstructions } from "../src/compose-prompt.ts";
import { createServer } from "../src/tools.ts";

async function connect(): Promise<Client> {
  // 設定しだいで出る道具（絵・下書き・状態をたどる）も出した形で見る。
  const hosting = { baseUrl: new URL("https://editor.example"), token: null, fetch };
  const server = createServer({ render: async () => ({ json: "{}", notes: [] }), allowPrivate: false, picture: async () => ({ images: [], notes: [] }), hosting, explore: async () => ({ ok: true, value: { findings: [], states: 0, truncated: false, truncatedBy: [], notExplored: [], timedOut: false } }) }, "0.0.0-test");
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: "test", version: "0" });
  await client.connect(clientSide);
  return client;
}

test("SKILL.md は名前と説明の前置きを持ち、本文は前置きを除いたもの", () => {
  const text = readFileSync(COMPOSE_SKILL, "utf8");
  assert.match(text, /^---\nname: jsonui-compose\ndescription: .+\n---\n/);
  const guide = composeGuide(text);
  assert.ok(guide.startsWith("# 言葉から JsonUI の画面を組む"));
  assert.ok(!guide.includes("name: jsonui-compose"));
});

test("手順に出てくる道具はどれもサーバにあり、組むのに使う道具は全部手順に出てくる", async () => {
  const client = await connect();
  const { tools } = await client.listTools();
  const names = new Set(tools.map((t) => t.name));
  const guide = composeGuide();
  const mentioned = [...guide.matchAll(/`([a-z_]+_jsonui[a-z_]*|jsonui_[a-z_]+|[a-z]+_jsonui_[a-z_]+)`/g)].map((m) => m[1] ?? "");
  for (const name of mentioned) assert.ok(names.has(name), `手順の ${name} がサーバに無い`);
  for (const name of ["jsonui_overview", "describe_jsonui", "read_jsonui_spec", "list_jsonui_examples", "read_jsonui_example", "check_jsonui", "run_jsonui_screen_tests", "explore_jsonui_screen", "render_jsonui_screen"]) {
    assert.ok(names.has(name), name);
    assert.ok(mentioned.includes(name), `手順に ${name} が無い`);
  }
  await client.close();
});

test("prompt は依頼・画面の名前・見本の組を本文の頭に入れる", async () => {
  const text = composeInstructions("冬のセールの LP", "winter-sale", "shop");
  assert.match(text, /画面「winter-sale」/);
  assert.match(text, /依頼：冬のセールの LP/);
  assert.match(text, /見本の組「shop」/);
  const client = await connect();
  const result = await client.getPrompt({ name: "compose_jsonui_screen", arguments: { request: "冬のセールの LP" } });
  const message = result.messages[0]?.content;
  assert.ok(message?.type === "text" && message.text.includes("画面「composed」") && !message.text.includes("見本の組「"));
  await client.close();
});
