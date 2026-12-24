// ページを Chromium で描いて、エディタと同じ読み取り（snapshotBody）で箱の木を取る。
// 幅はエディタ・一括変換の道具と同じ 390。ブラウザは入れない：環境変数の実行ファイル → Playwright が入れたもの → 端末の Chrome の順に探す。

import { chromium, type Browser, type BrowserContext, type Page, type Route } from "playwright-core";
import { SNAPSHOT_STYLES } from "../../editor/src/html-import.ts";
import { SNAPSHOT_WIDTH, snapshotBody } from "../../editor/src/html-snapshot.ts";
import { readWiderColumns } from "../../editor/src/html-snapshot-columns.ts";
import { checkUrl, proxyFromEnv, requestPolicy } from "./guard.ts";
import { clickDismissButtons, decodeImages, freezeMotion, hideCoveringLayers, hideOffscreenLayers, scrollStops } from "./prepare.ts";

/** 描く窓の高さ（スマホの縦の画面）。 */
const VIEWPORT_HEIGHT = 844;
/** スマホの Safari の名乗り（Playwright の iPhone の端末の設定と同じ形）。 */
const MOBILE_USER_AGENT = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
/** 画像の読み込みを待つ上限（ミリ秒）。エディタの LOAD_TIMEOUT と同じ。 */
const IMAGE_TIMEOUT = 5000;
/** ページを開くのを待つ上限（ミリ秒）。 */
const NAVIGATION_TIMEOUT = 45000;
/** 1 回の取り込み全体の上限（ミリ秒）。ページの JS が evaluate を止めても、ここで枠ごと捨てる。 */
const RENDER_TIMEOUT = 120000;
/** 下まで送る位置の数の上限（700px ずつで 40000px まで）。ページが Math などを差し替えても、Node の側で切る。 */
const MAX_SCROLL_STOPS = 60;
/** 読み込みを通すかの判定（差し替えが無ければ届け先の制限）。 */
const policyOf = (request: GuardOptions): ((raw: string) => Promise<"allow" | "block">) =>
  request.policy ?? requestPolicy(request.allowPrivate, undefined, { behindProxy: request.behindProxy });

/** こちらでたどるリダイレクトの数の上限（Chromium と同じ 20）。 */
const MAX_REDIRECTS = 20;
/** ページ由来の名前（ボタンの文字・id・class）をメモに書くときの長さの上限。 */
const MAX_PAGE_TEXT = 60;

export interface RenderRequest {
  /** 開くページの URL（http・https）。`html` と片方だけ。 */
  url?: string;
  /** 取り込む HTML。`baseUrl` があれば、その URL に置いたページとして開く（相対の画像・CSS が読める）。 */
  html?: string;
  baseUrl?: string;
  /** ページの JS を動かすか（既定 true。エディタの既定と同じ）。 */
  scripts: boolean;
  /** 窓・クッキーの帯を閉じるか（既定 true）。 */
  dismissPopups: boolean;
  /** 手元の機械・私的なアドレスを開いてよいか。 */
  allowPrivate: boolean;
  /** プロキシ越しに読むか（名前を手元で引けないので、引けない名前を止めない）。 */
  behindProxy?: boolean;
  /** 読み込みを通すかの判定（テストで差し替える。無ければ requestPolicy(allowPrivate)）。 */
  policy?: (raw: string) => Promise<"allow" | "block">;
}

/** 読み込みの届け先の制限に要るもの（RenderRequest の一部。見本の絵を撮るときも使う）。 */
export type GuardOptions = Pick<RenderRequest, "allowPrivate" | "behindProxy" | "policy">;

export interface RenderResult {
  /** snapshotBody が返した箱の木の JSON（まだ検査していない）。 */
  json: string;
  /** 開いたページの URL（相対の URL を解く元。setContent のときは undefined）。 */
  pageUrl?: string;
  notes: string[];
}

