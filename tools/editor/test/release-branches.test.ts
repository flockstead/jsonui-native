import assert from "node:assert/strict";
import { test } from "node:test";
import type { Json } from "../src/json.ts";
import { checkBranches, MAX_COMBINATIONS } from "../src/release-branches.ts";
import { checkRelease } from "../src/release-check.ts";
import { conditionTerms } from "../src/expression-reads.ts";

const text = (label: string, visible: string) => ({ type: "text", props: { text: label }, visible });
const screen = (children: unknown[], extra: Record<string, unknown> = {}) => ({ ...extra, body: { type: "column", children } }) as Json;
const kinds = (document: Json) => checkBranches(document).map((i) => `${i.kind} ${i.path}`);

test("条件の式の読み取り：名前の並び・比べる文字・真偽だけの式に限る", () => {
  const terms = conditionTerms("data.p.value.stock == 'sold_out' && !state.notify || 'low' == item['stock']");
  assert.deepEqual(Object.fromEntries(terms ?? []), {
    "data.p.value.stock": { literals: ["sold_out"], truthy: false },
    "state.notify": { literals: [], truthy: true },
    "item.stock": { literals: ["low"], truthy: false },
  });
  for (const source of ["length(item.colors) > 0", "state.a + 1 == 2", "state[state.k] == 'x'", "state.a == state.b", "state.a ? true : false", "x ==", "日本語"]) {
    assert.equal(conditionTerms(source), null, source);
  }
  assert.deepEqual(Object.fromEntries(conditionTerms("true") ?? []), {});
});

test("在庫の状態で出し分け：比べていない値（予約受付中など）でどれも出ないのは取りこぼし", () => {
  const doc = screen([text("カートに入れる", "${data.p.value.stock == 'in_stock'}"), text("売り切れ", "${data.p.value.stock == 'sold_out'}")]);
  const issues = checkBranches(doc);
  assert.deepEqual(issues.map((i) => `${i.kind} ${i.path}`), ["gap /body/children"]);
  assert.match(issues[0]?.message ?? "", /data\.p\.value\.stock が 'in_stock'・'sold_out' のどれでもない/);
});

test("2 つが同時に出る値は矛盾", () => {
  const doc = screen([text("売り切れ", "${item.stock == 'sold_out'}"), text("入荷のお知らせ", "${item.stock != 'in_stock'}"), text("カート", "${item.stock == 'in_stock'}")]);
  const issues = checkBranches(doc);
  assert.deepEqual(issues.map((i) => i.kind), ["overlap"]);
  assert.match(issues[0]?.message ?? "", /item\.stock が 'sold_out'（\[\/0\] と \[\/1\]）/);
});

test("真偽で出し分けて、どの値でもちょうど 1 つ出るなら問題なし", () => {
  assert.deepEqual(kinds(screen([text("売り切れ", "${item.soldOut == true}"), text("カート", "${item.soldOut != true}")])), []);
  assert.deepEqual(kinds(screen([text("a", "${item.on}"), text("b", "${!item.on}")])), []);
  // null は false と同じに読む（範囲に足さない）。
  assert.deepEqual(kinds(screen([text("a", "${item.on == true}"), text("b", "${item.on == false}")])), []);
});

test("画面が文字の値の setState だけで決める state は、初めの値と書く値だけを試す", () => {
  const tab = (value: string) => ({ type: "button", props: { label: value }, onTap: { type: "setState", path: "tab", value } });
  const panels = [text("詳細", "${state.tab == 'details'}"), text("レビュー", "${state.tab == 'reviews'}")];
  assert.deepEqual(kinds(screen([tab("reviews"), ...panels], { state: { tab: "details" } })), []);
  // 式の値・bind で書くなら閉じていない（どれでもない値を試す）。
  assert.deepEqual(kinds(screen([{ type: "textField", bind: "tab" }, ...panels], { state: { tab: "details" } })), ["gap /body/children"]);
  assert.deepEqual(kinds(screen([{ type: "button", onTap: { type: "setState", path: "tab", value: "${item.id}" } }, ...panels], { state: { tab: "details" } })), ["gap /body/children"]);
  // 書かない値への分岐は試さない。初めの値で何も出なければ取りこぼし。
  assert.deepEqual(kinds(screen([tab("reviews"), ...panels], { state: { tab: "qa" } })), ["gap /body/children"]);
  // 別の頭のキーを式のパスで書いても、tab は閉じたまま。頭が式なら閉じない。
  const fav = { type: "button", onTap: { type: "setState", path: "fav.${item.id}", value: true } };
  assert.deepEqual(kinds(screen([tab("reviews"), fav, ...panels], { state: { tab: "details", fav: {} } })), []);
  const any = { type: "button", onTap: { type: "setState", path: "${item.key}", value: true } };
  assert.deepEqual(kinds(screen([tab("reviews"), any, ...panels], { state: { tab: "details" } })), ["gap /body/children"]);
});

