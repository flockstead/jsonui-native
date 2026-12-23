// 公開の前の検査の 3（src/release-states.ts、#881）。読み込み中・失敗・空のときの表示の書き忘れを見つける。
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Json } from "../src/json.ts";
import { checkRelease } from "../src/release-check.ts";
import { checkStates } from "../src/release-states.ts";

const found = (doc: unknown) => checkStates(doc as Json).map((i) => `${i.kind} ${i.path}`);
const source = { request: { endpoint: "items" } };

test("データソースを読むのに async も status・error を読む表示も無ければ知らせる", () => {
  assert.deepEqual(found({ data: { items: source }, body: { type: "text", props: { text: "${data.items.value.title}" } } }), ["loading /data/items"]);
  // async で包めば通す。
  assert.deepEqual(
    found({ data: { items: source }, body: { type: "async", source: "items", content: { type: "text", props: { text: "${data.items.value.title}" } } } }),
    [],
  );
  // status・error を読む表示があれば通す（visible で自分で出し分ける画面）。
  for (const read of ["${data.items.status == 'loading'}", "${data.items.error != null}"]) {
    assert.deepEqual(
      found({
        data: { items: source },
        body: { type: "column", children: [{ type: "progress", visible: read }, { type: "text", props: { text: "${data.items.value.title}" } }] },
      }),
      [],
    );
  }
  // 読まないデータソース（先に取るだけ）は見ない。ノードに書いたデータソースはその場所で知らせる。
  assert.deepEqual(found({ data: { items: source }, body: { type: "column" } }), []);
  assert.deepEqual(
    found({ body: { type: "column", children: [{ type: "text", data: { item: source }, props: { text: "${data.item.value}" } }] } }),
    ["loading /body/children/0/data/item"],
  );
});

test("画面の主な並び（自分でスクロールする縦の list・grid）の items がデータソースを読むのに empty が無ければ知らせる", () => {
  const list = (props: object, extra: object = {}) => ({ type: "list", props: { items: "${data.items.value}", ...props }, template: { type: "text" }, ...extra });
  const wrap = (body: unknown) => ({ data: { items: source }, body: { type: "async", source: "items", content: body } });
  assert.deepEqual(found(wrap(list({}))), ["empty /body/content"]);
  assert.deepEqual(found(wrap({ ...list({}), type: "grid" })), ["empty /body/content"]);
  assert.deepEqual(found(wrap(list({}, { empty: { type: "text", props: { text: "まだありません" } } }))), []);
  // 横の帯・縦の scroll の中の区切りの並び・state を読む並びは見ない。
  assert.deepEqual(found(wrap(list({ axis: "horizontal" }))), []);
  assert.deepEqual(found(wrap({ type: "scroll", child: { type: "column", children: [list({})] } })), []);
  assert.deepEqual(found(wrap({ type: "list", props: { items: "${data.items.value}" }, template: list({}), empty: { type: "text" } })), []);
  assert.deepEqual(found({ state: { rows: [] }, body: list({ items: "${state.rows}" }) }), []);
});

test("checkRelease も同じ報告を画面の名前付きで出す", () => {
  const issues = checkRelease([{ name: "home", document: { data: { items: source }, body: { type: "text", props: { text: "${data.items.value}" } } } as Json }]);
  assert.deepEqual(
    issues.map((i) => `${i.kind} ${i.screen} ${i.path}`),
    ["loading home /data/items"],
  );
});