/**
 * Chromium を立ち上げる。`SDUI_MCP_CHROMIUM` に実行ファイルの場所があればそれ、無ければ Playwright の入れたもの、それも無ければ端末の Chrome。
 * 信用できないページの JS を動かすので、Chromium のサンドボックスを付ける。サンドボックスが立たない環境（root で動くコンテナなど）だけ、
 * `SDUI_MCP_NO_SANDBOX=1` で明示して外す。
 */
export async function launchBrowser(env: NodeJS.ProcessEnv = process.env): Promise<Browser> {
  const chromiumSandbox = env.SDUI_MCP_NO_SANDBOX !== "1";
  // 環境変数のプロキシを Chromium に渡す（Playwright の Chromium は自分では読まない）。
  const proxy = proxyFromEnv(env);
  const executablePath = env.SDUI_MCP_CHROMIUM;
  if (executablePath !== undefined && executablePath !== "") return chromium.launch({ executablePath, chromiumSandbox, proxy });
  try {
    return await chromium.launch({ chromiumSandbox, proxy });
  } catch (first) {
    try {
      return await chromium.launch({ channel: "chrome", chromiumSandbox, proxy });
    } catch {
      throw new Error(
        `Chromium が立ち上がらない。SDUI_MCP_CHROMIUM に実行ファイルの場所を書くか、Chrome を入れるか、\`pnpm --filter sdui-mcp exec playwright-core install chromium\` で入れる。サンドボックスが立たない環境なら SDUI_MCP_NO_SANDBOX=1（${String(first).split("\n")[0]}）`,
      );
    }
  }
}

/** ページを描いて箱の木を読む。 */
export async function renderSnapshot(browser: Browser, request: RenderRequest): Promise<RenderResult> {
  const notes: string[] = [];
  let target: URL | undefined;
  if (request.url !== undefined && request.baseUrl !== undefined) throw new Error("baseUrl は html と一緒に渡す（url のときは開いたページの URL を使う）");
  if (request.url !== undefined) {
    const checked = checkUrl(request.url, request.allowPrivate);
    if (!checked.ok) throw new Error(checked.error);
    target = checked.value;
  } else if (request.baseUrl !== undefined) {
    const checked = checkUrl(request.baseUrl, request.allowPrivate);
    if (!checked.ok) throw new Error(`baseUrl: ${checked.error}`);
    target = checked.value;
    target.hash = "";
  }
  // 開く先が止める先なら、ブラウザの「ERR_BLOCKED_BY_CLIENT」ではなく理由を返す。
  if (target !== undefined && (await policyOf(request)(target.href)) === "block") {
    throw new Error(
      `${target.hostname} は開かない：手元の機械・私的なアドレスに向いているか、名前を引けない（プロキシの内側なら HTTPS_PROXY を設定する。自分の開発中のサイトなら SDUI_MCP_ALLOW_PRIVATE=1）`,
    );
  }
  const context = await browser.newContext({
    viewport: { width: SNAPSHOT_WIDTH, height: VIEWPORT_HEIGHT },
    deviceScaleFactor: 1,
    // サーバがスマホ向けのページを返すよう、名乗りはスマホのブラウザにする。isMobile は付けない：付けると viewport の meta の無いページを
    // 幅 980 で組むので、エディタ（幅 390 の枠）と違う形になる。
    userAgent: MOBILE_USER_AGENT,
    javaScriptEnabled: request.scripts,
    // Service Worker は読み込みを横取りして下の届け先の制限をくぐれるので止める。
    serviceWorkers: "block",
    // ダウンロード・権限の窓は出さない。
    acceptDownloads: false,
    locale: "ja-JP",
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`取り込みが ${RENDER_TIMEOUT / 1000} 秒で終わらなかった`)), RENDER_TIMEOUT);
  });
  try {
    return await Promise.race([read(context, request, target, notes), deadline]);
  } finally {
    clearTimeout(timer);
    // 時間切れのときも枠を閉じる（止まった evaluate はこれで捨てられる）。
    await context.close().catch(() => undefined);
  }
}

