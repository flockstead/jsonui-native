import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readableText } from "../src/expression-words.ts";
import { test } from "node:test";
import type { Json } from "../src/json.ts";
import { asyncSlotOf, dataReference, friendlyDataLabel, partsText, PREVIEW_DATA_STATE, pendingValue, SAMPLE_ITEM, sampleParts, withChosenStates, withDataSources } from "../src/sample-data.ts";

const declared = { product: { request: { endpoint: "cafe.product" } }, menu: { request: { endpoint: "menu" }, initial: { items: [{ name: "カフェラテ" }] } } };

test("withDataSources: 宣言した名前を取得できたものとして見せ、内側の宣言が外側を隠す", () => {
  assert.deepEqual(withDataSources(undefined, declared), {
    product: { status: "success", value: null, error: null },
    menu: { status: "success", value: { items: [{ name: "カフェラテ" }] }, error: null },
  });
  const outer = withDataSources(undefined, declared);
  assert.deepEqual(withDataSources(outer, { product: { request: {}, initial: { name: "が" } } }), {
    product: { status: "success", value: { name: "が" }, error: null },
    menu: { status: "success", value: { items: [{ name: "カフェラテ" }] }, error: null },
  });
  assert.equal(withDataSources(outer, undefined), outer);
  assert.equal(withDataSources(undefined, null), undefined);
  assert.deepEqual(withDataSources(undefined, {}), {});
});

test("dataReference: data.<名前>.value のパスと item のパスを目印にする（文字列の中・別の名前の一部は見ない）", () => {
  assert.deepEqual(dataReference("data.product.value.name"), { expression: "data.product.value.name", label: "product.name", fromItem: false, source: "product" });
  assert.deepEqual(dataReference("state.quantity * data.product.value.price"), { expression: "data.product.value.price", label: "product.price", fromItem: false, source: "product" });
  assert.deepEqual(dataReference("data.reviews.value.items.0.body ?? 'まだ'"), { expression: "data.reviews.value.items.0.body", label: "reviews.items.body", fromItem: false, source: "reviews" });
  assert.deepEqual(dataReference("data.cart.status"), { expression: "data.cart.status", label: "cart.status", fromItem: false, source: "cart" });
  assert.deepEqual(dataReference("item.name"), { expression: "item.name", label: "name", fromItem: true, source: null });
  assert.equal(dataReference("item"), null);
  assert.equal(dataReference("state.data.x"), null);
  assert.equal(dataReference("mydata.x"), null);
  assert.equal(dataReference("'data.product.value.name'"), null);
  assert.equal(dataReference("state.quantity"), null);
  assert.equal(dataReference(""), null);
  // value・item の後ろが名前の続きなら、別の名前。
  assert.deepEqual(dataReference("data.p.valueText"), { expression: "data.p.valueText", label: "p.valueText", fromItem: false, source: "p" });
  assert.deepEqual(dataReference("item == null ? data.x.value.y : ''"), { expression: "data.x.value.y", label: "x.y", fromItem: false, source: "x" });
  assert.deepEqual(dataReference("items.name"), null);
});

test("sampleParts: 取得したデータの所は、値がまだ無ければ目印（?? の既定より目印）", () => {
  const scope = { state: { quantity: 2 }, data: withDataSources(undefined, declared) ?? null };
  assert.deepEqual(sampleParts("${data.product.value.name}", scope), [{ kind: "data", label: "product.name" }]);
  assert.deepEqual(sampleParts("¥${state.quantity * data.product.value.price}（税込）", scope), [
    { kind: "text", text: "¥" },
    { kind: "data", label: "product.price" },
    { kind: "text", text: "（税込）" },
  ]);
  assert.deepEqual(sampleParts("${data.product.value.note ?? 'なし'}", scope), [{ kind: "data", label: "product.note" }]);
  // initial があれば、その値で描く。
  assert.deepEqual(sampleParts("${data.menu.value.items.0.name}❤️", scope), [{ kind: "text", text: "カフェラテ" }, { kind: "text", text: "❤️" }]);
  assert.deepEqual(sampleParts("数量 ${state.quantity}", scope), [{ kind: "text", text: "数量 " }, { kind: "text", text: "2" }]);
  assert.deepEqual(sampleParts("${state.nothing}", scope), [{ kind: "missing", name: "nothing" }]);
  assert.deepEqual(sampleParts("${item.name}", { ...scope, item: null }), [{ kind: "data", label: "name" }]);
  assert.deepEqual(sampleParts("${item.name}", { ...scope, item: { name: "が" } }), [{ kind: "text", text: "が" }]);
  assert.deepEqual(sampleParts("", scope), []);
  assert.deepEqual(sampleParts("ふつうの文字", scope), [{ kind: "text", text: "ふつうの文字" }]);
  assert.deepEqual(sampleParts(3, scope), []);
  assert.equal(partsText(sampleParts("${data.product.value.name}・${state.nothing}円", scope)), "‹product.name›・‹nothing›円");
});

