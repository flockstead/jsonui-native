import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import type { Json } from "../src/json.ts";
import { checkSaves } from "../src/release-saves.ts";

const found = (document: unknown) => checkSaves(document as Json).map((i) => i.path);
const save = { type: "request", request: { endpoint: "settings.update", body: { on: "${state.on}" } } };
const toggle = (onChange: unknown) => ({ version: 1, state: { on: false }, body: { type: "column", children: [{ type: "toggle", id: "t", props: { bind: "on", label: "お知らせ" }, onChange }] } });

test("入力の onChange が request を送り concurrency が無ければ見つける（1 つ・配列・do の形、#1402）", () => {
  assert.deepEqual(found(toggle(save)), ["/body/children/0/onChange"]);
  assert.deepEqual(found(toggle([{ type: "setState", path: "saving", value: true }, save])), ["/body/children/0/onChange"]);
  assert.deepEqual(found(toggle({ do: [save], finally: [] })), ["/body/children/0/onChange"]);
  assert.deepEqual(found(toggle({ do: [save], debounceMs: 300 })), ["/body/children/0/onChange"]);
});

test("if の枝・finally・名前付きのアクションの call の先の request も見る。call の輪では止まる", () => {
  assert.deepEqual(found(toggle({ type: "if", condition: "${state.on}", then: [save] })), ["/body/children/0/onChange"]);
  assert.deepEqual(found(toggle({ do: [], finally: [save] })), ["/body/children/0/onChange"]);
  const named = { ...toggle({ type: "call", name: "persist" }), actions: { persist: [{ type: "call", name: "inner" }], inner: [save] } };
  assert.deepEqual(found(named), ["/body/children/0/onChange"]);
  const loop = { ...toggle({ type: "call", name: "a" }), actions: { a: { type: "call", name: "b" }, b: { type: "call", name: "a" } } };
  assert.deepEqual(found(loop), []);
});

test("concurrency を書いた列・request の無い onChange・onTap の request は見ない", () => {
  assert.deepEqual(found(toggle({ do: [save], concurrency: "replace" })), []);
  assert.deepEqual(found(toggle({ do: [save], concurrency: "drop" })), []);
  assert.deepEqual(found(toggle([{ type: "setState", path: "on", value: true }, { type: "reload", source: "x" }])), []);
  assert.deepEqual(found({ version: 1, body: { type: "button", props: { title: "保存" }, onTap: save } }), []);
});

test("部品の束の中の入力も見つける", () => {
  const library = { components: { prefToggle: { body: { type: "toggle", props: { bind: "on" }, onChange: save } } } };
  assert.deepEqual(found(library), ["/components/prefToggle/body/onChange"]);
});

test("見本の画面・束に見つけるものは無い", () => {
  const files: string[] = [];
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir)) {
      const at = join(dir, name);
      if (statSync(at).isDirectory()) walk(at);
      else if (name.endsWith(".json")) files.push(at);
    }
  };
  walk(new URL("../samples", import.meta.url).pathname);
  const hits = files.flatMap((file) => found(JSON.parse(readFileSync(file, "utf8"))).map((path) => `${file}${path}`));
  assert.deepEqual(hits, []);
});