async function read(context: BrowserContext, request: RenderRequest, target: URL | undefined, notes: string[]): Promise<RenderResult> {
  {
    await guardRequests(context, request);
    const page = await context.newPage();
    if (request.html !== undefined) {
      if (target !== undefined) {
        // baseUrl の場所にこの HTML を置いたことにして開く（その URL だけ差し替え、画像・CSS は本物を読む）。
        const html = request.html;
        const href = target.href;
        await page.route((u) => u.href === href, (route) => route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: html }), { times: 1 });
        await open(page, href, notes);
      } else {
        await page.setContent(request.html, { waitUntil: "load", timeout: NAVIGATION_TIMEOUT }).catch((e: unknown) => {
          notes.push(`読み込みが終わる前に読んだ（${String(e).split("\n")[0]}）`);
        });
        if (/\b(?:src|href)\s*=\s*["']?(?!https?:|data:|#|mailto:|tel:)[^"'\s>]/i.test(request.html)) notes.push("相対の URL がある。baseUrl を渡さないと画像・CSS が読めない");
      }
    } else if (target !== undefined) {
      await open(page, target.href, notes);
    } else {
      throw new Error("url か html のどちらかを渡す");
    }
    await prepare(page, request, notes);
    const decoded = page.evaluate(decodeImages).then(() => true, () => true);
    if (!(await Promise.race([decoded, sleep(IMAGE_TIMEOUT).then(() => false)]))) notes.push(`画像の読み込みを ${IMAGE_TIMEOUT / 1000} 秒で打ち切った`);
    const json = await page.evaluate(`JSON.stringify((${snapshotBody.toString()})(document, ${JSON.stringify(SNAPSHOT_STYLES)}, ${readWiderColumns.toString()}))`);
    if (typeof json !== "string") throw new Error("ページから箱の木が返らなかった");
    // 相対の URL を解く元。リダイレクトをこちらでたどったときは <base> がたどった先を指す。
    const url = await page.evaluate(() => document.baseURI).catch(() => page.url());
    return { json, pageUrl: typeof url === "string" && /^https?:/.test(url) ? url : undefined, notes };
  }
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

async function open(page: Page, href: string, notes: string[]): Promise<void> {
  try {
    await page.goto(href, { waitUntil: "load", timeout: NAVIGATION_TIMEOUT });
  } catch (e) {
    // load を待ちきれないページ（広告・計測が読み終わらない）は、DOM ができた所で読む。
    notes.push(`load を待ちきれず DOM ができた所で読んだ（${String(e).split("\n")[0]}）`);
    await page.goto(href, { waitUntil: "domcontentloaded", timeout: NAVIGATION_TIMEOUT });
  }
}

/** 窓を閉じ、遅れて読む中身を出し、動きを止め、窓の外の層を隠す。JS を止めたページでも Playwright の evaluate は動くが、ページのタイマーは動かないので、待つのは Node の側でする。 */
async function prepare(page: Page, request: RenderRequest, notes: string[]): Promise<void> {
  const step = async <T>(name: string, run: () => Promise<T>): Promise<T | undefined> => {
    try {
      return await run();
    } catch (e) {
      notes.push(`${name} に失敗した（${String(e).split("\n")[0]}）`);
      return undefined;
    }
  };
  if (request.scripts) await page.waitForTimeout(2000);
  const dismiss = async (): Promise<void> => {
    if (!request.dismissPopups) return;
    await page.keyboard.press("Escape").catch(() => undefined);
    const clicked = (await step("窓を閉じる", () => page.evaluate(clickDismissButtons))) ?? [];
    await page.waitForTimeout(800);
    const hidden = (await step("覆う層を隠す", () => page.evaluate(hideCoveringLayers))) ?? [];
    if (pageTexts(clicked).length > 0) notes.push(`窓・帯のボタンを押した（ページの文字）: ${pageTexts(clicked).join(" ")}`);
    if (pageTexts(hidden).length > 0) notes.push(`画面を覆う層を隠した（ページの名前）: ${pageTexts(hidden).join(" ")}`);
  };
  await dismiss();
  await step("下まで送る", async () => {
    const stops = await page.evaluate(scrollStops);
    for (const y of (Array.isArray(stops) ? stops : []).filter((v): v is number => typeof v === "number" && Number.isFinite(v)).slice(0, MAX_SCROLL_STOPS)) {
      await page.evaluate((top) => window.scrollTo(0, top), y);
      await page.waitForTimeout(120);
    }
    await page.evaluate(() => window.scrollTo(0, 0));
  });
  if (request.scripts) await page.waitForTimeout(2500);
  await dismiss();
  await step("動きを止める", () => page.evaluate(freezeMotion));
  const offscreen = (await step("窓の外の層を隠す", () => page.evaluate(hideOffscreenLayers))) ?? [];
  if (pageTexts(offscreen).length > 0) notes.push(`窓の外の固定の層を隠した（ページの名前）: ${pageTexts(offscreen).join(" ")}`);
  await page.waitForTimeout(300);
}

/**
 * ページ由来の文字列（ボタンの文字・id・class）をメモに書ける形にする。ページが自由に決められるので、道具が観察した事実と
 * 取り違えないよう「」で囲み、長さと数を切る。配列でない・文字でない物は捨てる。
 */
export function pageTexts(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((v): v is string => typeof v === "string" && v.trim() !== "")
    .slice(0, 10)
    .map((v) => {
      const flat = v.replace(/\s+/g, " ").trim();
      return `「${Array.from(flat).length > MAX_PAGE_TEXT ? `${Array.from(flat).slice(0, MAX_PAGE_TEXT).join("")}…` : flat}」`;
    });
}

/**
 * ページの中の読み込み（本体・画像・CSS・JS・XHR・WebSocket）を requestPolicy で見る。
 * Chromium はリダイレクトを route に見せずにたどる（fulfill で返した 3xx の先も）ので、私的なアドレスを止めるときは、
 * http・https の読み込みを Node の側でリダイレクトを追わずに取り（maxRedirects: 0）、先を 1 つずつ調べながらこちらでたどって、
 * 最後の応答をページに返す。
 */
export async function guardRequests(context: BrowserContext, request: GuardOptions): Promise<void> {
  const policy = policyOf(request);
  await context.route("**/*", async (route: Route) => {
    const raw = route.request().url();
    if ((await policy(raw)) === "block") return route.abort("blockedbyclient");
    if (request.allowPrivate || !/^https?:/i.test(raw)) return route.fallback();
    try {
      let response = await route.fetch({ maxRedirects: 0 });
      let current = raw;
      for (let hop = 0; response.status() >= 300 && response.status() < 400; hop++) {
        const location = response.headers().location;
        if (location === undefined) break;
        if (hop >= MAX_REDIRECTS) return await route.abort("failed");
        const next = new URL(location, current).href;
        if ((await policy(next)) === "block") return await route.abort("blockedbyclient");
        // 307・308 は同じ方法で送り直す。ほかは GET に変える（ブラウザと同じ）。
        const keep = response.status() === 307 || response.status() === 308;
        current = next;
        response = await route.fetch({ url: next, maxRedirects: 0, ...(keep ? {} : { method: "GET", postData: undefined }) });
      }
      if (current === raw) return await route.fulfill({ response });
      // リダイレクトをこちらでたどった応答は、最初の URL の応答としてページに返る。ページの文書なら、相対の URL がたどった先から
      // 解けるよう <base> を足す（ページの URL は最初の URL のままになる）。
      if (route.request().resourceType() === "document" && /text\/html/i.test(response.headers()["content-type"] ?? "")) {
        const body = `<base href="${current.replace(/&/g, "&amp;").replace(/"/g, "&quot;")}">${await response.text()}`;
        return await route.fulfill({ response, body });
      }
      return await route.fulfill({ response });
    } catch {
      return route.abort("failed").catch(() => undefined);
    }
  });
  await context.routeWebSocket(
    () => true,
    async (ws) => {
      if ((await policy(ws.url())) === "block") return ws.close({ code: 1008, reason: "blocked" });
      ws.connectToServer();
    },
  );
}
