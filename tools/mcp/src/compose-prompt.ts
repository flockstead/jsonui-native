// 言葉から画面を組む手順（#1262）を MCP の prompt として出す。本文は skills/sdui-compose/SKILL.md と同じもの
// （Claude Code の Skill として写して使う人と、prompt を使う客で、手順を 1 つに保つ）。

import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

/** prompt の名前。 */
export const COMPOSE_PROMPT = "compose_sdui_screen";

/** 手順の本文の置き場所。 */
export const COMPOSE_SKILL = join(import.meta.dirname, "..", "skills", "sdui-compose", "SKILL.md");

/** SKILL.md から前置き（--- で囲んだ名前と説明）を除いた本文。 */
export function composeGuide(text: string = readFileSync(COMPOSE_SKILL, "utf8")): string {
  const match = /^---\n[\s\S]*?\n---\n/.exec(text);
  return (match === null ? text : text.slice(match[0].length)).trim();
}

/** prompt の本文。request は依頼の言葉、screen は画面の名前、example は使う見本の組。 */
export function composeInstructions(request: string, screen: string, example: string | null): string {
  return [
    `次の依頼で、sdui-json-native の画面「${screen}」を組んでください。`,
    "",
    `依頼：${request}`,
    ...(example === null ? [] : [`テーマ・部品の束は、見本の組「${example}」のものを使う（list_sdui_examples の名前）。`]),
    "",
    "手順は次のとおりです。",
    "",
    composeGuide(),
  ].join("\n");
}

export function registerComposePrompt(server: McpServer): void {
  server.registerPrompt(
    COMPOSE_PROMPT,
    {
      title: "言葉から sdui-json-native の画面を組む",
      description: "依頼の言葉から画面ドキュメントを組み、check_sdui・run_sdui_screen_tests・render_sdui_screen で確かめてから渡す手順",
      argsSchema: {
        request: z.string().max(4000).describe("どんな画面か（例：冬のセールの LP。12 月 26 日まで、アウター最大 50% オフ）"),
        screen: z.string().max(200).optional().describe("画面の名前（既定 composed）"),
        example: z.string().max(200).optional().describe("テーマ・部品の束を借りる見本の組（catalog など。アプリの材料を会話で渡すなら省く）"),
      },
    },
    (args) => {
      const screen = args.screen?.trim() || "composed";
      const example = args.example?.trim() || null;
      return { messages: [{ role: "user", content: { type: "text", text: composeInstructions(args.request.trim(), screen, example) } }] };
    },
  );
}
