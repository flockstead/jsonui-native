// 画面の状態をたどる検査（docs/spec/screen-explore.md）を MCP から回す（#1354）。探索器は Kotlin・Swift のコアにだけあるので、
// jsonui-test.jar の explore を子のプロセスで呼ぶ（jar・両実装と同じ判定）。画面・データの契約・部品の束は一時のフォルダに書いて渡す。

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { Json } from "../../editor/src/json.ts";
import { fail, ok, type Result } from "../../editor/src/result.ts";

/** 1 回の探索の時間切れ（ミリ秒）。jar は 1 画面 60 秒で打ち切るので、立ち上げの分を足す。 */
export const EXPLORE_TIMEOUT_MS = 90_000;

/** 出力の大きさの上限（文字）。見つけたものにテストが付くので大きくなりうる。 */
const MAX_OUTPUT_CHARS = 20_000_000;

/** 上限（jar の --max-depth・--max-states・--max-runs）。 */
export interface ExploreLimits {
  maxDepth?: number;
  maxStates?: number;
  maxRuns?: number;
}

export interface ExploreRequest {
  screen: Json;
  data?: Json;
  componentLibrary?: Json;
  /** 初めの様子（`{state?, data?, env?}`。画面のテストの given と同じ重ね方）。 */
  given?: Json;
  limits?: ExploreLimits;
}

export interface ExploreStep {
  node: string | null;
  location: string;
  event: string;
  outcomes: string[];
  value: Json;
}

export interface ExploreFinding {
  kind: string;
  code: string;
  location: string;
  message: string;
  steps: ExploreStep[];
  test: Json;
}

export interface ExploreOutcome {
  findings: ExploreFinding[];
  states: number;
  truncated: boolean;
  /** 当たった上限の名前（maxDepth・maxStates・maxRuns のこの順）。上げる上限の手がかり。 */
  truncatedBy: string[];
  /** 値の候補を作れず、どの状態でも値を入れなかった入力部品（その先はたどっていない）。 */
  notExplored: ExploreSkippedInput[];
  timedOut: boolean;
}

/** 値を入れなかった入力部品 1 つ。reason は range（範囲の slider・calendar）・noBind・noValues。 */
export interface ExploreSkippedInput {
  node: string | null;
  location: string;
  reason: string;
}

/** 子のプロセスを走らせる（テストでは偽物にできる）。 */
export type ProcessRunner = (command: string, args: readonly string[], timeoutMs: number) => Promise<{ code: number | null; stdout: string; stderr: string }>;

export interface ExploreRuntime {
  java: string;
  jar: string;
}

/**
 * jar と Java を探す。jar は JSONUI_TEST_JAR、無ければリポジトリの kotlin/jsonui-test-cli/build/libs/jsonui-test.jar。
 * Java は JSONUI_JAVA、無ければ PATH の java（在るかは道具を呼ぶまで分からない）。jar が無ければ理由を返す。
 */
export function exploreRuntimeFromEnv(env: NodeJS.ProcessEnv, repoRoot: string): Result<ExploreRuntime> {
  const jar = env.JSONUI_TEST_JAR !== undefined && env.JSONUI_TEST_JAR !== "" ? resolve(env.JSONUI_TEST_JAR) : join(repoRoot, "kotlin", "jsonui-test-cli", "build", "libs", "jsonui-test.jar");
  if (!existsSync(jar)) return fail(`jsonui-test.jar が無い（${jar}）。(cd kotlin && ./gradlew :jsonui-test-cli:cliJar) で作るか JSONUI_TEST_JAR で指す`);
  const java = env.JSONUI_JAVA !== undefined && env.JSONUI_JAVA !== "" ? env.JSONUI_JAVA : "java";
  return ok({ java, jar });
}

