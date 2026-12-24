import assert from "node:assert/strict";
import { test } from "node:test";
import type { Json } from "../src/json.ts";
import { at, expressionMismatch, isTranslatable, localeLabel, localizedDocument, readTranslations, sourceTexts, textSpots } from "../src/locale-texts.ts";

const base: Json = {
  state: { title: "状態の文字は訳さない" },
  data: { items: { request: { title: "取得の文字も訳さない" } } },
  navigation: { title: "カート" },
  body: {
    type: "column",
    children: [
      { type: "text", id: "head", props: { text: "カート" } },
      { type: "text", props: { text: "合計 ${state.total} 円" } },
      { type: "text", props: { text: "${data.items.value.name}" } },
      { type: "text", props: { text: "123" } },
      { type: "button", props: { label: "注文する" }, onTap: [{ type: "toast", message: "注文しました" }] },
      { type: "textField", props: { placeholder: "クーポン 🎟️", bind: "state.code" } },
    ],
  },
};

test("訳す文言を集める（式だけ・数字だけ・state・data は除く。同じ文は 1 つ）", () => {
  assert.deepEqual(sourceTexts(base), ["カート", "合計 ${state.total} 円", "注文する", "注文しました", "クーポン 🎟️"]);
  assert.equal(isTranslatable("${a}"), false);
  assert.equal(isTranslatable("  "), false);
  assert.equal(isTranslatable("@color/primary"), false);
  assert.equal(isTranslatable("か\u3099"), true);
  assert.equal(isTranslatable("❤️"), false);
});

test("訳を当てた言語の版を作り、そこから訳の表を読み直す（往復）", () => {
  const table = new Map([["カート", "Cart"], ["注文する", "Order"], ["合計 ${state.total} 円", "Total ${state.total} yen"]]);
  const localized = localizedDocument(base, table) as { navigation: { title: string }; body: { children: Array<{ props: Record<string, string> }> } };
  assert.equal(localized.navigation.title, "Cart");
  assert.equal(localized.body.children[0]?.props.text, "Cart");
  assert.equal(localized.body.children[4]?.props.label, "Order");
  // 訳の無い文言は原文のまま。元の画面は変えない。
  assert.equal(localized.body.children[5]?.props.placeholder, "クーポン 🎟️");
  assert.equal((base as { navigation: { title: string } }).navigation.title, "カート");
  assert.deepEqual([...readTranslations(base, localized)].sort(), [...table].sort());
  assert.equal(readTranslations(base, null).size, 0);
});

test("元の画面を組み替えた後は、部品の種類か id が変わった所を訳にしない", () => {
  const localized = localizedDocument(base, new Map([["カート", "Cart"], ["注文する", "Order"]]));
  const changed = structuredClone(base) as { body: { children: Json[] } };
  // 先頭に部品を足すと、後ろの部品の場所が 1 つずれる。
  changed.body.children.unshift({ type: "image", props: { src: "x" } });
  const table = readTranslations(changed, localized);
  // バーのタイトルは同じ場所なので読める。ずれた本文の文字は読まない（種類が違う）。
  assert.equal(table.get("カート"), "Cart");
  assert.equal(table.has("注文する"), false);
});

test("訳で式を消した・変えたら知らせる", () => {
  assert.equal(expressionMismatch("合計 ${n} 円", "Total ${n} yen"), null);
  assert.deepEqual(expressionMismatch("合計 ${n} 円", "Total yen"), { missing: ["${n}"], extra: [] });
  assert.deepEqual(expressionMismatch("a", "${x}"), { missing: [], extra: ["${x}"] });
});

test("言語の名前", () => {
  assert.equal(localeLabel("en"), "英語（en）");
  assert.equal(localeLabel("sw"), "sw");
});

test("リリースの札の名前と候補の順（画面の後、テストの前）", async () => {
  const { entryLabel, releaseCandidates } = await import("../src/release.ts");
  assert.equal(entryLabel({ kind: "locale", name: "home@en" }), "画面「home」の英語（en）の版");
  const s = (name: string) => ({ name, draftHash: "a", publishedHash: null, updatedAt: "" });
  assert.deepEqual(releaseCandidates([s("home")], null, [], [], [], [s("home")], [s("home@en")]).map((c) => [c.kind, c.name]), [["screen", "home"], ["locale", "home@en"], ["tests", "home"]]);
});

