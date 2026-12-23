// 幅のある中央揃えの文字は、変換が column で包む。その中の text にも行の高さ・字間・部分（spans）を足す（#859）。
// test/html/wrapped-text.html を Chromium で描いた結果（wrapped-text.snapshot.json）で確かめる。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";

type Node = { type: string; props?: Record<string, unknown>; children?: Node[] };
const snapshot = JSON.parse(readFileSync(join(import.meta.dirname, "html", "wrapped-text.snapshot.json"), "utf8")) as SnapshotBox;
const find = (node: Node): Node | undefined => (node.type === "text" ? node : (node.children ?? []).map(find).find((n) => n !== undefined));
const wrapper = (htmlToDocument(snapshot).document.body as unknown as Node).children![0]!.children![0]!;
const text = find(wrapper)!;

test("幅いっぱいの中央揃えの見出しは column で包まれ、中の text が行の高さ・字間を持つ", () => {
  assert.equal(wrapper.type, "column");
  assert.equal(wrapper.props?.alignment, "center");
  assert.equal(text.props?.lineHeight, 30);
  assert.equal(text.props?.letterSpacing, 1);
});

test("色の違う部分は spans に残る", () => {
  const spans = text.props?.spans as Array<Record<string, unknown>>;
  assert.ok(Array.isArray(spans), JSON.stringify(text));
  assert.equal(spans.find((s) => s.text === "庭を見ながら朝食")?.color, "#CC0000");
});
