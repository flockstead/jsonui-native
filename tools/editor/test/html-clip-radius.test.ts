// 角丸ではみ出しを切るカードに写真を absolute で敷く形。前は角丸を中の枠にだけ付け、重ねた写真の層が四角いまま角からはみ出していた。
import assert from "node:assert/strict";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";

const box = (partial: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 390, height: 100, style: {}, children: [], ...partial });
const body = (children: SnapshotBox[]): SnapshotBox => box({ tag: "body", name: "body", height: 800, viewportWidth: 390, viewportHeight: 800, children });

function card(overflow: string | undefined): SnapshotBox {
  const photo = box({ tag: "img", name: "img", src: "https://example.com/a.jpg", x: 20, y: 0, width: 350, height: 400, style: { position: "absolute" } });
  const label = box({ kind: "text", tag: "p", name: "p", text: "新作", x: 40, y: 180, width: 310, height: 40, style: { "font-size": "32px" } });
  const radius = { "border-top-left-radius": "34px", "border-top-right-radius": "34px", "border-bottom-left-radius": "34px", "border-bottom-right-radius": "34px" };
  const style: Record<string, string> = { position: "relative", ...radius, ...(overflow === undefined ? {} : { "overflow-x": overflow, "overflow-y": overflow }) };
  return box({ name: "div.card", x: 20, y: 0, width: 350, height: 400, style, children: [photo, box({ x: 20, y: 160, width: 350, height: 80, children: [label] })] });
}

const outerStack = (doc: unknown): any => {
  const find = (n: any): any => (n?.type === "stack" && Array.isArray(n.children) && n.children.length >= 2 ? n : (n?.children ?? []).map(find).find(Boolean));
  return find((doc as any).body);
};

test("はみ出しを切る角丸の枠は、重ねた層を包む stack も角丸で切る", () => {
  for (const overflow of ["hidden", "clip"]) assert.equal(outerStack(htmlToDocument(body([card(overflow)])).document).props?.cornerRadius, 34, overflow);
});

test("はみ出しを切らない枠では、重ねた層は角丸で切らない（CSS と同じ）", () => {
  assert.equal(outerStack(htmlToDocument(body([card(undefined)])).document).props?.cornerRadius, undefined);
});
