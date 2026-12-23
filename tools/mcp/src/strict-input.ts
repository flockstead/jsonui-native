// 道具が知らない引数を黙って捨てずに誤りにする（#1373）。SDK は引数の形（zod の shape）を z.object にして読むので、
// 知らないキーは落ちて、綴りを違えた引数（given を givens と書くなど）が効かないまま結果だけ返る。shape で登録する道具を
// strict な z.object に包み、知らないキーは引数の誤り（InvalidParams）にする。道具の一覧の inputSchema にも
// additionalProperties: false が出るので、客の AI が前もって分かる。

import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

/** [server] の registerTool を、shape で渡した inputSchema を strict な z.object に包むものに差し替える。 */
export function rejectUnknownArguments(server: McpServer): void {
  const register = server.registerTool.bind(server) as (name: string, config: { inputSchema?: unknown }, callback: unknown) => unknown;
  const wrapped = (name: string, config: { inputSchema?: unknown }, callback: unknown): unknown => {
    const shape = config.inputSchema;
    const isShape = shape !== undefined && shape !== null && typeof shape === "object" && !(shape instanceof z.ZodType);
    return register(name, isShape ? { ...config, inputSchema: z.object(shape as z.ZodRawShape).strict() } : config, callback);
  };
  // SDK の registerTool を包んだ関数に差し替える（型は引数ごとの多重定義なので、同じ形の関数を書けない）。
  (server as unknown as { registerTool: typeof wrapped }).registerTool = wrapped;
}
