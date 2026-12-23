// 画像の alt を image の alt に写す（html-a11y.ts の nameImage、#1517）。実在のページを一括で取り込んで、文字の無い「画像だけのリンク」
// （バナー・商品の写真）が、img に alt があるのに読み上げの名前の無い押せる部品として公開の前の検査に出ていたもの。
import assert from "node:assert/strict";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";
import { checkRelease } from "../src/release-check.ts";

type Out = { type?: string; props?: Record<string, unknown>; children?: Out[] };
const box = (p: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 390, height: 200, style: { display: "block" }, children: [], ...p });

/** a > img のバナー。alt はそのまま渡す。 */
function page(alt: string | undefined): SnapshotBox {
  const img = box({ tag: "img", name: "img", src: "https://example.test/banner.jpg", alt });
  const link = box({ tag: "a", name: "a.banner", href: "https://example.test/sale", label: "", children: [img] });
  return box({ tag: "body", name: "body", viewportWidth: 390, viewportHeight: 800, children: [link] });
}
function images(node: Out, out: Out[] = []): Out[] {
  if (node.type === "image") out.push(node);
  for (const c of node.children ?? []) images(c, out);
  return out;
}

test("画像だけのリンクの img の alt は、image の alt になり、読み上げの名前の指摘が出ない", () => {
  const document = htmlToDocument(page("  冬の セール\n 最大 50%OFF ")).document;
  const [image] = images(document.body as unknown as Out);
  assert.equal(image?.props?.alt, "冬の セール 最大 50%OFF");
  assert.deepEqual(checkRelease([{ name: "imported", document: document as never }], null, { checkRoutes: false }).filter((i) => i.kind === "a11y"), []);
});

test("空の alt（飾りの画像）と alt の無い画像には書かない", () => {
  for (const alt of ["", "   ", undefined]) {
    const [image] = images(htmlToDocument(page(alt)).document.body as unknown as Out);
    assert.equal(image?.props?.alt, undefined, JSON.stringify(alt));
  }
});
