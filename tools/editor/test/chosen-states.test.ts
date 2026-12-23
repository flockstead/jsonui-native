import assert from "node:assert/strict";
import { test } from "node:test";
import { chooseDataState, chosenStatesOf } from "../src/chosen-states.ts";

test("データソースの見せ方: 画面ごとに覚え、取得後に戻すと消す（#1625）", () => {
  assert.deepEqual(chosenStatesOf("一覧"), {});
  assert.deepEqual(chosenStatesOf(null), {});
  chooseDataState("一覧", "商品🛍", "loading");
  chooseDataState("一覧", "お知らせ", "error");
  assert.deepEqual(chosenStatesOf("一覧"), { "商品🛍": "loading", お知らせ: "error" });
  assert.deepEqual(chosenStatesOf("詳細"), {});
  const same = chosenStatesOf("一覧");
  chooseDataState("一覧", "お知らせ", "error");
  assert.equal(chosenStatesOf("一覧"), same);
  chooseDataState("一覧", "商品🛍", "reloading");
  assert.deepEqual(chosenStatesOf("一覧"), { "商品🛍": "reloading", お知らせ: "error" });
  chooseDataState("一覧", "商品🛍", "content");
  chooseDataState("一覧", "お知らせ", "content");
  assert.deepEqual(chosenStatesOf("一覧"), {});
});
