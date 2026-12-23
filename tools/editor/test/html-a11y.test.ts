// HTML の取り込みで、アイコンだけのリンクに a の aria-label・title を読み上げの名前（accessibilityLabel）として写す（#1263）。
// test/html/pseudo-icon.html・row-margin.html を Chromium で描いた結果（*.snapshot.json。描き直しは scripts/html-snapshots.ts）で確かめる。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { nameLink, spokenName } from "../src/html-a11y.ts";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";
import type { JsonObject } from "../src/json.ts";

const read = (name: string): SnapshotBox =>
  JSON.parse(readFileSync(join(import.meta.dirname, "html", `${name}.snapshot.json`), "utf8")) as SnapshotBox;

const all = (node: unknown, out: JsonObject[] = []): JsonObject[] => {
  if (Array.isArray(node)) node.forEach((n) => all(n, out));
  else if (node !== null && typeof node === "object") {
    const n = node as JsonObject;
    if (typeof n.type === "string") out.push(n);
    Object.values(n).forEach((v) => all(v, out));
  }
  return out;
};

const labels = (name: string): string[] =>
  all(htmlToDocument(read(name)).document)
    .map((n) => (n.props as JsonObject | undefined)?.accessibilityLabel)
    .filter((v): v is string => typeof v === "string");

test("アイコンだけのリンクは aria-label を読み上げの名前にする", () => {
  const got = labels("pseudo-icon");
  assert.ok(got.includes("メニュー"), JSON.stringify(got));
});

test("aria-label が無ければ title を使う", () => {
  const got = labels("row-margin");
  for (const want of ["検索", "アカウント", "カート"]) assert.ok(got.includes(want), `${want} が無い: ${JSON.stringify(got)}`);
});

test("見える文字があるリンクには付けない", () => {
  const out: Record<string, unknown> = { type: "row", children: [{ type: "text", props: { text: "もっと見る" } }] };
  nameLink(out, "もっと見る");
  assert.equal(out.props, undefined);
});

test("alt・spans も名前として数え、隠した中身は数えない", () => {
  assert.equal(spokenName({ type: "image", props: { alt: "ロゴ" } }), true);
  assert.equal(spokenName({ type: "text", props: { spans: [{ text: "a" }] } }), true);
  assert.equal(spokenName({ type: "row", props: { accessibilityHidden: true }, children: [{ type: "text", props: { text: "x" } }] }), false);
  assert.equal(spokenName({ type: "text", props: { text: "  " } }), false);
});

test("名前の文字は式にならないよう literal にする（$${…} を含む・日本語・絵文字）", () => {
  const out: Record<string, unknown> = { type: "icon", props: { name: "cart" } };
  nameLink(out, "${state.x} の値段 ❤️");
  const label = (out.props as Record<string, unknown>).accessibilityLabel;
  assert.equal(typeof label, "string");
  assert.notEqual(label, "${state.x} の値段 ❤️");
  assert.equal((out.props as Record<string, unknown>).name, "cart");
});

test("空の名前・無い名前では何もしない", () => {
  const out: Record<string, unknown> = { type: "icon" };
  nameLink(out, "");
  nameLink(out, undefined);
  assert.equal(out.props, undefined);
});

test("入れ子が深すぎる木でも止まる", () => {
  let node: Record<string, unknown> = { type: "text", props: { text: "x" } };
  for (let i = 0; i < 100; i++) node = { type: "row", children: [node] };
  assert.equal(spokenName(node), false);
});
