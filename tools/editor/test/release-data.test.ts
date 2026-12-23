// データの契約（src/release-data.ts、#1070）。見本の応答に無いパスを読む式を知らせる。
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import type { Json } from "../src/json.ts";
import { checkDataContract, checkDataFields, type DataContract, parseDataContract } from "../src/release-data.ts";
import { checkRelease } from "../src/release-check.ts";
import { screensIn } from "../src/release-check-files.ts";
import { arrayChain, memberChains } from "../src/expression-reads.ts";

const doc = (value: unknown): Json => value as Json;

const contract: DataContract = {
  responses: [
    {
      match: { endpoint: "cart" },
      sample: {
        count: 2,
        note: null,
        lines: [
          { id: "a", 名前: "シャツ 👕", price: 1200, tags: [] },
          { id: "b", 名前: "がばん", price: 3400, sale: { rate: 10 }, tags: ["new"] },
        ],
        empty: [],
      },
    },
    { match: { endpoint: "user", version: 2 }, sample: { name: "ゆう" } },
  ],
};

const screen = (body: unknown, data: unknown = { cart: { request: { endpoint: "cart", page: "${state.page}" } } }) =>
  doc({ version: 1, data, body });
const text = (value: string) => ({ type: "text", props: { text: value } });
const messages = (document: Json) => checkDataContract(document, contract).map((i) => `${i.path} ${i.message}`);

test("memberChains は並びをいちばん長い所で返し、[式] の中も見る", () => {
  assert.deepEqual(memberChains("data.a.value.items[0].price + item['名前'] + data.b.value[item.k]", ["data", "item"]), [
    { root: "data", steps: [{ key: "a", dotted: true }, { key: "value", dotted: true }, { key: "items", dotted: true }, { index: 0 }, { key: "price", dotted: true }] },
    { root: "item", steps: [{ key: "名前", dotted: false }] },
    { root: "data", steps: [{ key: "b", dotted: true }, { key: "value", dotted: true }, null] },
    { root: "item", steps: [{ key: "k", dotted: true }] },
  ]);
  assert.deepEqual(memberChains("state.x + (", ["data"]), []);
  assert.deepEqual(arrayChain("slice(filter(data.a.value.items, 'x'), 0, 3)", ["data"])?.steps.length, 3);
  assert.equal(arrayChain("concat(data.a.value.items, [])", ["data"]), null);
});

test("見本にあるパスは何も言わない（配列は項目のどれかにあればよい・null と空の配列の先は見ない）", () => {
  const body = {
    type: "column",
    children: [
      text("${data.cart.value.count} ${data.cart.value.lines[1].sale.rate} ${data.cart.value.lines.0.名前}"),
      text("${data.cart.value.note.anything.deep} ${data.cart.value.empty[0].x} ${data.cart.status} ${data.cart.value[state.k].x}"),
      text("${data.other.value.zzz}"),
    ],
  };
  assert.deepEqual(messages(screen(body, { cart: { request: { endpoint: "cart" } }, other: { request: { endpoint: "nope" } } })), []);
});

test("見本に無いキー・型の違いを場所付きで知らせる", () => {
  const body = { type: "column", children: [text("${data.cart.value.total}"), text("${data.cart.value.count.x} ${data.cart.value.lines.first}")] };
  assert.deepEqual(messages(screen(body)), [
    "/body/children/0/props/text data.cart.value.total が見本の応答に無い（null になる）",
    "/body/children/1/props/text data.cart.value.count は見本の応答では数値で、data.cart.value.count.x は読めない（null になる）",
    "/body/children/1/props/text data.cart.value.lines は見本の応答では配列で、data.cart.value.lines.first は読めない（null になる）",
  ]);
});

