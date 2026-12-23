// 横並びで残りを取る子を 1 つにする（#848）。いいねの数の組と著者名の組がどちらも残りを取ると、端末・プレビューで等分に広がり、
// いいねの組が広い枠の真ん中に寄って右へずれる。test/html/one-rest.html を Chromium で描いた結果（one-rest.snapshot.json）で確かめる。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";

type Node = { type: string; props?: Record<string, unknown>; children?: Node[] };
const snapshot = JSON.parse(readFileSync(join(import.meta.dirname, "html", "one-rest.snapshot.json"), "utf8")) as SnapshotBox;
const column = (htmlToDocument(snapshot).document.body as unknown as Node).children![0]!.children!;

test("縮められた著者名の組だけが残りを取り、いいねの組は描いた幅にする", () => {
  const [likes, author] = column[0]!.children!;
  assert.equal(typeof likes!.props!.width, "number");
  assert.ok(Math.abs((likes!.props!.width as number) - 41.36) < 1, JSON.stringify(likes));
  assert.equal(author!.props!.width, "fill");
});

test("どれも伸びる（flex: 1）列は、描いた幅が少し違っても等分のまま", () => {
  assert.deepEqual(column[1]!.children!.map((c) => c.props!.width), ["fill", "fill"]);
});