/** 画面 1 つの状態をたどる。jar が引数・ファイルの誤り（終わりの番号 2）で止まったら error。 */
export async function exploreScreen(runtime: ExploreRuntime, request: ExploreRequest, run: ProcessRunner = runProcess): Promise<Result<ExploreOutcome>> {
  const dir = await mkdtemp(join(tmpdir(), "jsonui-explore-"));
  try {
    const screens = join(dir, "screens");
    await mkdir(screens);
    await writeFile(join(screens, "screen.json"), JSON.stringify(request.screen));
    const args = ["-jar", runtime.jar, "explore", screens, "--json"];
    if (request.data !== undefined) {
      await writeFile(join(dir, "data.json"), JSON.stringify(request.data));
      args.push("--data", join(dir, "data.json"));
    }
    if (request.componentLibrary !== undefined) {
      await writeFile(join(dir, "library.json"), JSON.stringify(request.componentLibrary));
      args.push("--component-library", join(dir, "library.json"));
    }
    if (request.given !== undefined) {
      await writeFile(join(dir, "given.json"), JSON.stringify(request.given));
      args.push("--given", join(dir, "given.json"));
    }
    const limits = request.limits ?? {};
    if (limits.maxDepth !== undefined) args.push("--max-depth", String(limits.maxDepth));
    if (limits.maxStates !== undefined) args.push("--max-states", String(limits.maxStates));
    if (limits.maxRuns !== undefined) args.push("--max-runs", String(limits.maxRuns));
    const result = await run(runtime.java, args, EXPLORE_TIMEOUT_MS);
    if (result.code !== 0 && result.code !== 1) {
      const detail = stripJavaNoise(result.stderr) || `終わりの番号 ${result.code ?? "なし（時間切れか止められた）"}`;
      return fail(result.code === 2 ? detail.replaceAll(screens, "画面").replaceAll(dir, "") : `jsonui-test.jar の explore が失敗した: ${detail}`);
    }
    return parseExploreOutput(result.stdout);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** jar の --json の出力（{screens: [...]}）から 1 画面の結果を読む。 */
export function parseExploreOutput(stdout: string): Result<ExploreOutcome> {
  const line = stdout.split("\n").find((l) => l.startsWith("{"));
  if (line === undefined) return fail("jsonui-test.jar の explore の出力に JSON が無い");
  let parsed: unknown;
  try {
    parsed = JSON.parse(line);
  } catch {
    return fail("jsonui-test.jar の explore の出力が JSON として読めない");
  }
  const screen = (parsed as { screens?: unknown[] }).screens?.[0] as Partial<ExploreOutcome> | undefined;
  if (screen === undefined) return fail("画面として読めない（ルートに body か type が要る）");
  const truncatedBy = Array.isArray(screen.truncatedBy) ? screen.truncatedBy.filter((name): name is string => typeof name === "string") : [];
  const notExplored = Array.isArray(screen.notExplored) ? screen.notExplored : [];
  return ok({ findings: screen.findings ?? [], states: screen.states ?? 0, truncated: screen.truncated === true, truncatedBy, notExplored, timedOut: screen.timedOut === true });
}

/** JAVA_TOOL_OPTIONS などを読んだという JVM の知らせの行を除く。 */
function stripJavaNoise(stderr: string): string {
  return stderr
    .split("\n")
    .filter((l) => l.trim() !== "" && !l.startsWith("Picked up "))
    .join("\n")
    .trim();
}

/** 子のプロセスを走らせて、終わりの番号と出力を返す。時間切れなら止めて code null。 */
export const runProcess: ProcessRunner = (command, args, timeoutMs) =>
  new Promise((done) => {
    const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
      if (stdout.length < MAX_OUTPUT_CHARS) stdout += chunk;
    });
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
      if (stderr.length < 100_000) stderr += chunk;
    });
    const timer = setTimeout(() => child.kill("SIGKILL"), timeoutMs);
    child.on("error", (e) => {
      clearTimeout(timer);
      done({ code: null, stdout, stderr: `${command} を起動できない（${e.message}）。Java 17 以上を入れるか JSONUI_JAVA で指す` });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      done({ code, stdout, stderr });
    });
  });