test("式のキーで引いた所は、見本のそのオブジェクトの全部の値を候補にして先を確かめる（#1481）", () => {
  const days: DataContract = {
    responses: [{ match: { endpoint: "slots" }, sample: { days: { "2026-12-18": [{ key: "am", label: "午前中" }], "2026-12-19": [{ key: "pm", label: "午後", full: true }] }, none: {} } }],
  };
  const document = doc({
    version: 1,
    state: { date: "2026-12-18" },
    data: { r: { request: { endpoint: "slots" } } },
    body: {
      type: "column",
      children: [
        { type: "list", props: { items: "${data.r.value.days[state.date]}" }, template: text("${item.lable} ${item.label} ${item.full}") },
        text("${data.r.value.days[state.date][0].key} ${data.r.value.days[state.date][0].nope}"),
        // 空のオブジェクト・文字の値を式のキーで引いた先は形を決めない。
        text("${data.r.value.none[state.date].x} ${data.r.value.days[state.date][0].key[state.i].y}"),
      ],
    },
  });
  assert.deepEqual(
    checkDataContract(document, days).map((i) => `${i.path} ${i.message}`),
    [
      "/body/children/0/template/props/text item.lable が見本の応答に無い（null になる）",
      "/body/children/1/props/text data.r.value.days[…][0].nope が見本の応答に無い（null になる）",
    ],
  );
});

test("list の項目（item）は items の配列の項目の形を引き継ぎ、入れ子の list も追う", () => {
  const body = {
    type: "list",
    props: { items: "${slice(data.cart.value.lines, 0, 1)}" },
    template: {
      type: "column",
      children: [
        text("${item.名前} ${item.sale.rate} ${item.color}"),
        { type: "list", props: { items: "${item.tags}" }, template: text("${item.x}") },
      ],
    },
    empty: text("${item.anything}"),
  };
  assert.deepEqual(messages(screen(body)), [
    "/body/template/children/0/props/text item.color が見本の応答に無い（null になる）",
    "/body/template/children/1/template/props/text item は見本の応答では文字列で、item.x は読めない（null になる）",
  ]);
});

test("items が配列でなければ知らせる。ノードの data は外の同じ名前を隠す", () => {
  const body = {
    type: "column",
    data: { cart: { request: { endpoint: "user", version: 2 } } },
    children: [{ type: "list", props: { items: "${data.cart.value.name}" }, template: text("${item}") }, text("${data.cart.value.count}")],
  };
  assert.deepEqual(messages(screen(body)), [
    "/body/children/0/props/items items の data.cart.value.name は見本の応答では文字列で、配列でない（項目が出ない）",
    "/body/children/1/props/text data.cart.value.count が見本の応答に無い（null になる）",
  ]);
});

test("match は全部のキーが同じ値のときだけ当てる。先に書いたものが勝つ", () => {
  const body = text("${data.u.value.name} ${data.u.value.zzz}");
  assert.deepEqual(messages(screen(body, { u: { request: { endpoint: "user" } } })), []);
  assert.equal(messages(screen(body, { u: { request: { endpoint: "user", version: 2 } } })).length, 1);
});

test("契約の形の誤りを場所付きで返し、読めたものは使う", () => {
  const { contract: parsed, errors } = parseDataContract(
    doc({ responses: [{ match: { endpoint: "a" }, sample: { x: 1 } }, { match: {}, sample: 1 }, { match: { e: 1 } }, 3, { match: { e: 1 }, sample: null, extra: 1 }], other: 1 }),
  );
  assert.deepEqual(errors, [
    "/other: 知らないキー（使えるキー: responses）",
    "/responses/1/match: 1 つ以上のキーを持つオブジェクトで書く",
    "/responses/2/sample: 見本の応答が無い",
    "/responses/3: オブジェクトで書く",
    "/responses/4/extra: 知らないキー（使えるキー: match・sample・errors・description）",
  ]);
  assert.equal(parsed.responses.length, 2);
  assert.deepEqual(parseDataContract(doc([])).errors, ["契約はオブジェクトで書く"]);
});

