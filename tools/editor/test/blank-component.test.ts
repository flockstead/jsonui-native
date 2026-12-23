import assert from "node:assert/strict";
import { test } from "node:test";
import { blankComponents, blankOptions, blankTexts } from "../src/blank-component.ts";
import type { Json, JsonObject } from "../src/json.ts";

const note: JsonObject = {
  args: { title: "", text: "", route: "" },
  body: { type: "column", children: [{ type: "text", props: { text: "${args.title}" } }, { type: "text", props: { text: "${ args.text }" } }] },
};
const use = (args?: JsonObject): JsonObject => ({ type: "@component/infoNote", ...(args === undefined ? {} : { args }) });

test("文字の引数がどれも空なら、欄の呼び名を入れる。文字でない引数は見ない", () => {
  assert.deepEqual(Object.keys(blankTexts(note, use()) ?? {}), ["title", "text"]);
  assert.equal(blankTexts(note, use({ route: "sale", title: " " }))?.title, "見出し");
  assert.equal(blankTexts(note, use({ text: "🎍" })), null);
  assert.equal(blankTexts(note, use({ text: "${data.a}" })), null);
  // もとの値のある欄に文字を書いていれば、空の添え書きがあっても空ではない。
  const row: JsonObject = { args: { title: "無題", note: "" }, body: { type: "row", children: [{ type: "text", props: { text: "${args.title}" } }, { type: "text", props: { text: "${args.note}" } }] } };
  assert.equal(blankTexts(row, use({ title: "抹茶ラテ 🍵" })), null);
  assert.equal(blankTexts(row, use()), null);
  assert.deepEqual(Object.keys(blankTexts(row, use({ title: "" })) ?? {}), ["title", "note"]);
  assert.equal(blankTexts({ args: { title: "既定" }, body: { type: "text", props: { text: "${args.title}" } } }, use()), null);
  for (const definition of [undefined, null, {}, { body: "x" }] as Array<Json | undefined>) assert.equal(blankTexts(definition, use()), null);
});

test("画面の中の空のコンポーネントを数える（コンポーネントの定義の中は数えない）", () => {
  const document: Json = { version: 1, body: { type: "column", children: [use(), use({ title: "年末" }), { type: "column", children: [use({})] }] }, components: { other: { body: use() } } };
  assert.deepEqual(blankComponents(document, (name) => (name === "infoNote" ? note : undefined)).map(({ name }) => name), ["infoNote", "infoNote"]);
  assert.deepEqual(blankComponents(null, () => note), []);
});

test("文字の無い項目が残っている選択肢を数える", () => {
  const picker = (...labels: Json[]): Json => ({ type: "picker", props: { options: labels.map((label, i) => ({ value: `${i}`, label })) } });
  assert.deepEqual(blankOptions({ body: { type: "column", children: [picker("赤", ""), picker("赤", "🔵"), picker(" "), picker("${data.a}")] } }), ["/body/children/0", "/body/children/2"]);
  for (const document of [null, {}, { body: { type: "picker", props: { options: "x" } } }] as Array<Json | null>) assert.deepEqual(blankOptions(document), []);
});
