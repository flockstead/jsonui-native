// 画面ドキュメントを、エディタのキャンバスと同じ見本の描画で絵にする（#1262）。エディタの src/preview-page.tsx を
// `pnpm --filter jsonui-editor run build:preview` でまとめた dist-preview/preview.js を Chromium に読ませて撮る。
// 見た目の正は実機（ScreenPreview は仕様の既定値に合わせた見本）。画面の画像は届け先の制限（guard.ts）を通して読む。

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Browser } from "playwright-core";
import type { Json } from "../../editor/src/json.ts";
// window.renderSduiNative の型（描画のページと同じもの）。
import type {} from "../../editor/src/preview-api.ts";
import { guardRequests, type GuardOptions } from "./browser.ts";
import { decodeImages } from "./prepare.ts";

/** まとめた見本の描画のスクリプト。 */
export const PREVIEW_SCRIPT = join(import.meta.dirname, "..", "..", "editor", "dist-preview", "preview.js");
/** 枠の大きさ（エディタのキャンバスの枠と同じ）。 */
const WIDTH = 390;
const HEIGHT = 844;
/** 1 回に撮る枚数の上限。 */
export const MAX_PAGES = 8;
/** 画像を待つ上限（ミリ秒）。 */
const IMAGE_TIMEOUT = 5000;
/** 1 回の撮影全体の上限（ミリ秒）。 */
const PICTURE_TIMEOUT = 60000;

export interface PictureRequest extends GuardOptions {
  document: Json;
  platform: "ios" | "android";
  scheme: "light" | "dark";
  theme: Json | null;
  componentLibrary: Json | null;
  /** 式の `env` に入れる値（無ければ env を読む式は目印で描く）。 */
  env?: Json | null;
  /** 撮る枚数。2 枚以上なら、画面の中のいちばん長いスクロールを 1 画面ずつ送って撮る。 */
  pages: number;
}

export interface PictureResult {
  /** PNG の絵（1 画面ずつ）。 */
  images: Buffer[];
  notes: string[];
}

/** 見本の描画のスクリプトを読む。まだまとめていなければ、まとめ方を添えて投げる。 */
function previewScript(): string {
  if (!existsSync(PREVIEW_SCRIPT)) throw new Error("見本の描画がまだまとまっていない。リポジトリの直下で `pnpm --filter jsonui-editor run build:preview` を回す");
  return readFileSync(PREVIEW_SCRIPT, "utf8");
}

/** 画面を描いて撮る。 */
export async function renderPicture(browser: Browser, request: PictureRequest): Promise<PictureResult> {
  const script = previewScript();
  const context = await browser.newContext({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: 1, serviceWorkers: "block", acceptDownloads: false, locale: "ja-JP", colorScheme: request.scheme });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`撮影が ${PICTURE_TIMEOUT / 1000} 秒で終わらなかった`)), PICTURE_TIMEOUT);
  });
  try {
    return await Promise.race([shoot(context, script, request), deadline]);
  } finally {
    clearTimeout(timer);
    await context.close().catch(() => undefined);
  }
}

async function shoot(context: Awaited<ReturnType<Browser["newContext"]>>, script: string, request: PictureRequest): Promise<PictureResult> {
  const notes: string[] = [];
  await guardRequests(context, request);
  const page = await context.newPage();
  await page.setContent(
    `<!doctype html><html lang="ja"><head><meta charset="utf-8"><style>body{margin:0;font-family:-apple-system,BlinkMacSystemFont,"Hiragino Sans","Noto Sans JP","Noto Sans CJK JP",system-ui,sans-serif}</style></head><body><div id="root"></div></body></html>`,
  );
  await page.addScriptTag({ content: script });
  const failed = await page.evaluate(
    (input) => {
      try {
        const render = window.renderSduiNative;
        if (render === undefined) return "描画のページが読み込めていない（renderSduiNative が無い）";
        render(JSON.parse(input));
        return null;
      } catch (e) {
        return String(e);
      }
    },
    // 渡す値は JSON の文字にする（画面の JSON の型を evaluate の引数の型に通すと、型の検査が深くなりすぎる）。
    JSON.stringify({ document: request.document, platform: request.platform, scheme: request.scheme, theme: request.theme, componentLibrary: request.componentLibrary, env: request.env ?? null }),
  );
  if (failed !== null) throw new Error(`描けなかった: ${failed}`);
  const root = page.locator("#root");
  const images: Buffer[] = [];
  for (let index = 0; index < request.pages; index++) {
    const waited = await Promise.race([page.evaluate(decodeImages).then(() => true), new Promise<false>((resolve) => setTimeout(() => resolve(false), IMAGE_TIMEOUT))]);
    if (!waited) notes.push(`${index + 1} 枚目：画像の読み込みを ${IMAGE_TIMEOUT / 1000} 秒で打ち切った`);
    images.push(await root.screenshot({ type: "png", animations: "disabled" }));
    if (index + 1 >= request.pages) break;
    // いちばん長いスクロールを 1 画面ぶん送る。もう送れなければやめる。
    // 自分でスクロールする縦の list・grid（見本の描画が data-sdui-scroll の印を付ける。枠は切るだけ）も送る（#1507）。
    const moved = await page.evaluate(() => {
      const scrollers = Array.from(document.querySelectorAll<HTMLElement>("#root *")).filter((el) => el.scrollHeight > el.clientHeight + 1 && (el.dataset.sduiScroll === "vertical" || /(auto|scroll)/.test(getComputedStyle(el).overflowY)));
      const longest = scrollers.sort((a, b) => b.scrollHeight - a.scrollHeight)[0];
      if (longest === undefined) return null;
      const before = longest.scrollTop;
      longest.scrollTop = before + longest.clientHeight;
      return { moved: longest.scrollTop > before, shown: Number(longest.dataset.sduiShown ?? 0), more: Number(longest.dataset.sduiMore ?? 0) };
    });
    if (moved !== null && moved.more > 0 && !notes.some((n) => n.startsWith("送った list"))) notes.push(`送った list は見本なので項目を ${moved.shown} 個まで描いた（残り ${moved.more} 個は描いていない）`);
    if (moved === null || !moved.moved) {
      if (index === 0) notes.push("縦にスクロールする所が無いので 1 枚だけ撮った");
      break;
    }
  }
  return { images, notes };
}
