// カウントダウンを env.now からの残りを出す式に写す（#787）。test/html/countdown.html を Chromium で描いた結果を取り込み、
// 式をエディタのプレビューの評価器で、いくつかの今の時刻について評価して確かめる。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { countdown } from "../src/html-countdown.ts";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";
import type { Json, JsonObject } from "../src/json.ts";
import { resolve } from "../src/sample.ts";
import { createValidator } from "../src/validate.ts";

const validate = createValidator(JSON.parse(readFileSync(join(import.meta.dirname, "..", "..", "..", "schema", "jsonui.schema.json"), "utf8")) as Json);
const DEADLINE = 1798729200000;
const S = 1000;
const M = 60 * S;
const H = 60 * M;
const D = 24 * H;

/** 描いた結果を、締め切りの `left` ミリ秒前に読んだことにして取り込む。 */
function imported(left: number) {
  const box = JSON.parse(readFileSync(join(import.meta.dirname, "html", "countdown.snapshot.json"), "utf8")) as SnapshotBox;
  box.capturedAt = DEADLINE - left;
  return htmlToDocument(box);
}
function texts(doc: unknown): string[] {
  const out: string[] = [];
  const walk = (v: unknown): void => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v !== null && typeof v === "object") {
      const t = ((v as JsonObject).props as JsonObject | undefined)?.text;
      if (typeof t === "string") out.push(t);
      Object.values(v as JsonObject).forEach(walk);
    }
  };
  walk(doc);
  return out;
}
const at = (text: string, now: number): Json | undefined => resolve(text, { env: { now } });

test("別々の箱の日・時・分・秒は、それぞれ残りの式にし、1 秒ごとに進んで 0 で止まる", () => {
  const { document, warnings } = imported(3 * D + 4 * H + 5 * M + 6 * S);
  assert.deepEqual(validate(document), []);
  const all = texts(document);
  const digits = all.slice(1, 9).filter((_, i) => i % 2 === 0);
  assert.equal(digits.length, 4);
  const shown = (now: number) => digits.map((t) => at(t, now)).join(" ");
  assert.equal(shown(DEADLINE - (3 * D + 4 * H + 5 * M + 6 * S)), "03 04 05 06");
  assert.equal(shown(DEADLINE - (3 * D + 4 * H + 5 * M + 5 * S)), "03 04 05 05");
  assert.equal(shown(DEADLINE - (10 * D + 1 * S)), "10 00 00 01");
  assert.equal(shown(DEADLINE - 999), "00 00 00 00");
  assert.equal(shown(DEADLINE), "00 00 00 00");
  assert.equal(shown(DEADLINE + H), "00 00 00 00");
  // 単位の字はそのまま。
  assert.deepEqual(all.slice(1, 9).filter((_, i) => i % 2 === 1), ["日", "時間", "分", "秒"]);
  assert.ok(warnings.some((w) => w.path.endsWith("div.timer") && w.message.startsWith("カウントダウンを、締め切りまでの残りを env.now から出す式にした")), JSON.stringify(warnings));
  // 残りと合わない文字（ほかの 2 つ）は、描いたときの数字のまま。
  assert.ok(all.includes("残り 12:34:56"));
  assert.ok(all.includes("あと2日3時間4分5秒"));
  assert.ok(warnings.some((w) => w.message.includes("描いた数字が締め切りまでの残りと合わない") && w.message.endsWith("（2 か所）")), JSON.stringify(warnings));
});

test("1 つの文字の中の 時:分:秒 は、数字だけを式にする（時は日で割った余りでなく全部）", () => {
  const { document } = imported(12 * H + 34 * M + 56 * S);
  const [text] = texts(document).filter((t) => t.startsWith("残り ") && t.includes("env.now"));
  assert.ok(text !== undefined, JSON.stringify(texts(document)));
  assert.equal(at(text, DEADLINE - (12 * H + 34 * M + 56 * S)), "残り 12:34:56");
  assert.equal(at(text, DEADLINE - (30 * H + 1 * S)), "残り 30:00:01");
  assert.equal(at(text, DEADLINE + S), "残り 00:00:00");
});

test("「2日3時間4分5秒」の形は、字を残して数字を式にする。描いたとおり 0 で埋めない", () => {
  const { document } = imported(2 * D + 3 * H + 4 * M + 5 * S);
  const [text] = texts(document).filter((t) => t.startsWith("あと") && t.includes("env.now"));
  assert.ok(text !== undefined, JSON.stringify(texts(document)));
  assert.equal(at(text, DEADLINE - (2 * D + 3 * H + 4 * M + 5 * S)), "あと2日3時間4分5秒");
  assert.equal(at(text, DEADLINE - (12 * D + 13 * H + 14 * M + 15 * S)), "あと12日13時間14分15秒");
});

test("時差の無い締め切りは読まない。描いた数字との食い違いは 10 秒と最小の単位まで許す", () => {
  const { document } = imported(1 * H + 2 * M + 3 * S);
  assert.ok(texts(document).includes("残り 01:02:03"));
  const box = (text: string): SnapshotBox => ({ tag: "p", name: "p", kind: "text", text, x: 0, y: 0, width: 100, height: 20, style: {}, children: [], deadline: DEADLINE });
  const left = 5 * M;
  assert.ok("texts" in countdown(box("05:00"), DEADLINE - left - 11 * S + 1));
  assert.ok("texts" in countdown(box("05:00"), DEADLINE - left - 11 * S));
  assert.ok("reason" in countdown(box("05:00"), DEADLINE - left - 11 * S - 1));
  assert.ok("reason" in countdown(box("05:00"), undefined));
  assert.ok("reason" in countdown(box("お知らせ"), DEADLINE - left));
});
