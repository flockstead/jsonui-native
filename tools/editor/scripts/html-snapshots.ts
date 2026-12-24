// test/html の見本の HTML を Chromium で描き、取り込みのテストが読む描いた結果（*.snapshot.json）を書き直す。
// エディタの取り込みと同じ snapshotBody を使い、エディタと同じくページの JS は動かさない（読む関数は Playwright が外から流す）。
// 外の画像・地図は取りに行かない（見本は大きさを CSS で決めてあるので、描いた形は変わらない）。描き方・幅を変えたら回し直して commit する。
// 使い方: node --experimental-strip-types scripts/html-snapshots.ts
// Playwright はワークスペースの依存に入れていない（ブラウザごと大きいため）。Playwright と Chromium の入った環境
// （NODE_PATH で見える所に playwright がある環境）で回す。
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { SNAPSHOT_STYLES } from "../src/html-import.ts";
import { snapshotBody, SNAPSHOT_WIDTH } from "../src/html-snapshot.ts";
import { readWiderColumns } from "../src/html-snapshot-columns.ts";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright") as typeof import("playwright");
type Page = import("playwright").Page;
const dir = join(import.meta.dirname, "..", "test", "html");
const browser = await chromium.launch();
try {
  // 名前が .js.html の見本は、JS を動かすページ（一括変換・MCP の読み方）として読む（noscript の中身を文字のまま持つ形など）。
  const pages = new Map<boolean, Page>();
  for (const js of [false, true]) {
    const page = await browser.newPage({ viewport: { width: SNAPSHOT_WIDTH, height: 800 }, javaScriptEnabled: js });
    // 外の画像・地図は取りに行かない（大きさは CSS で決めてある）。
    await page.route("**/*", (route) => (route.request().url().startsWith("data:") ? route.continue() : route.abort()));
    pages.set(js, page);
  }
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".html")).sort()) {
    const page = pages.get(file.endsWith(".js.html"))!;
    await page.setContent(readFileSync(join(dir, file), "utf8"), { waitUntil: "load" });
    const snapshot = await page.evaluate(`(${snapshotBody.toString()})(document, ${JSON.stringify(SNAPSHOT_STYLES)}, ${readWiderColumns.toString()})`);
    writeFileSync(join(dir, file.replace(/(?:\.js)?\.html$/, ".snapshot.json")), `${JSON.stringify(snapshot, null, 1)}\n`);
    console.log(file);
  }
} finally {
  await browser.close();
}