test("部品に渡す値は、文字と分かる名前だけ訳す（知らない名前・商品を探す値・行き先・比べる値は訳さない）", () => {
  const document: Json = {
    components: { banner: { args: { note: "31 日まで", option: "すべて" }, body: { type: "text", props: { text: "${args.note}" } } } },
    body: {
      type: "@component/promoBanner",
      args: {
        eyebrow: "WINTER SALE", title: "冬の 30% ❤️", note: "12 月 31 日まて\u3099", catLabel: "充電器", items: [{ moreText: "ひとこと" }],
        option: "すべて", photo: "https://cdn.example/冬.jpg", productHandle: "冬の手袋", filter: { word: "冬" }, tag: "冬", route: "冬のセール", topName: "ゴールド", count: 3,
      },
      // 関数・アクションに渡す args は今までどおり。
      onTap: [{ type: "call", name: "pick", args: { tab: "すべて", note: "すべて" } }],
    },
    extra: { eyebrow: "メモ" },
  };
  assert.deepEqual(sourceTexts(document), ["31 日まで", "WINTER SALE", "冬の 30% ❤️", "12 月 31 日まて\u3099", "充電器", "ひとこと"]);
  // 前からある訳の表に「すべて」があっても、比べるのに使う値は変えない。
  const localized = localizedDocument(document, new Map([["すべて", "All"], ["31 日まで", "Until 31"]]));
  assert.equal(at(localized, ["components", "banner", "args", "note"]), "Until 31");
  assert.equal(at(localized, ["components", "banner", "args", "option"]), "すべて");
  assert.equal(at(localized, ["body", "args", "option"]), "すべて");
  assert.equal(at(localized, ["body", "onTap", 0, "args", "note"]), "すべて");
});

test("場合によって変わる文字の中の文も訳し、式と、つなぐ空白はそのまま残す", () => {
  const document: Json = { body: { type: "text", props: { text: "${env.n >= 3 ? '割引中' : 'あと ' + (3 - env.n) + ' 点で割引 ❤️'}" } } };
  assert.deepEqual(sourceTexts(document), ["割引中", "あと", "点で割引 ❤️"]);
  const table = new Map([["割引中", "It's on"], ["あと", "Add"], ["点で割引 ❤️", "more to save"]]);
  const localized = localizedDocument(document, table);
  assert.equal(at(localized, ["body", "props", "text"]), "${env.n >= 3 ? 'It\\'s on' : 'Add ' + (3 - env.n) + ' more to save'}");
  assert.deepEqual([...readTranslations(document, localized)], [...table]);
  // 式の中の比べる相手だけなら、訳す文は無い。
  assert.deepEqual(sourceTexts({ body: { type: "text", props: { text: "${item.kind == '割引' ? item.a : item.b}" } } }), []);
});

test("式の後ろに記号だけが続く・文字の中に } がある・前に空白がある式からも集める", () => {
  const texts = (text: string) => sourceTexts({ body: { type: "text", props: { text } } });
  assert.deepEqual(texts("${env.a ? '在庫あり' : '在庫なし'}!"), ["在庫あり", "在庫なし"]);
  assert.deepEqual(texts(" ${env.a ? 'はい }' : 'いいえ'}"), ["はい }", "いいえ"]);
  assert.deepEqual(texts("${env.a} 点"), ["${env.a} 点"]);
});

