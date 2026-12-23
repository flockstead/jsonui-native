// インラインの svg と、ページに埋めた画像（data:image）の取り込み（実在のページを一括で取り込んで、アイコン・ロゴが全部出ていなかったもの）。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { htmlToDocument, svgDataUrl, type SnapshotBox } from "../src/html-import.ts";
import type { Json, JsonObject } from "../src/json.ts";
import { createValidator } from "../src/validate.ts";

const repo = join(import.meta.dirname, "..", "..", "..");
const validate = createValidator(JSON.parse(readFileSync(join(repo, "schema", "jsonui.schema.json"), "utf8")) as Json);
const box = (partial: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 390, height: 100, style: {}, children: [], ...partial });
const body = (children: SnapshotBox[]): SnapshotBox => box({ tag: "body", name: "body", height: 800, viewportWidth: 390, viewportHeight: 800, children });
const images = (document: unknown): JsonObject[] => {
  const out: JsonObject[] = [];
  const walk = (v: unknown): void => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v !== null && typeof v === "object") {
      const o = v as JsonObject;
      if (o.type === "image") out.push(o);
      Object.values(o).forEach(walk);
    }
  };
  walk(document);
  return out;
};
const props = (n: JsonObject | undefined): JsonObject => (n?.props ?? {}) as JsonObject;
const markup = (url: unknown): string => decodeURIComponent(String(url).replace(/^data:image\/svg\+xml;charset=utf-8,/, ""));

test("インラインの svg は、それだけで描ける SVG の data: URL の画像にする（全体を収める・描いた大きさ）", () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M2 2h20v20H2z" fill="rgb(221, 51, 51)"/></svg>';
  const { document, warnings } = htmlToDocument(body([box({ tag: "svg", name: "svg.icon", x: 16, y: 10, width: 24, height: 24, svg })]));
  assert.deepEqual(validate(document), []);
  const [image] = images(document);
  assert.equal(props(image).url, svgDataUrl(svg));
  assert.equal(markup(props(image).url), svg);
  assert.equal(props(image).contentMode, "fit");
  assert.equal(props(image).width, 24);
  assert.equal(props(image).height, 24);
  assert.ok(!warnings.some((w) => w.message.includes("svg")), JSON.stringify(warnings));
});

test("中身を読めなかった（大きすぎる）svg は、今までどおり url の無い画像にして知らせる", () => {
  const { document, warnings } = htmlToDocument(body([box({ tag: "svg", name: "svg.big", width: 24, height: 24 })]));
  assert.equal(props(images(document)[0]).url ?? null, null);
  assert.ok(warnings.some((w) => w.message.includes("svg")));
});

test("ページに埋めた画像（data:image/…）は url にそのまま書く。長すぎるものと画像でない data: は書かない", () => {
  const png = "data:image/png;base64,iVBORw0KGgo=";
  const long = `data:image/png;base64,${"A".repeat(60001)}`;
  const { document, warnings } = htmlToDocument(
    body([box({ tag: "img", name: "img.a", width: 40, height: 40, src: png }), box({ tag: "img", name: "img.b", y: 50, width: 40, height: 40, src: long }), box({ tag: "img", name: "img.c", y: 100, width: 40, height: 40, src: "data:text/html,<p>x</p>" })]),
  );
  assert.deepEqual(validate(document), []);
  const urls = images(document).map((n) => props(n).url ?? null);
  assert.deepEqual(urls, [png, null, null]);
  assert.equal(warnings.filter((w) => w.message.includes("http・https でない")).length, 2);
});

test("描いた svg：ページの CSS の塗り・currentColor・線は属性に写し、スクリプト・on* は落とし、別の所の記号は defs に写す", () => {
  const snapshot = JSON.parse(readFileSync(join(import.meta.dirname, "html", "svg.snapshot.json"), "utf8")) as SnapshotBox;
  const { document } = htmlToDocument(snapshot);
  assert.deepEqual(validate(document), []);
  const svgs = images(document).map((n) => markup(props(n).url));
  assert.equal(svgs.length, 4, JSON.stringify(svgs));
  const [css, current, outline, used] = svgs as [string, string, string, string];
  assert.match(css, /<path d="M2 2h20v20H2z" fill="rgb\(221, 51, 51\)"\/>/);
  assert.ok(!css.includes("script") && !css.includes("onclick"), css);
  assert.match(current, /fill="rgb\(0, 102, 204\)"/);
  assert.match(outline, /fill="none" stroke="rgb\(51, 51, 51\)" stroke-width="2px"/);
  assert.match(outline, /<circle [^>]*fill="rgb\(0, 170, 0\)"/);
  assert.match(used, /<defs><symbol [^>]*id="heart"/);
  for (const svg of svgs) assert.match(svg, /^<svg [^>]*xmlns="http:\/\/www\.w3\.org\/2000\/svg"[^>]*width="24" height="24"/);
});
