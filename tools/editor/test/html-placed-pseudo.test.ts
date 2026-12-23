// 開閉の見出しの右端に absolute で置いた ::after の「＋」。前は文の続きとして「企業情報+」とつなぎ、＋が文字のすぐ後ろに出ていた。
// test/html/placed-pseudo.html を Chromium で描いた結果（placed-pseudo.snapshot.json。描き直しは scripts/html-snapshots.ts）で確かめる。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";

const snapshot = JSON.parse(readFileSync(join(import.meta.dirname, "html", "placed-pseudo.snapshot.json"), "utf8")) as SnapshotBox;
const texts = (value: unknown): string[] => [...JSON.stringify(value).matchAll(/"text":\s*"([^"]*)"/g)].map((m) => JSON.parse(`"${m[1] ?? ""}"`) as string);

test("要素の absolute の疑似要素の文字は、描いた位置の absolute の文字にする", () => {
  const toggle = snapshot.children[0]!;
  const plus = toggle.children.find((c) => c.name.endsWith("::after"))!;
  assert.equal(plus.text, "+");
  assert.equal(plus.style.position, "absolute");
  assert.ok(plus.x + plus.width > toggle.x + toggle.width - 20, "右端");
  assert.ok(toggle.children.some((c) => c.text === "企業情報"));
});

test("取り込むと見出しと＋は別の文字。absolute でない疑似要素は今までどおりつなぐ", () => {
  const out = texts(htmlToDocument(snapshot).document);
  assert.ok(out.includes("企業情報") && out.includes("サポート") && out.includes("+"), out.join(" / "));
  assert.ok(!out.some((t) => t.includes("企業情報+")));
  assert.ok(out.includes("30%OFF"));
});
