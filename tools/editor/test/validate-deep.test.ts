// 読み込む JSON は信用できない入力。入れ子の深い画面でも、スキーマの検査は投げない
// （検査は描くたびに呼ぶので、投げるとエディタごと落ちる。JSON.parse は深い入れ子も読める）。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { Json, JsonObject } from "../src/json.ts";
import { createValidator, type SchemaProblem } from "../src/validate.ts";
import { DraftSaver } from "../src/workspace.ts";

const repo = join(import.meta.dirname, "..", "..", "..");
const validate = createValidator(JSON.parse(readFileSync(join(repo, "schema", "jsonui.schema.json"), "utf8")) as Json);

/** 部品を depth 段だけ入れ子にした画面の JSON の文字列（ファイルから読み込む形）。 */
function nestedText(depth: number, open: string, close: string): string {
  return `{"version":1,"body":${open.repeat(depth)}{"type":"text","props":{"text":"底 ☕"}}${close.repeat(depth)}}`;
}

const SHAPES: ReadonlyArray<readonly [string, string, string]> = [
  ["children", '{"type":"column","children":[', "]}"],
  ["template", '{"type":"list","props":{"items":[]},"template":', "}"],
  ["content", '{"type":"async","source":"x","content":', "}"],
];

test("入れ子の深い画面でも、スキーマの検査は投げない（cap の前後と、ずっと深いもの）", () => {
  for (const [name, open, close] of SHAPES) {
    for (const depth of [1, 64, 256, 300, 1000, 3000]) {
      // 読み込みと同じく JSON.parse で読む（JSON.parse はこの深さでも読める）。
      const document = JSON.parse(nestedText(depth, open, close)) as JsonObject;
      let problems: SchemaProblem[] | null = null;
      assert.doesNotThrow(() => {
        problems = validate(document);
      }, `${name} の入れ子 ${depth} 段（${nestedText(depth, open, close).length} バイト）`);
      assert.ok(Array.isArray(problems), `${name} ${depth}`);
    }
  }
});

test("深い画面が 1 つあっても、自動保存は投げず、ほかの画面を送り続ける", async () => {
  const sent: string[] = [];
  const saver = new DraftSaver({
    send: async (name) => {
      sent.push(name);
      return { ok: true, draftHash: `h-${name}` };
    },
    // App と同じく、スキーマの検査の件数で送れるかを決める。
    problems: (document) => validate(document).length,
    onStatus: () => {},
  });
  const plain = (text: string): Json => ({ version: 1, body: { type: "text", props: { text } } });
  saver.reset([
    { name: "deep", document: plain("a"), hash: "h1" },
    { name: "home", document: plain("a"), hash: "h2" },
  ]);
  const [, open, close] = SHAPES[0] as readonly [string, string, string];
  const deep = JSON.parse(nestedText(1000, open, close)) as Json;
  assert.doesNotThrow(() => void saver.update(new Map([["deep", deep], ["home", plain("b")]])), "update は投げない");
  // 送る関数はすぐ答える。マイクロタスクを回してから確かめる（待ち続けない）。
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.ok(sent.includes("home"), `ほかの画面は送る: ${JSON.stringify(sent)}`);
});
