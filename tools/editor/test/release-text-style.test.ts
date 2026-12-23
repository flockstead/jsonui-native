// 文字を出さない部品に書いた文字の見た目（src/release-text-style.ts）。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { Json } from "../src/json.ts";
import { checkTextStyle, NO_TEXT_COMPONENTS, TEXT_STYLE_KEYS } from "../src/release-text-style.ts";

const found = (document: unknown) => checkTextStyle(document as Json).map((i) => `${i.path} ${i.message}`);

test("文字を出さない部品の文字の見た目を知らせる。部品の自分の props と文字の部品は見ない", () => {
  const doc = {
    components: { card: { body: { type: "stack", props: { fontWeight: "bold" }, children: [] } } },
    body: {
      type: "column",
      props: { color: "#ff0000", fontSize: 20, padding: 8 },
      children: [
        { type: "text", props: { text: "x", color: "#ff0000", fontSize: 20 } },
        { type: "button", props: { title: "x", fontWeight: "bold" } },
        { type: "divider", props: { color: "#cccccc" } },
        { type: "progress", props: { value: 0.5, color: "#00ff00", maxLines: 2 } },
        { type: "row", props: { color: null, textAlign: "${state.a}" }, children: [] },
      ],
    },
  };
  assert.deepEqual(found(doc), [
    "/components/card/body/props/fontWeight stack は文字を出さないので fontWeight は効かない（子の文字へも受け継がない。文字のノードに書く）",
    "/body/props/fontSize column は文字を出さないので fontSize は効かない（子の文字へも受け継がない。文字のノードに書く）",
    "/body/props/color column は文字を出さないので color は効かない（子の文字へも受け継がない。文字のノードに書く）",
    "/body/children/3/props/maxLines progress は文字を出さないので maxLines は効かない（子の文字へも受け継がない。文字のノードに書く）",
    "/body/children/4/props/textAlign row は文字を出さないので textAlign は効かない（子の文字へも受け継がない。文字のノードに書く）",
  ]);
});

test("キーは仕様 12 節の表の文字の見た目、部品は能力表にある", () => {
  const spec = readFileSync(new URL("../../../docs/spec/schema-v1.md", import.meta.url), "utf8");
  for (const key of TEXT_STYLE_KEYS) assert.ok(spec.includes(`| \`${key}\` |`), key);
  const table = JSON.parse(readFileSync(new URL("../../../schema/capabilities.json", import.meta.url), "utf8")) as { components: Array<{ type: string }> };
  const types = new Set(table.components.map((c) => c.type));
  for (const type of NO_TEXT_COMPONENTS) assert.ok(types.has(type), type);
});
