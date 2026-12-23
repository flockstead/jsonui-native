// clip・clip-path で描く所が無くなる要素（sr-only の書き方）は、描かれていないとして読まない（#791）。
// test/html/hidden.html を Chromium で描いた結果（hidden.snapshot.json。描き直しは scripts/html-snapshots.ts）で、境目（0・1px・50%）を確かめる。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";

const snapshot = JSON.parse(readFileSync(join(import.meta.dirname, "html", "hidden.snapshot.json"), "utf8")) as SnapshotBox;
const texts = (value: unknown): string[] => [...JSON.stringify(value).matchAll(/"text":\s*"([^"]*)"/g)].map((m) => m[1] ?? "");

test("描く所が 0 になる clip・clip-path の要素は子ごと読まず、1px でも残る・効かない書き方は読む", () => {
  assert.deepEqual(texts(snapshot), ["本文", "見せる-rect1px", "見せる-rectauto", "見せる-static", "見せる-inset49", "見せる-inset9px", "見せる-circle1"]);
  // absolute の要素は重ねる層として後ろに並ぶので、順は比べない。
  assert.deepEqual(texts(htmlToDocument(snapshot).document).sort(), texts(snapshot).sort());
});
