// 画面を組む AI が sdui-json-native の書き方を読む道具（#1262）。中身は reference.ts が正本から組み立てる。
// どれも手元のリポジトリのファイルを読むだけで、外の世界にも手元の物にも触らない。

import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import {
  describeAction,
  describeComponent,
  describeFunction,
  describeFormat,
  describeTemplate,
  FORMATS,
  contractSummary,
  exampleSets,
  overview,
  readExample,
  readSpec,
  SPEC_FILES,
  type ReferenceSources,
} from "./reference.ts";

const READ_ONLY = { readOnlyHint: true, openWorldHint: false } as const;

export function registerReferenceTools(server: McpServer, sources: () => ReferenceSources): void {
  server.registerTool(
    "sdui_overview",
    {
      title: "sdui-json-native の部品・アクション・関数の一覧",
      description: [
        "画面を組む前に最初に読む一覧。組み込みの部品（type・名前・短い説明）、どの部品にも書ける見た目の指定（styleProps）、アクション（type と params）、式の関数（名前と引数の数）、よく使う形のテンプレ、見本の組、仕様の節の目次を返す。",
        "1 つずつの詳しい書き方は describe_sdui、仕様の本文は read_sdui_spec、見本の画面は list_sdui_examples・read_sdui_example で読む。",
      ].join("\n"),
      inputSchema: {},
      outputSchema: {
        components: z.array(z.object({ group: z.string(), type: z.string(), label: z.string(), description: z.string(), since: z.string() })),
        styleProps: z.array(z.string()),
        actions: z.array(z.object({ type: z.string(), params: z.array(z.string()), since: z.string() })),
        functions: z.array(z.object({ name: z.string(), args: z.string().describe("引数の数（2〜3・1+ など）"), since: z.string() })),
        templates: z.array(z.object({ id: z.string(), label: z.string(), description: z.string() })),
        examples: z.array(z.object({ name: z.string(), screens: z.number().int(), app: z.boolean(), theme: z.boolean(), components: z.boolean(), tests: z.number().int() })),
        spec: z.array(z.object({ id: z.string(), title: z.string() })).describe("仕様 schema-v1 の節（read_sdui_spec の section に id を渡す）"),
      },
      annotations: READ_ONLY,
    },
    async (): Promise<CallToolResult> => {
      const result = overview(sources());
      return structured(`部品 ${result.components.length}・アクション ${result.actions.length}・関数 ${result.functions.length}・テンプレ ${result.templates.length}・見本 ${result.examples.length} 組`, result);
    },
  );

  server.registerTool(
    "describe_sdui",
    {
      title: "sdui-json-native の部品・アクション・関数・テンプレを詳しく読む",
      description: [
        "component・action・function・template・format のどれか 1 つを渡す。",
        "部品は props（能力表）・列挙の値・JSON Schema の props・仕様の表の行と節・後から足した能力（since）・使っている見本の画面・見本の中の書き方（snippet）を返す。icon はアイコンの名前の一覧も返す。",
        "アクションは params・最小の見本・列挙・JSON Schema の決まり（alert のボタンなど中の形も）・仕様の行、関数は引数の数・見本の呼び出し・仕様の行、テンプレは置ける部品の木を返す。",
        "format はアプリの材料の書式（app-capabilities＝アプリの能力宣言、data-contract＝データの契約）で、使えるキー・JSON Schema・見本を返す。",
      ].join("\n"),
      inputSchema: {
        component: z.string().max(100).optional().describe("部品の type（text・column・list など）"),
        action: z.string().max(100).optional().describe("アクションの type（navigate・setState など）"),
        function: z.string().max(100).optional().describe("式の関数の名前（length・formatNumber など）"),
        template: z.string().max(100).optional().describe("テンプレの id（sdui_overview の templates）"),
        format: z.enum(FORMATS).optional().describe("アプリの材料の書式（app-capabilities・data-contract）"),
      },
      outputSchema: { description: z.record(z.string(), z.unknown()) },
      annotations: READ_ONLY,
    },
    async (args): Promise<CallToolResult> => {
      const given = (["component", "action", "function", "template", "format"] as const).filter((key) => args[key] !== undefined);
      if (given.length !== 1) return failure("component・action・function・template・format のどれか 1 つだけを渡す");
      const key = given[0] ?? "component";
      const name = (args[key] ?? "").trim();
      const s = sources();
      const result = key === "component" ? describeComponent(s, name) : key === "action" ? describeAction(s, name) : key === "function" ? describeFunction(s, name) : key === "template" ? describeTemplate(name) : describeFormat(name);
      if (!result.ok) return failure(result.error);
      return structured(`${key} ${name}`, { description: result.value });
    },
  );

  server.registerTool(
    "read_sdui_spec",
    {
      title: "sdui-json-native の仕様を読む",
      description: [
        "仕様（docs/spec）の節を読む。file は schema-v1（画面ドキュメントと式言語。既定）・screen-tests（画面のテストの書式）・screen-loading・screen-explore。",
        "section を省くと見出しの一覧。section は節の番号（13.1 など）か見出しの言葉。text は小さい節（subsections）の本文も含む。長い節は切って返す（truncated）ので、続きは subsections の id で読む（truncated でなければ読み直さなくてよい）。",
      ].join("\n"),
      inputSchema: {
        file: z.enum(SPEC_FILES).optional().describe("仕様のファイル（既定 schema-v1）"),
        section: z.string().max(200).optional().describe("節の番号か見出しの言葉"),
      },
      outputSchema: {
        file: z.string(),
        sections: z.array(z.object({ id: z.string(), title: z.string(), level: z.number().int() })).optional(),
        id: z.string().optional(),
        title: z.string().optional(),
        text: z.string().optional(),
        truncated: z.boolean().optional(),
        subsections: z.array(z.object({ id: z.string(), title: z.string() })).optional(),
      },
      annotations: READ_ONLY,
    },
    async (args): Promise<CallToolResult> => {
      const result = readSpec(sources(), args.file ?? "schema-v1", args.section);
      if (!result.ok) return failure(result.error);
      const spec = result.value;
      const summary = "sections" in spec ? `${spec.file} の見出し ${spec.sections.length} 個` : `${spec.file} ${spec.title}${spec.truncated ? "（長いので途中まで）" : ""}`;
      return structured(summary, spec);
    },
  );

  server.registerTool(
    "list_sdui_examples",
    {
      title: "sdui-json-native の見本の一覧",
      description: [
        "それらしい架空のアプリの見本（tools/editor/samples）を組ごとに並べる。組ごとに骨格（app）・テーマ（theme）・部品の束（components）・画面・画面のテストの名前を返す。",
        "catalog は部品カタログ（1 画面に 1 つの部品・書き方）。名前は read_sdui_example に渡す。contract はデータの契約の見本（名前 contract）が当てる request（match）と説明の一覧。",
        "画面のテスト（tests/…）は、データの契約の見本 contract を data に（部品の束のある組は束を componentLibrary に）渡して回す。",
      ].join("\n"),
      inputSchema: {},
      outputSchema: {
        sets: z.array(z.object({ name: z.string(), app: z.string().nullable(), theme: z.string().nullable(), components: z.string().nullable(), screens: z.array(z.string()), tests: z.array(z.string()) })),
        contract: z.object({ name: z.string(), responses: z.array(z.object({ match: z.unknown(), description: z.string() })) }),
      },
      annotations: READ_ONLY,
    },
    async (): Promise<CallToolResult> => {
      const sets = exampleSets(sources());
      const contract = contractSummary(sources());
      return structured(`見本 ${sets.length} 組・画面 ${sets.reduce((n, s) => n + s.screens.length, 0)} 個・データの契約の見本 ${contract.responses.length} 個`, { sets, contract });
    },
  );

  server.registerTool(
    "read_sdui_example",
    {
      title: "sdui-json-native の見本を読む",
      description: "見本の画面・骨格・テーマ・部品の束・画面のテスト・データの契約を 1 つ読む。name は list_sdui_examples が出した名前（catalog/catalog-list・catalog.theme・tests/catalog/catalog-list・contract など）。大きい見本は断られるので、pointer（JSON Pointer）で一部（/body/children/0 など）を読む。画面のテストには、回すのに渡すもの（note）を添える。",
      inputSchema: {
        name: z.string().min(1).max(300).describe("見本の名前"),
        pointer: z.string().max(500).optional().describe("読む所（JSON Pointer。既定は全体）"),
      },
      outputSchema: { name: z.string(), pointer: z.string(), json: z.unknown(), note: z.string().optional() },
      annotations: READ_ONLY,
    },
    async (args): Promise<CallToolResult> => {
      const result = readExample(sources(), args.name, args.pointer ?? "");
      if (!result.ok) return failure(result.error);
      return structured(`見本 ${result.value.name}${result.value.pointer}`, result.value);
    },
  );
}

/** 要約と結果を返す（tools.ts と同じ形。structuredContent を読まない客のために、同じ JSON を 2 つ目のテキストにも入れる）。 */
function structured(summary: string, result: object): CallToolResult {
  return {
    content: [{ type: "text", text: summary }, { type: "text", text: JSON.stringify(result) }],
    structuredContent: result as Record<string, unknown>,
  };
}

function failure(message: string): CallToolResult {
  return { isError: true, content: [{ type: "text", text: message }] };
}