test("失敗の見本 errors は {message, data?} の配列で書く（状態をたどる検査が読む。#1430）", () => {
  const ok = parseDataContract(doc({ responses: [{ match: { e: 1 }, sample: {}, errors: [{ message: "誤り", data: { fields: { zip: "形" } } }, { message: "通信" }] }] }));
  assert.deepEqual(ok.errors, []);
  assert.equal(ok.contract.responses.length, 1);
  const bad = parseDataContract(doc({ responses: [{ match: { e: 1 }, sample: {}, errors: [{ data: 1 }, { message: "x", code: 1 }] }, { match: { e: 2 }, sample: {}, errors: {} }] }));
  assert.deepEqual(bad.errors, [
    "/responses/0/errors/0: message（文字）を持つオブジェクトで書く",
    "/responses/0/errors/1/code: 知らないキー（使えるキー: message・data）",
    "/responses/1/errors: {message, data?} の配列で書く",
  ]);
});

test("部品の中身は、使う所で渡した args の形で見る（画面の components と部品の束）", () => {
  const card = {
    args: { item: null, label: "既定" },
    body: { type: "column", children: [text("${args.item.名前} ${args.item.color} ${args.label.x}"), { type: "@component/inner", args: { v: "${args.item.sale}" } }] },
  };
  const inner = { args: { v: null }, body: text("${args.v.rate} ${args.v.zzz}") };
  const body = { type: "list", props: { items: "${data.cart.value.lines}" }, template: { type: "@component/card", args: { item: "${item}" } } };
  const own = doc({ version: 1, data: { cart: { request: { endpoint: "cart" } } }, components: { card, inner }, body });
  assert.deepEqual(messages(own), [
    "/components/card/body/children/0/props/text args.item.color が見本の応答に無い（null になる）",
    "/components/card/body/children/0/props/text args.label は見本の応答では文字列で、args.label.x は読めない（null になる）",
    "/components/inner/body/props/text args.v.zzz が見本の応答に無い（null になる）",
  ]);
  // 部品の束の中身は (束) から始まる場所で知らせる。使っていない部品・式で形の分からない args は見ない。
  const shared = doc({ version: 1, components: { card, inner, unused: { body: text("${args.q.zzz}") } } });
  const screenOnly = doc({ version: 1, data: { cart: { request: { endpoint: "cart" } } }, body });
  assert.deepEqual(
    checkDataContract(screenOnly, contract, shared).map((i) => i.path),
    ["(束) /components/card/body/children/0/props/text", "(束) /components/card/body/children/0/props/text", "(束) /components/inner/body/props/text"],
  );
  const unknown = doc({ version: 1, body: { type: "@component/card", args: { item: "${state.x}" } } });
  assert.deepEqual(checkDataContract(unknown, contract, shared).map((i) => i.message), ["args.label は見本の応答では文字列で、args.label.x は読めない（null になる）"]);
});