test("いつも一緒に出る兄弟は 1 つのかたまり。かたまりが 1 つなら出し分けではない", () => {
  assert.deepEqual(kinds(screen([text("a", "${state.shown}"), text("b", "${state.shown}"), text("c", "${state.shown == true}")])), []);
  // 自分の吹き出しと相手の吹き出し（それぞれ 2 つの兄弟が一緒に出る）。
  const chat = screen([text("me1", "${item.me}"), text("me2", "${item.me}"), text("other1", "${!item.me}"), text("other2", "${!item.me}")]);
  assert.deepEqual(kinds(chat), []);
});

test("全部が一緒に出る値は「すべて」の選択とみなし、矛盾にしない", () => {
  const card = (cat: string) => text(cat, `\${state.cat == 'all' || state.cat == '${cat}'}`);
  const set = (value: string) => ({ type: "button", onTap: { type: "setState", path: "cat", value } });
  assert.deepEqual(kinds(screen([set("power"), set("audio"), card("power"), card("audio")], { state: { cat: "all" } })), []);
});

test("値を 2 つ読む出し分けは、組み合わせを全部試す", () => {
  const doc = screen([text("在庫あり・通知なし", "${item.inStock && !item.notify}"), text("在庫あり・通知あり", "${item.inStock && item.notify}")]);
  const issues = checkBranches(doc);
  assert.deepEqual(issues.map((i) => i.kind), ["gap"]);
  assert.match(issues[0]?.message ?? "", /item\.inStock が false、item\.notify が true \/ item\.inStock が false、item\.notify が false/);
});

test("読む値の違う兄弟・読めない式・組み合わせの多すぎる組は見ない", () => {
  assert.deepEqual(kinds(screen([text("新着", "${item.isNew}"), text("値下げ", "${item.salePrice != null}")])), []);
  assert.deepEqual(kinds(screen([text("a", "${length(item.colors) > 0}"), text("b", "${length(item.colors) == 0}")])), []);
  assert.deepEqual(kinds(screen([text("a", "true"), text("b", "${item.x} です")])), []);
  // 2 値の名前を 7 つ読むと 128 通りで上限を超える。
  const names = Array.from({ length: 7 }, (_, i) => `item.f${i}`);
  assert.ok(2 ** names.length > MAX_COMBINATIONS);
  assert.deepEqual(kinds(screen([text("a", `\${${names.join(" && ")}}`), text("b", `\${${names.join(" && ")} && false}`)])), []);
  // 6 つ（64 通り）なら見る。
  const six = names.slice(0, 6);
  assert.deepEqual(kinds(screen([text("a", `\${${six.join(" && ")}}`), text("b", `\${!${six[0]} && ${six.slice(1).join(" && ")}}`)])), ["gap /body/children"]);
});

test("入れ子の children・list の template の中も見て、公開の前の検査に kind branch で出る", () => {
  const inner = { type: "list", props: { items: "${data.items.value}" }, template: { type: "row", children: [text("a", "${item.kind == 'x'}"), text("b", "${item.kind == 'y'}")] } };
  const doc = screen([inner], { data: { items: { type: "fetch", request: { url: "https://example.com" } } } });
  const issues = checkRelease([{ name: "home", document: doc }], null);
  assert.deepEqual(issues.filter((i) => i.kind === "branch").map((i) => `${i.kind} ${i.screen} ${i.path}`), ["branch home /body/children/0/template/children"]);
});

// 取り込んだカルーセル（html-carousel.ts）の形：items を並びで書いた pager の template で、ページごとに `${index == N}` で出し分ける。
const pages = (count: number, items: Json): Json => ({
  version: 1,
  body: { type: "pager", props: { items }, template: { type: "stack", children: Array.from({ length: count }, (_, i) => ({ type: "text", props: { text: `p${i}` }, visible: `\${index == ${i}}` })) } },
});

test("items を並びで書いた template の index は 0 から数 - 1 までで閉じている（全部のページを書けば取りこぼしなし）", () => {
  assert.deepEqual(checkBranches(pages(3, [0, 1, 2])), []);
  // ページが 1 つ足りないなら、その番号でどれも出ない。
  const missing = checkBranches(pages(2, [0, 1, 2]));
  assert.equal(missing.length, 1);
  assert.match(missing[0]?.message ?? "", /index が 2/);
});

test("items が式（データ）・空・組み合わせの上限を超える並びなら、index は閉じず、今までどおり「どれでもない値」も試す", () => {
  for (const items of ["${data.slides}", [], Array.from({ length: MAX_COMBINATIONS + 1 }, (_, i) => i)] as Json[]) {
    const issues = checkBranches(pages(3, items));
    assert.equal(issues.length, 1, JSON.stringify(items).slice(0, 40));
    assert.match(issues[0]?.message ?? "", /どれでもない/);
  }
  assert.deepEqual(checkBranches(pages(3, Array.from({ length: MAX_COMBINATIONS }, (_, i) => i))).filter((i) => /どれでもない/.test(i.message)), []);
});

