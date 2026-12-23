// 小文字を大文字の形で描く書体（font-variant-caps・font-feature-settings の small-caps 類、大文字だけの書体）の文字は大文字で取り込む。
// 文字は「Gifts for Her」でも画面には「GIFTS FOR HER」と出ていた（セールのページの見出し）。
// test/html/caps-font.html を Chromium で描いた結果（caps-font.snapshot.json。描き直しは scripts/html-snapshots.ts）で確かめる。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";

const snapshot = JSON.parse(readFileSync(join(import.meta.dirname, "html", "caps-font.snapshot.json"), "utf8")) as SnapshotBox;
const texts = (value: unknown): string[] => [...JSON.stringify(value).matchAll(/"text":\s*"([^"]*)"/g)].map((m) => JSON.parse(`"${m[1] ?? ""}"`) as string);

test("small-caps 類で描く文字は大文字にし、等幅の書体・切った指定・ふつうの文字はそのまま", () => {
  const got = texts(snapshot);
  assert.deepEqual(got, ["GIFTS FOR HER", "SHOP THE LOOK", "NEW ARRIVALS か", "Feature off", "Mono stays lower", "Plain small caps run", "BETWEEN", "BLOCK", "BLOCKS", "Normal text"]);
  // 取り込んだ画面の文字も同じ。
  assert.deepEqual(texts(htmlToDocument(snapshot).document), got);
});
