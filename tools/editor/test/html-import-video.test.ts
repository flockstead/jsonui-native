// video 要素の取り込み（実在のページを一括で取り込んで、ヒーローの後ろに敷いた動画が消え、白い文字が白い地に乗っていたもの）。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";
import type { Json, JsonObject } from "../src/json.ts";
import { createValidator } from "../src/validate.ts";

const repo = join(import.meta.dirname, "..", "..", "..");
const validate = createValidator(JSON.parse(readFileSync(join(repo, "schema", "jsonui.schema.json"), "utf8")) as Json);
const box = (partial: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 390, height: 100, style: {}, children: [], ...partial });
const body = (children: SnapshotBox[]): SnapshotBox => box({ tag: "body", name: "body", height: 800, viewportWidth: 390, viewportHeight: 800, children });
const props = (n: JsonObject | undefined): JsonObject => (n?.props ?? {}) as JsonObject;
function nodes(value: unknown): JsonObject[] {
  const out: JsonObject[] = [];
  const walk = (v: unknown): void => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v !== null && typeof v === "object") {
      const o = v as JsonObject;
      if (typeof o.type === "string") out.push(o);
      Object.values(o).forEach(walk);
    }
  };
  walk(value);
  return out;
}

test("ヒーローの後ろに敷いた動画は、video の部品（自動再生・繰り返し・消音・操作なし・埋める）にして文字の後ろに重ねる", () => {
  const snapshot = JSON.parse(readFileSync(join(import.meta.dirname, "html", "media.snapshot.json"), "utf8")) as SnapshotBox;
  const { document, warnings } = htmlToDocument(snapshot);
  assert.deepEqual(validate(document), []);
  const videos = nodes(document).filter((n) => n.type === "video");
  assert.equal(videos.length, 2, JSON.stringify(document));
  const [hero, clip] = videos as [JsonObject, JsonObject];
  assert.equal(props(hero).url, "https://example.com/lp/hero.mp4");
  assert.equal(props(hero).poster, "https://example.com/lp/hero.jpg");
  assert.equal(props(hero).autoplay, true);
  assert.equal(props(hero).loop, true);
  assert.equal(props(hero).muted, true);
  assert.equal(props(hero).controls, false);
  assert.equal(props(hero).contentMode, "fill");
  // 動画と見出しは同じ stack に重なり、動画が後ろ（先）。
  const stack = nodes(document).find((n) => n.type === "stack" && JSON.stringify(n).includes("hero.mp4") && JSON.stringify(n).includes("40%"))!;
  assert.ok(stack !== undefined, JSON.stringify(document));
  const text = JSON.stringify(stack);
  assert.ok(text.indexOf("hero.mp4") < text.indexOf("40%"), text);
  assert.equal(props(clip).url, "https://example.com/how-to.mp4");
  assert.equal(props(clip).controls, true);
  assert.equal(props(clip).autoplay, undefined);
  assert.equal(props(clip).contentMode, "fit");
  assert.equal(props(clip).width, 342);
  assert.ok(!warnings.some((w) => w.message.includes("動画")), JSON.stringify(warnings));
});

test("URL の無い動画・http(s) でない動画は、url を書かずに知らせる", () => {
  const { document, warnings } = htmlToDocument(body([box({ tag: "video", name: "video", width: 300, height: 160, media: {} }), box({ tag: "video", name: "video.b", y: 200, width: 300, height: 160, src: "blob:https://example.com/1", media: {} })]));
  assert.deepEqual(validate(document).filter((p) => !p.message.includes("url")), []);
  assert.deepEqual(nodes(document).filter((n) => n.type === "video").map((n) => props(n).url ?? null), [null, null]);
  assert.ok(warnings.some((w) => w.message === "動画の URL が無い"));
  assert.ok(warnings.some((w) => w.message.includes("blob:")));
});

test("重ねる層の前後：z-index が負の層と、流れより前に書いた枠を覆う層は後ろ、小さな札や流れより後の層は手前", () => {
  const text = (name: string, y: number): SnapshotBox => box({ tag: "p", name, kind: "element", y, height: 20, children: [box({ tag: "#text", name: "#text", kind: "text", text: name, y, height: 20 })] });
  const layer = (name: string, extra: Partial<SnapshotBox>): SnapshotBox => box({ name, style: { position: "absolute", "background-color": "rgb(0, 0, 0)" }, ...extra });
  const hero = box({ name: "hero", height: 200, children: [
    layer("bg", { height: 200 }),
    layer("badge", { width: 60, height: 20 }),
    text("copy", 50),
    layer("under", { y: 0, height: 200, style: { position: "absolute", "z-index": "-1", "background-color": "rgb(0, 0, 255)" } }),
    layer("over", { y: 0, height: 200, style: { position: "absolute", "background-color": "rgb(255, 0, 0)" } }),
  ] });
  const { document, warnings } = htmlToDocument(body([hero]));
  assert.deepEqual(validate(document), []);
  const stack = nodes(document).find((n) => n.type === "stack" && Array.isArray(n.children) && (n.children as JsonObject[]).length === 5);
  assert.ok(stack !== undefined, JSON.stringify(document));
  const colors = (stack.children as JsonObject[]).map((c) => {
    const inner = (c.children as JsonObject[] | undefined)?.[0];
    return (props(inner).background ?? (nodes(c).some((n) => n.type === "text") ? "flow" : "?")) as string;
  });
  // 後ろ：bg（流れより前・覆う）、under（z-index が負）。手前：badge（小さい）、over（流れより後）。
  assert.equal(colors.indexOf("flow"), 2, JSON.stringify(colors));
  assert.ok(!warnings.some((w) => w.message.includes("手前に重ねた")));
});

test("幅いっぱいの包み（absolute）の中の背景の動画は、包みを層いっぱいにして幅 0 で消さない", () => {
  const video = box({ tag: "video", name: "video", height: 300, src: "https://example.com/hero.mp4", media: { autoplay: "true", muted: "true" }, style: { "object-fit": "cover" } });
  const wrap = box({ name: "div.media", height: 300, style: { position: "absolute" }, children: [video] });
  const copy = box({ tag: "h1", name: "h1", y: 120, height: 40, kind: "text", text: "冬のセール", style: { color: "rgb(255, 255, 255)" } });
  const hero = box({ name: "section.hero", height: 300, style: { position: "relative" }, children: [wrap, copy] });
  const { document, warnings } = htmlToDocument(body([hero]));
  assert.deepEqual(validate(document), []);
  // 動画まで、包みの枠がどれも幅を持つ（幅の無い枠の中の fill は 0 になる）。
  const chain: JsonObject[] = [];
  const find = (n: unknown, trail: JsonObject[]): boolean => {
    if (n === null || typeof n !== "object") return false;
    const o = n as JsonObject;
    const next = typeof o.type === "string" ? [...trail, o] : trail;
    if (o.type === "video") return chain.push(...next), true;
    return Object.values(o).some((v) => (Array.isArray(v) ? v.some((c) => find(c, next)) : find(v, next)));
  };
  find(document.body, []);
  const layer = chain.findIndex((n) => n.type === "stack" && props(n).alignment !== undefined);
  assert.ok(layer >= 0, JSON.stringify(document));
  for (const n of chain.slice(layer)) assert.notEqual(props(n).width, undefined, JSON.stringify(chain.slice(layer)));
  assert.ok(!warnings.some((w) => w.message.includes("width の Fill は書き出さなかった")), JSON.stringify(warnings));
});
