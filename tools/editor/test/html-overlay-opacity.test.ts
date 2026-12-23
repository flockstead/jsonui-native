// 透明な枠に重ねた子（html-import.ts の overlay）。実在のページを一括で取り込んで、透明（opacity: 0）にして隠した吹き出しの、
// absolute の閉じるボタンだけが見えて残っていたもの（透明さが中の枠だけに付き、重ねた層には付いていなかった）。
import assert from "node:assert/strict";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";
import type { JsonObject } from "../src/json.ts";

const box = (partial: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 390, height: 100, style: { display: "block" }, children: [], ...partial });
const body = (children: SnapshotBox[]): SnapshotBox => box({ tag: "body", name: "body", height: 900, viewportWidth: 390, viewportHeight: 800, children });

function popup(opacity: string): SnapshotBox {
  const close = box({ tag: "button", name: "button.close", x: 100, y: 0, width: 16, height: 16, style: { display: "block", position: "absolute", "background-color": "rgb(0, 0, 0)" } });
  const label = box({ tag: "p", name: "p", kind: "text", text: "吹き出し", x: 12, y: 8, width: 80, height: 16, style: { display: "block", "font-size": "14px" } });
  return box({ name: "div.popup", x: 0, y: 0, width: 123, height: 32, style: { display: "block", position: "relative", opacity, "background-color": "rgb(255, 255, 255)" }, children: [label, close] });
}

/** `type` が stack で、子の 1 つ目（流れ）が text「吹き出し」を含む枠。 */
function host(document: unknown): JsonObject | undefined {
  let found: JsonObject | undefined;
  const walk = (n: unknown): void => {
    if (Array.isArray(n)) n.forEach(walk);
    else if (n !== null && typeof n === "object") {
      const o = n as JsonObject;
      if (o.type === "stack" && found === undefined && JSON.stringify(o.children ?? []).includes("吹き出し") && JSON.stringify(o.children ?? []).includes('"type":"stack"')) found = o;
      Object.values(o).forEach(walk);
    }
  };
  walk(document);
  return found;
}

test("透明な枠に子を重ねるとき、透明さは重ねる層ごとの stack に付ける（中の枠だけにしない）", () => {
  const stack = host(htmlToDocument(body([popup("0")])).document);
  assert.equal((stack?.props as JsonObject | undefined)?.opacity, 0);
  const flow = (stack?.children as JsonObject[] | undefined)?.find((c) => JSON.stringify(c).includes("吹き出し") && !JSON.stringify(c).startsWith('{"type":"stack"'));
  assert.equal((flow?.props as JsonObject | undefined)?.opacity, undefined, "中の枠には残さない");
  const half = host(htmlToDocument(body([popup("0.5")])).document);
  assert.equal((half?.props as JsonObject | undefined)?.opacity, 0.5);
});
