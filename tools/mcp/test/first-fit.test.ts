// エディタの見本の描画の firstFit（tools/editor/src/FirstFit.tsx）が、端末と同じ共有の表（schema/samples/layout/frames.json）の枠になるか。
// 測るのはブラウザなので、本物の Chromium で確かめる（無い環境では飛ばす。picture.test.ts と同じ）。
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import type { Browser } from "playwright-core";
import { isObject, type Json, type JsonObject } from "../../editor/src/json.ts";
import { launchBrowser } from "../src/browser.ts";
import { PREVIEW_SCRIPT } from "../src/picture.ts";

type Frame = [number, number, number, number];

let browser: Browser | null = null;
let skip: string | false = false;
before(async () => {
  if (!existsSync(PREVIEW_SCRIPT)) {
    skip = "見本の描画をまとめていないので飛ばす（pnpm --filter jsonui-editor run build:preview）";
    return;
  }
  try {
    browser = await launchBrowser();
  } catch (e) {
    skip = `Chromium が立ち上がらないので飛ばす（${String(e).split("\n")[0]}）`;
  }
});
after(async () => {
  await browser?.close();
});

/** id のあるノードに、枠を見分けるための塗りを付ける。塗りの色 → id を返す。 */
function paint(node: Json, ids: Record<string, string>): void {
  if (Array.isArray(node)) return node.forEach((n) => paint(n, ids));
  if (!isObject(node)) return;
  if (typeof node.id === "string" && typeof node.type === "string") {
    const n = Object.keys(ids).length + 1;
    ids[`rgb(1, 2, ${n})`] = node.id;
    node.props = { ...(isObject(node.props) ? node.props : {}), background: `#0102${n.toString(16).padStart(2, "0")}` };
  }
  Object.values(node).forEach((v) => paint(v as Json, ids));
}

test("firstFit の枠は端末の表と同じ", async (t) => {
  if (skip !== false || browser === null) return t.skip(String(skip));
  const table = JSON.parse(readFileSync(join(import.meta.dirname, "..", "..", "..", "schema", "samples", "layout", "frames.json"), "utf8")) as {
    width: number;
    height: number;
    cases: Array<{ name: string; document: { body: JsonObject }; frames: Record<string, Frame>; absent?: string[] }>;
  };
  // 項目の無い list は、エディタでは編集のために場所を取って見せるので外す。
  const cases = table.cases.filter((c) => c.name.startsWith("firstFit") && !c.name.includes("draws nothing"));
  assert.ok(cases.length >= 17, String(cases.length));
  const wrong: string[] = [];
  for (const { name, document: screen, frames, absent } of cases) {
    const ids: Record<string, string> = {};
    paint(screen.body, ids);
    screen.body.props = { ...(screen.body.props as JsonObject), width: table.width, height: table.height };
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.setContent('<!doctype html><style>body{margin:0}</style><div id="root"></div>');
    await page.addScriptTag({ content: readFileSync(PREVIEW_SCRIPT, "utf8") });
    const input = JSON.stringify({ document: screen, platform: "android", scheme: "light", theme: null, componentLibrary: null, env: null });
    await page.evaluate((text) => window.renderSduiNative?.(JSON.parse(text)), input);
    await page.waitForFunction(() => (document.querySelector("#root")?.childElementCount ?? 0) > 0);
    const drawn = await page.evaluate((colors) => {
      const out: Record<string, number[]> = {};
      for (const el of Array.from(document.querySelectorAll("#root *"))) {
        const id = colors[getComputedStyle(el).backgroundColor];
        const r = el.getBoundingClientRect();
        if (id !== undefined && r.width > 0 && r.height > 0) out[id] ??= [r.x, r.y, r.width, r.height];
      }
      return out;
    }, ids);
    await page.close();
    const [x, y] = drawn.root ?? [0, 0];
    for (const [id, want] of Object.entries(frames)) {
      // 大きさ 0 の枠は塗りが見えないので比べない。
      if (want[2] === 0 || want[3] === 0) continue;
      const got = drawn[id];
      const at = got === undefined ? null : [(got[0] as number) - (x as number), (got[1] as number) - (y as number), got[2] as number, got[3] as number];
      if (at === null || at.some((v, i) => Math.abs(v - (want[i] as number)) > 1)) wrong.push(`${name}: ${id} は ${want} のはずが ${at}`);
    }
    // 選ばれなかった候補は、描かれていないこと（候補の取り違え）。表に absent があればそれを、無ければ表に枠の無いものを見る。f は firstFit 自身で、はみ出すときは枠を表に書いていない。
    for (const id of Object.keys(drawn)) if (absent ? absent.includes(id) : id !== "root" && id !== "f" && !(id in frames)) wrong.push(`${name}: ${id} が描かれている`);
  }
  assert.deepEqual(wrong, []);
});

test("縮めて描ける文字（minimumScaleFactor）は、縮める前の大きさで入るかを測る（端末も、上限なしで測るときは縮めない）", async (t) => {
  if (skip !== false || browser === null) return t.skip(String(skip));
  const label = (text: string, background: string): JsonObject => ({ type: "text", props: { text, fontSize: 20, maxLines: 1, minimumScaleFactor: 0.5, background } });
  const drawn = async (width: number): Promise<string> => {
    const words = ["春の新作をまとめて見る", "すべて見る"];
    const line: JsonObject = { type: "row", props: { width: "fill" }, children: [label(words[0]!, "#010201"), { type: "spacer" }, label(words[1]!, "#010201")] };
    const stacked: JsonObject = { type: "column", props: { width: "fill" }, children: words.map((w) => label(w, "#010202")) };
    const screen = { body: { type: "column", props: { width }, children: [{ type: "firstFit", children: [line, stacked] }] } };
    const page = await browser!.newPage({ viewport: { width: 800, height: 844 } });
    try {
      await page.setContent('<!doctype html><style>body{margin:0}</style><div id="root"></div>');
      await page.addScriptTag({ content: readFileSync(PREVIEW_SCRIPT, "utf8") });
      const input = JSON.stringify({ document: screen, platform: "android", scheme: "light", theme: null, componentLibrary: null, env: null });
      await page.evaluate((text) => window.renderSduiNative?.(JSON.parse(text)), input);
      await page.waitForFunction(() => (document.querySelector("#root")?.childElementCount ?? 0) > 0);
      return await page.evaluate(() => {
        const seen = (color: string) => Array.from(document.querySelectorAll("#root *")).some((el) => getComputedStyle(el).backgroundColor === color && el.getBoundingClientRect().width > 0);
        return [seen("rgb(1, 2, 1)") ? "横並び" : "", seen("rgb(1, 2, 2)") ? "縦積み" : ""].join("");
      });
    } finally {
      await page.close();
    }
  };
  assert.equal(await drawn(400), "横並び");
  assert.equal(await drawn(240), "縦積み", "縮めれば入る幅でも、縮める前の大きさ（およそ 320）が入らなければ次の候補");
});