test("pendingValue: まだ無い取得したデータを読む値なら目印（visible・画像・items に使う）", () => {
  const scope = { state: { on: true }, data: withDataSources(undefined, declared) ?? null };
  assert.equal(pendingValue("${data.product.value.drink == true}", scope), "product.drink");
  assert.equal(pendingValue("${data.product.value.image}", scope), "product.image");
  assert.equal(pendingValue("${data.menu.value.items}", scope), null);
  assert.equal(pendingValue("${state.on}", scope), null);
  assert.equal(pendingValue("https://example.com/a.png", scope), null);
  assert.equal(pendingValue(undefined, scope), null);
  assert.equal(pendingValue(true, scope), null);
  // item は、見本の項目の中だけ取得したデータとして扱う。
  assert.equal(pendingValue("${item.soldOut}", { ...scope, item: null }), null);
  assert.equal(pendingValue("${item.soldOut}", { ...scope, item: null, [SAMPLE_ITEM]: true }), "soldOut");
});

test("pendingValue: 値（initial・契約の見本）のあるデータソースの null・無いキーは目印にせず、式のまま評価する（#1501）", () => {
  const data = withDataSources(undefined, { d: { request: { endpoint: "x" }, initial: { x: null, y: 1 } }, none: { request: { endpoint: "n" } } }) ?? null;
  const scope = { state: {}, data };
  assert.equal(pendingValue("${data.d.value.x != null}", scope), null);
  assert.equal(pendingValue("${data.d.value.x == null}", scope), null);
  assert.equal(pendingValue("${data.d.value.missing}", scope), null);
  // 値がまだ無いデータソースは、今までどおり目印。
  assert.equal(pendingValue("${data.none.value.x != null}", scope), "none.x");
});

test("async が描くスロットは両実装と同じ表（schema/samples/async）に従い、絵の道具の取得の様子を式に見せる（#1457）", () => {
  const table = JSON.parse(readFileSync(new URL("../../../schema/samples/async/async.json", import.meta.url), "utf8")) as { cases: Array<{ name: string; published: Json; expect: string }> };
  for (const row of table.cases) assert.equal(asyncSlotOf(row.published), row.expect, row.name);
  const data = withDataSources(undefined, { order: { request: { endpoint: "o" }, initial: null, [PREVIEW_DATA_STATE]: { status: "error", error: { message: "x", data: { status: 404 } } } } }) as Record<string, Json>;
  assert.deepEqual(data.order, { status: "error", value: null, error: { message: "x", data: { status: 404 } } });
});

test("withChosenStates: 札で選んだ見せ方を画面の data に重ねる。読み直し中は値を残した loading（#1528）", () => {
  const data = withDataSources(undefined, { products: { request: { endpoint: "p" }, initial: { items: [1, 2] } }, member: { request: { endpoint: "m" } } });
  const reloading = withChosenStates(data, { products: "reloading" });
  assert.deepEqual((reloading as { products: Json }).products, { status: "loading", value: { items: [1, 2] }, error: null });
  assert.equal(asyncSlotOf((reloading as { products: Json }).products), "content");
  // 初めての読み込み中・失敗は値を落とし、async はそのスロットを描く。
  const loading = withChosenStates(data, { products: "loading", member: "error" }) as { products: Json; member: Json };
  assert.equal(asyncSlotOf(loading.products), "loading");
  assert.deepEqual(loading.member, { status: "error", value: null, error: { message: "取得できませんでした" } });
  assert.equal(asyncSlotOf(loading.member), "error");
  // 取得後・宣言に無い名前は変えない。値の無いデータソースの読み直し中は、初めての読み込み中と同じ。
  assert.deepEqual(withChosenStates(data, { products: "content", nope: "error" }), data);
  assert.equal(asyncSlotOf((withChosenStates(data, { member: "reloading" }) as { member: Json }).member), "loading");
});

