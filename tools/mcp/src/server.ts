// HTML の取り込みの MCP サーバ（#1038）。標準入出力で話す。標準出力は MCP の通信だけに使い、ログは標準エラーへ。
// 使い方は tools/mcp/README.md。

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import type { Browser } from "playwright-core";
import { launchBrowser, renderSnapshot } from "./browser.ts";
import { proxyFromEnv } from "./guard.ts";
import { exploreRuntimeFromEnv, exploreScreen } from "./explore.ts";
import { hostingFromEnv } from "./hosting.ts";
import { REPO_ROOT } from "./reference.ts";
import { renderPicture } from "./picture.ts";
import { createServer } from "./tools.ts";

const { version } = JSON.parse(readFileSync(join(import.meta.dirname, "..", "package.json"), "utf8")) as { version?: string };

// ブラウザは最初の取り込みで立ち上げ、使い回す（立ち上げに数秒かかる）。落ちていたら立ち上げ直す。
// 立ち上げ直しが重ならないよう、調べる前の Promise を覚えておき、同じものを見た呼び出しの 1 つだけが立ち上げる。
let browser: Promise<Browser> | null = null;
const getBrowser = async (): Promise<Browser> => {
  const seen = browser;
  if (seen !== null) {
    const current = await seen.catch(() => null);
    if (current?.isConnected() === true) return current;
    if (browser !== seen) return getBrowser();
    await current?.close().catch(() => undefined);
  }
  browser = launchBrowser();
  return browser;
};

// プロキシの内側では名前をプロキシが引くので、手元で引けない名前を止めない（literal の私的なアドレス・localhost は止める）。
const behindProxy = proxyFromEnv(process.env) !== undefined;
const allowPrivate = process.env.JSONUI_MCP_ALLOW_PRIVATE === "1";

// 配信に下書きを置く道具は、JSONUI_HOSTING_URL があるときだけ出す。読めなければ道具を出さずに理由をログに出す。
const hostingConfig = hostingFromEnv(process.env);
if (hostingConfig?.ok === false) console.error(`jsonui-mcp: ${hostingConfig.error}（下書きを置く道具は出さない）`);
const hosting = hostingConfig?.ok === true ? hostingConfig.value : undefined;

// 状態をたどる道具は jsonui-test.jar があるときだけ出す。無ければ道具を出さずに理由をログに出す。
const exploreRuntime = exploreRuntimeFromEnv(process.env, REPO_ROOT);
if (!exploreRuntime.ok) console.error(`jsonui-mcp: ${exploreRuntime.error}（状態をたどる道具は出さない）`);

const server = createServer(
  {
    render: async (request) => renderSnapshot(await getBrowser(), { ...request, behindProxy }),
    picture: async (request) => renderPicture(await getBrowser(), { ...request, allowPrivate, behindProxy }),
    allowPrivate,
    hosting,
    explore: exploreRuntime.ok ? (request) => exploreScreen(exploreRuntime.value, request) : undefined,
  },
  version ?? "0.0.0",
);

const shutdown = async (): Promise<void> => {
  const current = browser === null ? null : await browser.catch(() => null);
  await current?.close().catch(() => undefined);
  await server.close().catch(() => undefined);
  process.exit(0);
};
process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());
process.stdin.on("end", () => void shutdown());

await server.connect(new StdioServerTransport());
console.error("jsonui-mcp: 標準入出力で待っている");