test("要素がみな文字・数なら item もその値で閉じる。中の template の items が式なら外の index・item を隠す", () => {
  const byItem: Json = {
    version: 1,
    body: { type: "list", props: { items: ["a", "b"] }, template: { type: "column", children: [{ type: "text", visible: "${item == 'a'}" }, { type: "text", visible: "${item == 'b'}" }] } },
  };
  assert.deepEqual(checkBranches(byItem), []);
  const nested: Json = {
    version: 1,
    body: { type: "pager", props: { items: [0, 1] }, template: { type: "list", props: { items: "${data.rows}" }, template: (pages(2, []) as { body: { template: Json } }).body.template } },
  };
  assert.equal(checkBranches(nested).length, 1);
});

test("先祖の visible が同じ値で絞っていれば、先祖が出ない値（兄弟ごと出ない）は取りこぼしにしない（#1359）", () => {
  const bar = (outer: string | undefined, under: "parent" | "grand" = "parent"): Json => {
    const row: Json = {
      type: "row",
      children: [
        { type: "button", props: { title: "取り消す" }, visible: "${data.order.value.status == 'received' || data.order.value.status == 'preparing'}" },
        { type: "button", props: { title: "もう一度" }, visible: "${data.order.value.status == 'delivered'}" },
      ],
    };
    const wrapped: Json = under === "parent" ? { ...(row as object), ...(outer === undefined ? {} : { visible: outer }) } : { type: "column", ...(outer === undefined ? {} : { visible: outer }), children: [row] };
    return { version: 1, data: { order: { request: { endpoint: "order" } } }, body: { type: "column", children: [wrapped] } };
  };
  const guard = "${data.order.value.status == 'received' || data.order.value.status == 'preparing' || data.order.value.status == 'delivered'}";
  // 先祖が無ければ「どれでもない値」で両方出ない。
  assert.equal(checkBranches(bar(undefined)).length, 1);
  // 親か、もっと上の先祖が同じ値で絞れば出ない。
  assert.deepEqual(checkBranches(bar(guard)), []);
  assert.deepEqual(checkBranches(bar(guard, "grand")), []);
  // 先祖が絞る範囲より子が狭ければ（delivered が先祖では出るのに子のどれも出ない）、取りこぼしのまま。
  const narrow = "${data.order.value.status == 'received' || data.order.value.status == 'preparing' || data.order.value.status == 'delivered' || data.order.value.status == 'shipped'}";
  const left = checkBranches(bar(narrow));
  assert.equal(left.length, 1);
  assert.match(left[0]?.message ?? "", /'shipped'/);
  // 先祖がほかの値も読むなら、その値を決められないので絞らない（今までどおり）。
  assert.equal(checkBranches(bar("${state.open && data.order.value.status == 'delivered'}")).length, 1);
});

test("組の読む値の一部だけを読む兄弟も、取りこぼしを埋めるものとして数える（#1423）", () => {
  // 読み込み中・失敗・中身：読み込み中は loading だけを読むが、loading が true の値をうめる。
  const states = [text("読み込み中", "${state.loading}"), text("失敗", "${!state.loading && state.loadFailed}"), text("中身", "${!state.loading && !state.loadFailed}")];
  assert.deepEqual(kinds(screen(states)), []);
  // 中身の条件を誤ると、3 つ合わせても出ない値が残る。
  const issues = checkBranches(screen([...states.slice(0, 2), text("中身", "${state.loading && !state.loadFailed}")]));
  assert.deepEqual(issues.map((i) => i.kind), ["gap"]);
  assert.match(issues[0]?.message ?? "", /state\.loadFailed が false、state\.loading が false/);
  // 一部だけを読む兄弟と同時に出ても矛盾にしない（新着の札と、新着かつ値下げの札）。
  assert.deepEqual(kinds(screen([text("新着", "${item.isNew}"), text("新着の値下げ", "${item.isNew && item.sale}"), text("ほか", "${!item.isNew || !item.sale}")])), []);
});

test("どれも出ない値の報告に、意図どおりのときの包み方を添え、そのとおり包むと消える（#1542）", () => {
  const screen = (wrap: boolean): Json => {
    const pair = [
      { type: "text", props: { text: "現在地を確かめています" }, visible: "${state.loc == 'locating'}" },
      { type: "text", props: { text: "地域を選ぶ" }, visible: "${state.loc == 'denied'}" },
    ];
    return {
      version: 1,
      state: { loc: "locating" },
      body: {
        type: "column",
        children: [
          wrap ? { type: "column", visible: "${state.loc == 'locating' || state.loc == 'denied'}", children: pair } : pair[0]!,
          ...(wrap ? [] : [pair[1]!]),
          { type: "text", props: { text: "店舗の一覧" } },
          { type: "button", props: { title: "使う" }, onTap: { type: "setState", path: "loc", value: "ok" } },
          { type: "button", props: { title: "断る" }, onTap: { type: "setState", path: "loc", value: "denied" } },
        ],
      },
    };
  };
  const bare = checkBranches(screen(false));
  assert.equal(bare.length, 1);
  assert.match(bare[0]!.message, /column で包み/);
  assert.deepEqual(checkBranches(screen(true)), []);
});