test("取得したデータの目印は中の名前でなく呼び名で出す", () => {
  assert.equal(friendlyDataLabel("price"), "値段");
  assert.equal(friendlyDataLabel("product.title"), "見出し");
  assert.equal(friendlyDataLabel("screen.sections"), "読み込む中身");
  assert.equal(friendlyDataLabel(""), "読み込む中身");
});

test("sampleParts: 出し分けの式は、条件でなく出す方のデータの名前を目印にする（文字列の中の ? と ?? は出し分けと見ない）", () => {
  const scope = { data: withDataSources(undefined, { cart: { source: "cart" } }) ?? null };
  const label = (source: string) => sampleParts(`\${${source}}`, scope).map((part) => (part.kind === "data" ? part.label : part.kind));
  assert.deepEqual(label("data.cart.value.discount != null ? data.cart.value.total : data.cart.value.subtotal"), ["cart.total"]);
  assert.deepEqual(label("data.cart.value.name == 'か？?' ? '有り' : 'なし'"), ["cart.name"]);
  assert.deepEqual(label("data.cart.value.note ?? data.cart.value.title"), ["cart.note"]);
  // 出し分けが一部だけの式は、初めに読む物のまま。
  assert.deepEqual(label("data.cart.value.name + (data.cart.value.vip ? data.cart.value.rank : '')"), ["cart.name"]);
});

test("目印は、条件や添字の中で読むデータでなく、出るデータの名前にする", () => {
  const scope = { state: null, data: withDataSources(undefined, { p: { request: {} } }) ?? null };
  const labels = (text: string) => sampleParts(text, scope).map((part) => (part.kind === "data" ? part.label : part.kind === "text" ? part.text : "?"));
  assert.deepEqual(labels("${(!isEmpty(data.p.value.options) ? data.p.value.byTitle[(state.o ?? data.p.value.defaults[0])].price : data.p.value.price)}"), ["p.byTitle.price"]);
  assert.deepEqual(labels("${formatCurrency(data.p.value.rows[data.p.value.at].amount, 'JPY')}"), ["p.rows.amount"]);
  // 足すか足さないかだけの文字は、同じ名前の目印を 2 つ並べない。それだけの文なら、選べるように目印を出す。
  assert.deepEqual(labels("${data.p.value.total}${data.p.value.more ? '+' : ''} 件"), ["p.total", "", " 件"]);
  assert.deepEqual(labels("${data.p.value.more ? '+' : ''}"), ["p.more"]);
});

test("アプリが渡す値の目印は、左の一覧と同じ呼び名にする", () => {
  const parts = sampleParts("全部で ${env.cartCount} 件", { state: null, data: null });
  assert.deepEqual(parts[1], { kind: "missing", name: "env.cartCount" });
  assert.equal(friendlyDataLabel("env.cartCount"), "カートの数");
  assert.equal(readableText("${env.cartCount}"), "‹カートの数›");
  assert.equal(friendlyDataLabel("env.somethingElse"), "アプリが渡す値");
});

test("足すか足さないかだけの文字しか無い文は、目印を残す", () => {
  const scope = { state: null, data: withDataSources(undefined, { p: { request: {} } }) ?? null };
  const kinds = (text: string) => sampleParts(text, scope).map((part) => (part.kind === "data" ? part.label : part.kind === "text" ? part.text : "?"));
  assert.deepEqual(kinds("${data.p.value.sale ? 'セール中' : ''}${data.p.value.isNew ? '新着' : ''}"), ["p.sale", "p.isNew"]);
  assert.deepEqual(kinds(" ${data.p.value.sale ? 'セール中' : ''}"), [" ", "p.sale"]);
  assert.deepEqual(kinds("${data.p.value.images.0}"), ["p.images"]);
  assert.deepEqual(kinds("${data.p.value.sale ? find(data.p.value.variants, 'id', 1).price : ''}"), ["price"]);
});

test("アプリが渡す値は、条件でなく出る値で呼び、中の値は最後の名前で呼ぶ", () => {
  const word = (text: string) => sampleParts(text, { state: null, data: null }).map((part) => (part.kind === "missing" ? friendlyDataLabel(part.name) : part.kind)).join("");
  assert.equal(word("${env.route.title}"), "見出し");
  assert.equal(readableText("${env.route.title}"), "‹見出し›");
  assert.equal(word("${env.loggedIn ? state.price : state.name}"), "名前");
  assert.equal(word("${env.route.zzz}"), "アプリが渡す値");
});
