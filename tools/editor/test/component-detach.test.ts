import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { Json, JsonObject } from "../src/json.ts";
import { detachComponent } from "../src/component-detach.ts";
import { expandForPreview } from "../src/components.ts";
import { resolve } from "../src/sample.ts";
import { createValidator } from "../src/validate.ts";
import type { Path } from "../src/tree.ts";

const validate = createValidator(JSON.parse(readFileSync(new URL("../../../schema/jsonui.schema.json", import.meta.url), "utf8")) as Json);
const at = (...indices: number[]): Path => indices.map((index) => ({ slot: "children", index }));
type Obj = Record<string, any>;

const card: JsonObject = {
  args: { title: "無題", price: 0, note: "${そのまま}", tags: null },
  body: {
    type: "column",
    children: [
      { type: "text", props: { text: "${args.title}" } },
      { type: "text", props: { text: "${args.price} 円" } },
      { type: "text", props: { text: "${args.note}" }, visible: "${!isEmpty(args.note)}" },
      { type: "text", props: { text: "${args . title == 'セール' ? '特価' : 'ふつう'}" } },
      { type: "text", props: { text: "${state.args.title} ${data.x.args}" } },
    ],
  },
};

function screen(use: JsonObject, components: JsonObject = { card }): JsonObject {
  return { version: 1, components, body: { type: "column", children: [use] } };
}

test("引数を埋めた中身に置き換える：全体が args.名前 なら値そのもの、式の中は (式) か リテラル、既定値の ${} は文字のまま", () => {
  const out = detachComponent(screen({ type: "@component/card", id: "c1", visible: "${state.show}", args: { title: "${item.name}", price: 500 } }), at(0));
  assert.ok(out.ok, JSON.stringify(out));
  const node = (out.value.document.body as Obj).children[0];
  assert.equal(node.type, "column");
  assert.equal(node.id, "c1");
  // visible は使う側のものを使う。
  assert.equal(node.visible, "${state.show}");
  const texts = node.children.map((child: Obj) => child.props.text);
  assert.deepEqual(texts, ["${item.name}", "${500} 円", "$${そのまま}", "${(item.name) == 'セール' ? '特価' : 'ふつう'}", "${state.args.title} ${data.x.args}"]);
  assert.equal(node.children[2].visible, "${!isEmpty('${そのまま}')}");
  // 定義は残す。
  assert.ok("card" in (out.value.document.components as Obj));
  assert.deepEqual(validate(out.value.document as Json), []);
});

test("解除した中身は、展開して描いたときと同じ値になる（使う側の item で評価）", () => {
  const use = { type: "@component/card", args: { title: "${item.name}", price: "${item.price * 2}", note: "${item.name}" } };
  const scope = { item: { name: "セール", price: 150 }, state: { args: { title: "s" } }, data: { x: { args: "d" } } };
  const expanded = expandForPreview({ card } as JsonObject, use as JsonObject, scope, []);
  assert.ok(expanded !== null);
  const out = detachComponent(screen(use as JsonObject), at(0));
  assert.ok(out.ok);
  const detached = (out.value.document.body as Obj).children[0];
  for (const [index, child] of (expanded.body.children as Obj[]).entries()) {
    assert.deepEqual(resolve(detached.children[index].props.text, scope), resolve(child.props.text, { ...expanded.scope, item: scope.item }), `children.${index}`);
  }
});

test("書き換えると意味が変わる所は解除せずに理由を返す", () => {
  const inList = {
    args: { label: null },
    body: { type: "list", props: { items: "${data.rows}" }, template: { type: "text", props: { text: "${args.label} ${item}" } } },
  };
  const listed = detachComponent(screen({ type: "@component/inList", args: { label: "${item.name}" } }, { inList }), at(0));
  assert.match(!listed.ok ? listed.error : "", /item・index/);
  // 項目を読まない値なら、一覧の中でも埋められる。
  assert.ok(detachComponent(screen({ type: "@component/inList", args: { label: "見出し" } }, { inList }), at(0)).ok);

  const whole = { args: { tags: null }, body: { type: "text", props: { text: "${length(args.tags)}" } } };
  const object = detachComponent(screen({ type: "@component/whole", args: { tags: ["a", "b"] } }, { whole }), at(0));
  assert.match(!object.ok ? object.error : "", /式の中に書けない/);
  const mixed = detachComponent(screen({ type: "@component/whole", args: { tags: "a${state.b}" } }, { whole }), at(0));
  assert.match(!mixed.ok ? mixed.error : "", /式の中に書けない/);

  const raw = { args: { a: 1 }, body: { type: "text", props: { text: "${args['a']}" } } };
  const indexed = detachComponent(screen({ type: "@component/raw" }, { raw }), at(0));
  assert.match(!indexed.ok ? indexed.error : "", /名前で引かず/);

  assert.equal(detachComponent(screen({ type: "text", props: { text: "x" } }), at(0)).ok, false);
  assert.equal(detachComponent(screen({ type: "@component/none" }), at(0)).ok, false);
});

test("配列・オブジェクトの値も、全体が args.名前 の所にはそのまま置ける。中のコンポーネントの args も埋める", () => {
  const outer: JsonObject = {
    args: { rows: null, title: "t" },
    body: { type: "column", children: [{ type: "list", props: { items: "${args.rows}" }, template: { type: "text", props: { text: "${item}" } } }, { type: "@component/inner", args: { label: "${args.title}" } }] },
  };
  const inner = { args: { label: "" }, body: { type: "text", props: { text: "${args.label}" } } };
  const out = detachComponent(screen({ type: "@component/outer", args: { rows: [1, 2] } }, { outer, inner }), at(0));
  assert.ok(out.ok, JSON.stringify(out));
  const node = (out.value.document.body as Obj).children[0];
  assert.deepEqual(node.children[0].props.items, [1, 2]);
  assert.deepEqual(node.children[1], { type: "@component/inner", args: { label: "t" } });
});

test("画面に無いコンポーネントは配信の束から引く。文字列の中の ' と \\ はエスケープする", () => {
  const shared = { args: { q: "" }, body: { type: "text", props: { text: "${'「' + args.q + '」'}" } } };
  const out = detachComponent({ version: 1, body: { type: "column", children: [{ type: "@component/shared", args: { q: "it's \\ ok" } }] } }, at(0), { shared });
  assert.ok(out.ok);
  const text = (out.value.document.body as Obj).children[0].props.text;
  assert.equal(text, "${'「' + 'it\\'s \\\\ ok' + '」'}");
  assert.equal(resolve(text, {}), "「it's \\ ok」");
});