test("見本のデータの契約（examples/shared/data-contract.json）で、見本の画面はどれも見本の応答に無いパスを読まず、型も食い違わない", () => {
  const root = new URL("../samples/", import.meta.url);
  const { contract: shared, errors } = parseDataContract(JSON.parse(readFileSync(new URL("../../../examples/shared/data-contract.json", import.meta.url), "utf8")) as Json);
  assert.deepEqual(errors, []);
  const run = (data: DataContract) => {
    const found: string[] = [];
    for (const entry of readdirSync(root, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const read = (name: string) => (existsSync(new URL(name, root)) ? (JSON.parse(readFileSync(new URL(name, root), "utf8")) as Json) : null);
      const screens = screensIn(new URL(`${entry.name}/`, root).pathname);
      const issues = checkRelease(screens, read(`${entry.name}.app.json`), { data, componentLibrary: read(`${entry.name}.components.json`) });
      for (const issue of issues) if (issue.kind === "contract" || issue.kind === "value") found.push(`${entry.name}/${issue.screen} ${issue.path} ${issue.message}`);
    }
    return found;
  };
  assert.deepEqual(run(shared), []);
  // 壊してみる：商品の応答から name を消すと、それを読む画面で赤になる。
  const nameless = JSON.parse(JSON.stringify(shared)) as { responses: Array<{ match: { endpoint?: string }; sample: Record<string, unknown> }> };
  for (const response of nameless.responses) if (response.match.endpoint === "product") delete response.sample.name;
  assert.ok(run(nameless as unknown as DataContract).some((line) => line.startsWith("catalog/") && line.includes("name")));
  // 壊してみる：ページの番号で名前が変わる endpoint も、契約が当たっている。
  const itemless = JSON.parse(JSON.stringify(shared)) as { responses: Array<{ match: { endpoint?: string }; sample: Record<string, unknown> }> };
  for (const response of itemless.responses) if (response.match.endpoint?.startsWith("catalog.history.")) delete response.sample.items;
  assert.ok(run(itemless as unknown as DataContract).some((line) => line.startsWith("catalog/") && line.includes("history")));
});

test("見本の応答の型で、式の型の食い違いを知らせる（kind value）。state だけで分かるものは重ねない", () => {
  const contract: DataContract = {
    responses: [
      { match: { endpoint: "p" }, sample: { price: 1200, name: "シャツ", note: null, items: [{ price: 100 }], mixed: [{ price: 1 }, { price: "1" }] } },
    ],
  };
  const values = (body: Json, state: Json = {}) =>
    checkRelease([{ name: "s", document: doc({ version: 1, state, data: { p: { request: { endpoint: "p" } } }, body }) }], null, { checkRoutes: false, data: contract })
      .filter((i) => i.kind === "value")
      .map((i) => i.message);
  const found = values(text("${'¥' + data.p.value.price}"));
  assert.equal(found.length, 1);
  assert.match(found[0] ?? "", /'¥'（文字）と data\.p\.value\.price（nullか数）を \+ でつないでいる.*（型はデータの契約の見本の応答から）$/);
  assert.equal(values(text("${data.p.value.name * 2}")).length, 1);
  assert.equal(values(text("${formatNumber(data.p.value.name)}")).length, 1);
  const list = (items: string, template: string) => ({ type: "list", props: { items }, template: text(template), empty: text("なし") });
  assert.equal(values(list("${data.p.value.items}", "${item.price + '円'}")).length, 1);
  // 項目ごとに型が違う・null（形を決めない）・status・合う型は知らせない。
  assert.equal(values(list("${data.p.value.mixed}", "${item.price + '円'}")).length, 0);
  assert.equal(values(text("${data.p.value.note + 1}")).length, 0);
  assert.equal(values(text("${data.p.status == 'loading'}")).length, 0);
  assert.equal(values(text("${data.p.value.price + 100}"), {}).length, 0);
  assert.equal(values(text("¥${data.p.value.price}")).length, 0);
  // 見本で数の値を条件に書くと、いつも真（読み込む前の null があるので data の値そのものは知らせない）。
  assert.equal(values({ type: "text", props: { text: "x" }, visible: "${data.p.value.price}" }).length, 0);
  assert.equal(values(list("${data.p.value.items}", "${item.price ? 'a' : 'b'}")).length, 0);
  assert.equal(values(text("${length(data.p.value.name) ? 'a' : 'b'}")).length, 0);
  // state だけで分かる食い違いは checkValues の 1 件だけ。
  assert.equal(values(text("${state.n * 2 + data.p.value.price}"), { n: "a" }).length, 1);
});

test("レビューで見つけた誤検出・落ちる入力（大きな見本・部品の中の data・部品の順・null の items・item のスロット・ノードの data の request）", () => {
  // 大きな見本の配列でも落ちず、候補が多すぎる所は形を決めない。
  const big: DataContract = { responses: [{ match: { endpoint: "big" }, sample: Array.from({ length: 300000 }, () => ({ name: "x" })) }] };
  const bigScreen = doc({ version: 1, data: { a: { request: { endpoint: "big" } } }, body: text("${data.a.value[0].zzz}") });
  assert.deepEqual(checkDataContract(bigScreen, big), []);

  const two: DataContract = {
    responses: [
      { match: { endpoint: "outer" }, sample: { outer: 1, items: null } },
      { match: { endpoint: "inner" }, sample: { inner: 1, other: 1 } },
    ],
  };
  const run = (value: unknown) => checkDataContract(doc(value), two).map((i) => `${i.path} ${i.message}`);
  // 部品の中は、使う所の祖先のノードの data で引く。
  assert.deepEqual(
    run({
      version: 1,
      data: { a: { request: { endpoint: "outer" } } },
      components: { c: { body: text("${data.a.value.inner} ${data.a.value.zzz}") } },
      body: { type: "column", data: { a: { request: { endpoint: "inner" } } }, children: [{ type: "@component/c" }] },
    }),
    ["/components/c/body/props/text data.a.value.zzz が見本の応答に無い（null になる）"],
  );
  // 使う所ごとに見える data が違う名前は見ない。
  assert.deepEqual(
    run({
      version: 1,
      data: { a: { request: { endpoint: "outer" } } },
      components: { c: { body: text("${data.a.value.inner}") } },
      body: { type: "column", children: [{ type: "@component/c" }, { type: "column", data: { a: { request: { endpoint: "inner" } } }, children: [{ type: "@component/c" }] }] },
    }),
    [],
  );
  // 部品の中で使う部品は、args の形が増えなくなってから見る（B は A より先に出てくるが、A から渡す形も入れる）。
  assert.deepEqual(
    run({
      version: 1,
      components: {
        B: { args: { x: null }, body: text("${args.x.a ?? args.x.b}") },
        A: { body: { type: "@component/B", args: { x: { b: 1 } } } },
      },
      body: { type: "column", children: [{ type: "@component/B", args: { x: { a: 1 } } }, { type: "@component/A" }] },
    }),
    [],
  );
  // items の行き着く値が null なら形を決めない。宣言していない引数は中身から見えない。
  assert.deepEqual(
    run({
      version: 1,
      data: { a: { request: { endpoint: "outer" } } },
      components: { c: { args: {}, body: text("${args.extra.q}") } },
      body: { type: "column", children: [{ type: "list", props: { items: "${data.a.value.items}" }, template: text("${item.q}") }, { type: "@component/c", args: { extra: 1 } }] },
    }),
    [],
  );
  // sectionHeader・onSwipeLeft は自分の項目、onPinTap・onRowTap は形を見ない（外の item を漏らさない）。
  const outer = (inner: unknown) => ({ version: 1, body: { type: "list", props: { items: [{ id: 1 }] }, template: inner } });
  assert.deepEqual(run(outer({ type: "list", props: { items: [{ date: "x" }] }, template: text("${item.date}"), sectionHeader: text("${item.date}") })), []);
  assert.deepEqual(run(outer({ type: "swipeCards", props: { items: [{ title: "x" }] }, template: text("${item.title}"), onSwipeLeft: { type: "setState", path: "t", value: "${item.title}" } })), []);
  assert.deepEqual(run(outer({ type: "map", props: { pins: [] }, onPinTap: { type: "setState", path: "t", value: "${item.title}" } })), []);
  assert.deepEqual(run(outer({ type: "table", props: { columns: ["A"], rows: [] }, onRowTap: { type: "setState", path: "t", value: "${item.size}" } })), []);
  // ノードの data の request は外の範囲で見る（同じ名前の外のデータソースを読む）。
  assert.deepEqual(
    run({
      version: 1,
      data: { a: { request: { endpoint: "outer" } } },
      body: { type: "column", data: { a: { request: { endpoint: "inner", id: "${data.a.value.outer}" } } }, children: [text("${data.a.value.inner}")] },
    }),
    [],
  );
});

test("契約の errors（失敗の見本）で、data.<名前>.error.data と request の onFailure の result.error.data のパスを見る（#1430）", () => {
  const { contract: withErrors } = parseDataContract(
    doc({
      responses: [
        { match: { endpoint: "addr" }, sample: { zip: "1000001" }, errors: [{ message: "閉店", data: { reason: "closed" } }] },
        { match: { endpoint: "addr.save" }, sample: {}, errors: [{ message: "入力に誤り", data: { fields: { street: "番地がありません" } } }] },
        { match: { endpoint: "free" }, sample: {}, errors: [{ message: "通信" }] },
      ],
    }),
  );
  const save = (endpoint: string, read: string) => ({
    type: "button",
    props: { title: "保存" },
    onTap: {
      type: "request",
      request: { endpoint },
      onSuccess: { type: "setState", path: "ok", value: "${result.error.data.nothing}" },
      onFailure: [
        { type: "setState", path: "err", value: read },
        { type: "custom", name: "log", onFailure: { type: "setState", path: "x", value: "${result.error.data.other}" } },
      ],
    },
  });
  const body = {
    type: "column",
    children: [
      text("${data.addr.error.data.reason} ${data.addr.error.data.code} ${data.addr.error.message}"),
      save("addr.save", "${result.error.data.fields.street} ${result.error.data.fields.zip}"),
      save("free", "${result.error.data.fields.zip}"),
      save("unknown", "${result.error.data.fields.zip}"),
    ],
  };
  const found = checkDataContract(screen(body, { addr: { request: { endpoint: "addr" } } }), withErrors).map((i) => `${i.path} ${i.message}`);
  assert.deepEqual(found, [
    "/body/children/0/props/text data.addr.error.data.code が見本の応答に無い（null になる）",
    "/body/children/1/onTap/onFailure/0/value result.error.data.fields.zip が見本の応答に無い（null になる）",
  ]);
});

test("list の key・section と paging の items・cursor・hasMore のパスも見本の応答で確かめる（#1504）", () => {
  const c: DataContract = { responses: [{ match: { endpoint: "h" }, sample: { items: [{ id: "1", month: "2026-12", sku: { code: "a" }, title: "a" }], next: { cursor: "c2" }, hasMore: true } }] };
  const screen = (paging: Json, props: Json): Json => ({
    version: 1,
    data: { h: { request: { endpoint: "h", params: { cursor: "${page.cursor}" } }, paging } },
    body: { type: "list", props: { items: "${data.h.value.items}", ...(props as object) }, sectionHeader: { type: "text", props: { text: "${item.month}" } }, template: { type: "text", props: { text: "${item.title}" } } },
  });
  const paths = (doc: Json) => checkDataContract(doc, c).map((i) => i.path);
  // 合っていれば何も言わない（点で区切ったパスも下る。items の "" は応答そのもの＝見ない）。
  assert.deepEqual(paths(screen({ items: "items", cursor: "next.cursor", hasMore: "hasMore" }, { key: "sku.code", section: "month" })), []);
  const wrong = checkDataContract(screen({ items: "itemz", cursor: "nextCursr", hasMore: "hasMoar" }, { key: "iid", section: "monht" }), c);
  assert.deepEqual(wrong.map((i) => i.path), ["/data/h/paging/items", "/data/h/paging/cursor", "/data/h/paging/hasMore", "/body/props/key", "/body/props/section"]);
  assert.match(wrong[1]?.message ?? "", /cursor の nextCursr.*1 ページ目と同じ cursor/);
  assert.match(wrong[4]?.message ?? "", /section の monht.*見出しで区切られない/);
  // 式の key・契約に当たらないデータソースは見ない。
  assert.deepEqual(paths(screen({ items: "items" }, { key: "${item.id}" })), []);
  assert.deepEqual(checkDataContract(screen({ items: "itemz" }, {}), { responses: [{ match: { endpoint: "x" }, sample: {} }] }), []);
});

test("data.<名前> の下の知らないキーと、paging の無いデータソースのページ送りのキーを知らせる（#1504）", () => {
  const doc = (paging: boolean, text: string): Json => ({
    version: 1,
    data: { h: { request: { endpoint: "h" }, ...(paging ? { paging: { items: "items" } } : {}) } },
    body: { type: "text", props: { text } },
  });
  const found = (d: Json) => checkDataFields(d).map((i) => i.message);
  assert.deepEqual(found(doc(true, "${data.h.status}${data.h.value.x}${data.h.error.message}${data.h.loadingMore}${data.h.hasMore}${data.h.moreError}")), []);
  assert.match(found(doc(true, "${data.h.moreErorr != null}")).join(), /data\.h\.moreErorr.*moreError の書き間違い/);
  assert.match(found(doc(false, "${data.h.loadingMore}")).join(), /paging を書いていない/);
  // 無いデータソース（data の検査が知らせる）・式のキーは見ない。ノードの data でも paging を見る。
  assert.deepEqual(found(doc(false, "${data.x.foo}${data.h[state.k]}")), []);
  const node: Json = { version: 1, body: { type: "column", data: { n: { request: { endpoint: "n" }, paging: { items: "" } } }, children: [{ type: "text", props: { text: "${data.n.hasMore}" } }] } };
  assert.deepEqual(found(node), []);
  // 公開の前の検査に kind data で出る。
  assert.ok(checkRelease([{ name: "s", document: doc(true, "${data.h.stauts}") }], null).some((i) => i.kind === "data" && /stauts/.test(i.message)));
});

test("setState で見本の値（項目・call の args）を入れた state は、その見本で中のパスを見る（#1535）", () => {
  const row = (onTap: unknown) => ({
    type: "list",
    props: { items: "${data.cart.value.lines}", key: "id" },
    template: { type: "text", id: "row", props: { text: "${item.名前}" }, onTap },
  });
  const pick = { type: "setState", path: "sel", value: "${item}" };
  const read = (expr: string) => text(expr);
  const withState = (state: unknown, ...children: unknown[]) =>
    doc({ version: 1, state, data: { cart: { request: { endpoint: "cart" } } }, body: { type: "column", children } });
  // 項目をそのまま入れる。見本に無いキー（price でなく prise）を知らせ、あるキー・入れ子の候補は通す。
  assert.deepEqual(messages(withState({ sel: null }, row(pick), read("${state.sel.prise}"), read("${state.sel.price} ${state.sel.sale.rate}"))), [
    "/body/children/1/props/text state.sel.prise が見本の応答に無い（null になる。state.sel は setState で入れる値の見本から）",
  ]);
  // 名前付きのアクションの args 経由でも同じ。
  const viaCall = doc({
    version: 1,
    state: {},
    data: { cart: { request: { endpoint: "cart" } } },
    actions: { open: { args: { s: null }, do: [{ type: "setState", path: "picked.line", value: "${args.s}" }] } },
    body: { type: "column", children: [row({ type: "call", name: "open", args: { s: "${item}" } }), read("${state.picked.line['名前x']}")] },
  });
  assert.deepEqual(messages(viaCall), [
    "/body/children/1/props/text state.picked.line['名前x'] が見本の応答に無い（null になる。state.picked.line は setState で入れる値の見本から）",
  ]);
  // 見ない：初めの値がある・形の分からない値も入れる・入力が書く・上下のパスにも書く。
  assert.deepEqual(messages(withState({ sel: { prise: 0 } }, row(pick), read("${state.sel.prise}"))), []);
  assert.deepEqual(messages(withState({ sel: null }, row([pick, { type: "setState", path: "sel", value: "${result.x}" }]), read("${state.sel.prise}"))), []);
  assert.deepEqual(messages(withState({ sel: null }, row(pick), { type: "textField", props: { bind: "sel.prise" } }, read("${state.sel.prise}"))), []);
  assert.deepEqual(messages(withState({ sel: null }, row([pick, { type: "setState", path: "sel.prise", value: 1 }]), read("${state.sel.prise}"))), []);
  assert.deepEqual(messages(withState({ sel: null }, row([pick, { type: "setState", path: "${state.k}", value: 1 }]), read("${state.sel.prise}"))), []);
});
