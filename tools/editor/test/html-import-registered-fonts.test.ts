// アプリが登録している書体（fonts）を渡した取り込みと、プレビューの @font/ の描き方。
import assert from "node:assert/strict";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";
import { fontFamilyOf } from "../src/preview-style.ts";

type Node = { type?: string; props?: Record<string, unknown>; children?: Node[] };
const box = (p: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 390, height: 100, style: { display: "block" }, children: [], ...p });

function page(family: string): SnapshotBox {
  const h1 = box({ kind: "text", tag: "h1", name: "h1", text: "冬のセール", x: 0, y: 0, width: 200, height: 40, style: { display: "block", "font-size": "30px", "font-family": family } });
  return box({ tag: "body", name: "body", viewportWidth: 390, viewportHeight: 844, style: { display: "block" }, children: [h1] });
}

function text(node: Node): Node | undefined {
  if (node.type === "text") return node;
  for (const c of node.children ?? []) {
    const found = text(c);
    if (found !== undefined) return found;
  }
  return undefined;
}

test("登録した書体が並びの先頭なら @font/名前 にし、知らせを出さない", () => {
  const r = htmlToDocument(page('"Brand Sans", Georgia, serif'), { fonts: ["Brand Sans"] });
  assert.equal(text(r.document.body as unknown as Node)?.props?.fontFamily, "@font/Brand Sans");
  assert.ok(!r.warnings.some((w) => w.message.includes("Brand Sans")), JSON.stringify(r.warnings));
});

test("登録していない書体は今までどおり汎用の分類と知らせ", () => {
  const r = htmlToDocument(page('"Brand Sans", Georgia, serif'), { fonts: ["Other"] });
  assert.equal(text(r.document.body as unknown as Node)?.props?.fontFamily, "serif");
  assert.ok(r.warnings.some((w) => w.message.includes("Brand Sans")));
  // fonts を渡さなければ前と同じ。
  assert.equal(text(htmlToDocument(page('"Brand Sans", Georgia, serif')).document.body as unknown as Node)?.props?.fontFamily, "serif");
});

test("プレビューは @font/名前 を同じ名前の書体と標準の書体の並びで描く。CSS を壊す名前は使わない", () => {
  assert.equal(fontFamilyOf("@font/Brand Sans"), '"Brand Sans", system-ui, sans-serif');
  assert.equal(fontFamilyOf('@font/a"b'), undefined);
  assert.equal(fontFamilyOf("@font/a\\b"), undefined);
  assert.equal(fontFamilyOf("@font/"), undefined);
  assert.equal(fontFamilyOf("serif")?.includes("serif"), true);
});
