// swipeCards の onSwipeLeft・onSwipeRight は、払ったカードの item・index を読む（仕様 14.4 節）。
// template・leftOverlay・rightOverlay と同じく、その中の item・index は使う側（外側の一覧）のものではないので、
// 部品にするときに引数（args.item・args.index）へ書き換えない。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { callerLocals } from "../src/caller-locals.ts";
import { makeComponent } from "../src/components.ts";
import type { Json, JsonObject } from "../src/json.ts";
import type { Path } from "../src/tree.ts";
import { createValidator } from "../src/validate.ts";

const repo = join(import.meta.dirname, "..", "..", "..");
const validate = createValidator(JSON.parse(readFileSync(join(repo, "schema", "jsonui.schema.json"), "utf8")) as Json);
const t = (text: string): JsonObject => ({ type: "text", props: { text } });
const at = (...indices: number[]): Path => indices.map((index) => ({ slot: "children", index }));

const deck = (): JsonObject => ({
  type: "swipeCards",
  props: { items: "${state.cards}", bind: "seen" },
  template: t("${index + 1}. ${item.name}"),
  leftOverlay: t("イマイチ ${item.name}"),
  onSwipeRight: { type: "setState", path: "liked", value: "${append(state.liked, item.name)}" },
  onSwipeLeft: [{ type: "track", name: "pass", params: { id: "${item.id}", at: "${index}" } }],
});
const screen = (): JsonObject => ({
  version: 1,
  state: { cards: [{ id: "が", name: "カフェラテ ☕" }], liked: [], seen: 0 },
  body: { type: "column", children: [t("どれが好き？"), deck()] },
});

test("swipeCards の払ったときのアクションが読む item・index は、使う側の一時スコープとして数えない", () => {
  assert.deepEqual(callerLocals(deck()), []);
  assert.deepEqual(callerLocals({ type: "column", children: [deck()] }), []);
  // 自分の items は外側のスコープで評価するので、外側の item を読めば数える。
  assert.deepEqual(callerLocals({ ...deck(), props: { items: "${item.cards}" } }), ["item"]);
});

test("部品にする: swipeCards の onSwipeLeft・onSwipeRight の item・index は書き換えず、引数も足さない", () => {
  const document = screen();
  assert.deepEqual(validate(document), [], "元の画面はスキーマに通る");
  const result = makeComponent(document, at(1), "deck");
  assert.ok(result !== null);
  assert.deepEqual((result.document.components as JsonObject).deck, { body: deck() });
  assert.deepEqual((result.document.body as JsonObject).children, [t("どれが好き？"), { type: "@component/deck" }]);
  assert.deepEqual(validate(result.document), []);
});

