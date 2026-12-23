// 見出しの描かれていない閉じた開閉（html-import.ts）。実在のページを一括で取り込んで、ヘッダーの引き出しのメニュー（閉じた details、
// 見出しは大きさ 0）の中身の包みが、読み取りが開いて読んだ高さ（799px）の空の枠として残り、ヘッダーに大きな空きができていたもの。
import assert from "node:assert/strict";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";
import type { JsonObject } from "../src/json.ts";

const box = (partial: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 390, height: 100, style: { display: "block" }, children: [], ...partial });
const body = (children: SnapshotBox[]): SnapshotBox => box({ tag: "body", name: "body", height: 900, viewportWidth: 390, viewportHeight: 800, children });

/** 閉じた details。見出しの大きさと、中身の包み（読み取りが開いて読んだ大きさ）。 */
function drawer(summaryWidth: number): SnapshotBox {
  const summary = box({ tag: "summary", name: "summary", kind: "text", text: summaryWidth > 0 ? "メニュー" : "", x: 4, y: 0, width: summaryWidth, height: summaryWidth > 0 ? 20 : 0, style: { display: "block", "font-size": "14px" } });
  const panel = box({ name: "div.panel", x: 0, y: 20, width: 332, height: 799, style: { display: "block", "background-color": "rgb(255, 255, 255)" }, children: [box({ tag: "p", name: "p", kind: "text", text: "リンク", x: 0, y: 20, width: 332, height: 20, style: { display: "block", "font-size": "14px" } })] });
  const content = box({ name: "details の中身", x: 0, y: 20, width: 332, height: 799, style: {}, children: [panel] });
  return box({ tag: "details", name: "details", x: 4, y: 0, width: summaryWidth, height: summaryWidth > 0 ? 20 : 0, details: "closed", style: { display: "block" }, children: [summary, content] });
}

function texts(document: unknown): string[] {
  const out: string[] = [];
  const walk = (n: unknown): void => {
    if (Array.isArray(n)) n.forEach(walk);
    else if (n !== null && typeof n === "object") {
      const o = n as JsonObject;
      if (o.type === "text" && typeof (o.props as JsonObject | undefined)?.text === "string") out.push((o.props as JsonObject).text as string);
      Object.values(o).forEach(walk);
    }
  };
  walk(document);
  return out;
}

test("見出しが描かれていない閉じた開閉の中身は取り込まない（空きを残さない）", () => {
  const document = htmlToDocument(body([drawer(0), box({ tag: "p", name: "p", kind: "text", text: "本文", x: 0, y: 0, width: 390, height: 20, style: { display: "block", "font-size": "14px" } })])).document;
  assert.deepEqual(texts(document), ["本文"]);
  assert.ok(!JSON.stringify(document).includes("799"), "中身の高さが残らない");
});

test("見出しが描かれていれば、今までどおり開閉にする（中身は state で出す）", () => {
  const document = htmlToDocument(body([drawer(80)])).document;
  assert.ok(texts(document).includes("リンク"));
  assert.deepEqual(document.state, { details1: false });
});
