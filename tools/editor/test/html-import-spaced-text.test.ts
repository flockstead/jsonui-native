// 両端に配る横並び（justify-content: space-between）の、地の色の無い 1 行の短い文字（値段）は中身なりにし、並びは描いた幅を残す（#866）。
// 描いた幅に決めると端末の字が少し広いだけで「$2 / 8」と折れ、並びを中身なりにすると子の間の空きが消えて値段が題の隣に寄る。
// test/html/spaced-text.html を Chromium で描いた結果（spaced-text.snapshot.json）で確かめる。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";

type Node = { type: string; props?: Record<string, unknown>; children?: Node[] };
const snapshot = JSON.parse(readFileSync(join(import.meta.dirname, "html", "spaced-text.snapshot.json"), "utf8")) as SnapshotBox;
const [spaced, plain] = (htmlToDocument(snapshot).document.body as unknown as Node).children![0]!.children!;

test("両端に配る並びは描いた幅のまま、子の間に spacer を置く", () => {
  assert.equal(spaced!.props?.width, 300);
  assert.deepEqual(spaced!.children!.map((c) => c.type), ["column", "spacer", "column"]);
});

test("両端に配る並びの値段は中身なり（幅を書かない）", () => {
  const price = spaced!.children![2]!;
  assert.equal(price.props?.width, undefined, JSON.stringify(price));
  assert.equal(price.children![0]!.props?.width, undefined);
});

test("先頭に寄せる並びの値段は、文字を描いた幅まで縮んだ札なので中身なり（読み取りの textWidth）", () => {
  assert.equal(plain!.children![1]!.props?.width, undefined, JSON.stringify(plain));
});

test("文字を描いた幅の無い前の読み取りでは、先頭に寄せる並びの値段は今までどおり描いた幅", () => {
  const strip = (box: SnapshotBox): SnapshotBox => {
    const { textWidth: _, ...rest } = box;
    return { ...rest, children: box.children.map(strip) };
  };
  const [, old] = (htmlToDocument(strip(snapshot)).document.body as unknown as Node).children![0]!.children!;
  assert.equal(typeof old!.children![1]!.props?.width, "number");
});
