// onResult が開いた画面の返さない result のキーを読む所（src/release-results.ts）。読んだ値はいつも null になる。
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Json } from "../src/json.ts";
import { checkRelease } from "../src/release-check.ts";
import { checkResultKeys } from "../src/release-results.ts";

const screen = (name: string, body: unknown) => ({ name, document: { body } as Json });
const tap = (...actions: unknown[]) => ({ type: "button", props: { title: "x" }, onTap: actions });
const found = (screens: Array<{ name: string; document: Json }>, library: unknown = null) =>
  checkResultKeys(screens, library as Json).map((i) => `${i.screen} ${i.path} ${i.message}`);

const pick = screen("pick", tap({ type: "back", result: { name: "${item.name}", id: 1 } }, { type: "back", result: { name: "x", note: "y" } }));

test("どの back の result にも無いキーを onResult で読む所を知らせる（返すキーはどの back のものでもよい）", () => {
  const home = screen(
    "home",
    tap({
      type: "navigate",
      route: "pick",
      onResult: [
        { type: "setState", path: "picked", value: "${result.name}" },
        { type: "setState", path: "n", value: "${result.note + result.nmae}" },
        { type: "setState", path: "i", value: "${result.id}" },
      ],
    }),
  );
  assert.deepEqual(found([home, pick]), ["home /body/onTap/0/onResult/1/value onResult が result.nmae を読むが、pick の back はどれも result に nmae を返さない（いつも null）"]);
});

test("式で返す result・丸ごと読む onResult・入れ子の onSuccess・式の行き先は見ない", () => {
  const exprPick = screen("expr", tap({ type: "back", result: "${state.chosen}" }));
  const home = screen(
    "home",
    tap(
      { type: "navigate", route: "expr", onResult: { type: "setState", path: "a", value: "${result.anything}" } },
      { type: "navigate", route: "pick", onResult: [{ type: "setState", path: "a", value: "${result[state.k]}" }, { type: "setState", path: "b", value: "${result.zzz}" }] },
      { type: "navigate", route: "pick", onResult: { type: "request", request: { path: "/x" }, onSuccess: { type: "setState", path: "c", value: "${result.fromServer}" } } },
      { type: "navigate", route: "${state.where}", onResult: { type: "setState", path: "d", value: "${result.qqq}" } },
    ),
  );
  assert.deepEqual(found([home, pick, exprPick]), []);
});

test("部品の束に result 付きの back があれば見ない。checkRelease は kind result で出す", () => {
  const home = screen("home", tap({ type: "navigate", route: "pick", onResult: { type: "setState", path: "a", value: "${result.nmae}" } }));
  assert.deepEqual(found([home, pick], { components: { row: { body: tap({ type: "back", result: { other: 1 } }) } } }), []);
  assert.deepEqual(found([home, pick], { components: { row: { body: tap({ type: "back" }) } } }).length, 1);
  const issues = checkRelease([home, pick]).filter((i) => i.message.includes("nmae"));
  assert.deepEqual(issues.map((i) => `${i.kind} ${i.screen}`), ["result home"]);
});