test("写真の説明・表のセル・グラフの項目の名前・カレンダーの日ごとの文字・目盛りの単位も訳す", () => {
  const document: Json = {
    version: 1,
    body: {
      type: "column",
      children: [
        { type: "image", props: { url: "https://a.example/春.jpg", alt: "春の新作 🌸" } },
        { type: "table", props: { columns: ["項目", { key: "size", title: "大きさ" }, { key: "p.name" }], rows: [["着丈", "68cm"], { size: "中くらい", id: "prod-a", p: { name: { text: "袖丈" } } }, [{ text: "あり", alt: "在庫あり" }, 3]] } },
        { type: "chart", props: { label: "name", series: [{ value: "n", name: "売上" }], items: [{ name: "1月", n: 1, id: "jan" }, { name: "2月", n: 2 }], valueSuffix: "円" } },
        { type: "calendar", props: { labels: { "2027-01-01": "お休み" } } },
        { type: "swipeCards", props: { leftLabel: "いらない" } },
      ],
    },
  };
  assert.deepEqual(new Set(sourceTexts(document)), new Set(["春の新作 🌸", "項目", "大きさ", "着丈", "68cm", "中くらい", "袖丈", "あり", "在庫あり", "1月", "2月", "売上", "円", "お休み", "いらない"]));
  const spots = textSpots(document).map(({ path }) => path.join("/"));
  assert.equal(new Set(spots).size, spots.length);
  assert.equal(JSON.stringify(localizedDocument(document, new Map([["着丈", "Length"], ["1月", "Jan"]]))).includes('["Length","68cm"]'), true);
});

test("一覧に直に書いた中身は、文字・写真の説明として出す名前なら、見慣れない名前でも訳す。比べる・探すのにも使う名前は集めない", () => {
  const row = (text: string): Json => ({ type: "text", props: { text } });
  const document: Json = {
    version: 1,
    body: {
      type: "list",
      props: { items: [{ season: "春の服 🌸", note: "か\u3099らす", kind: "冬", tag: "残りわずか", photo: "https://a.example/春.jpg", about: "桜の写真" }, { season: "夏の服" }] },
      template: { type: "column", children: [row("${item.season}"), row("${item.note}"), row("${item.kind}"), { ...(row("${item.tag}") as object), visible: "${contains(item.tag, '残り')}" }, { type: "text", props: { text: "NEW" }, visible: "${item.kind == '冬'}" }, { type: "image", props: { url: "${item.photo}", alt: "${item.about}" } }] },
    },
  };
  assert.deepEqual(new Set(sourceTexts(document)), new Set(["春の服 🌸", "か\u3099らす", "桜の写真", "夏の服", "NEW"]));
});

test("一覧の中身のうち、アクション・渡す値・計算・出し分けでも読む名前は、キーの順によらず訳さない。空かどうかの比べ・数の混ざり・51 件以上は構わない", () => {
  const texts = (node: Json, items: Json[] = [{ x: "冬" }]) => sourceTexts({ body: { type: "list", props: { items }, template: node } });
  const text: Json = { type: "text", props: { text: "${item.x}" } };
  const tap = { onTap: [{ type: "setState", path: "cat", value: "${item.x}" }] };
  assert.deepEqual(texts(text), ["冬"]);
  assert.deepEqual(texts({ ...text, ...tap }), []);
  assert.deepEqual(texts({ ...tap, ...text }), []);
  assert.deepEqual(texts({ type: "column", children: [text, { type: "button", props: { title: "見る" }, onTap: { type: "navigate", route: "search", params: { q: "${item.x}" } } }] }), ["見る"]);
  for (const visible of ["${contains(state.a, item.x)}", "${item.x == '冬'}", "${state.map[item.x]}", "${f(item)}"]) assert.deepEqual(texts({ ...text, visible }), [], visible);
  for (const visible of ["${item.x != null}", "${item.x != '' && state.a}", "${null != item.x}"]) assert.deepEqual(texts({ ...text, visible }), ["冬"], visible);
  assert.deepEqual(texts({ type: "text", props: { text: "${formatDate(timestamp(item.x), 'M/d')}" } }, [{ x: "2027-01-01T00:00:00+09:00" }]), []);
  assert.deepEqual(texts({ type: "column", children: [text, { type: "text", props: { text: "${item.price} 円" } }] }, [{ x: "冬", price: 100 }]), ["冬", "${item.price} 円"]);
  assert.equal(texts(text, Array.from({ length: 51 }, (_, i) => ({ x: `品 ${i}` }))).length, 51);
  assert.deepEqual(texts({ type: "@component/card", args: { note: "${item.x}", code: "${item.y}" } }, [{ x: "冬", y: "冬物" }]), ["冬"]);
  // 中の一覧の item は、別の 1 件。
  assert.deepEqual(texts({ type: "column", children: [text, { type: "list", props: { items: [{ x: "a" }] }, template: { type: "text", visible: "${item.x == 'a'}" } }] }), ["冬"]);
});
