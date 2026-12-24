import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { isObject, type Json } from "../src/json.ts";
import {
  appearanceOf,
  colorNames,
  colorPair,
  colorUses,
  colorValue,
  isColorName,
  nextColorName,
  removeColor,
  renameColor,
  schemeOf,
  setAppearance,
  setColor,
  setColorSide,
  splitColor,
  themeColors,
  withNamedThemeColors,
  withThemeColors,
  type ColorSource,
  type Scheme,
} from "../src/theme.ts";

/** #rgb・#rgba・#rrggbb・#rrggbbaa を、共有の表と同じ #RRGGBBAA にする。 */
function normalize(hex: string): string {
  const digits = hex.slice(1);
  const full = digits.length <= 4 ? [...digits].map((d) => d + d).join("") : digits;
  return `#${(full.length === 6 ? `${full}FF` : full).toUpperCase()}`;
}

test("共有の表（schema/samples/theme/theme.json の resolve）と同じ見た目・色になる", () => {
  const table = JSON.parse(readFileSync(new URL("../../../schema/samples/theme/theme.json", import.meta.url), "utf8")) as { cases: Array<{ name: string; theme: Json; issues: string[]; resolve?: Record<Scheme, { scheme: Scheme; colors: Record<string, string> }> }> };
  let rows = 0;
  for (const row of table.cases) {
    if (row.resolve === undefined) continue;
    rows++;
    for (const device of ["light", "dark"] as const) {
      const want: { scheme: Scheme; colors: Record<string, string> } = row.resolve[device];
      const scheme = schemeOf(row.theme, device);
      assert.equal(scheme, want.scheme, `${row.name}: ${device}`);
      const got = Object.fromEntries([...themeColors(row.theme, scheme)].map(([name, value]) => [name, normalize(value)]));
      assert.deepEqual(got, want.colors, `${row.name}: ${device}`);
    }
  }
  assert.ok(rows >= 7, `only ${rows} rows`);
});

test("appearance: 書いていない・読めない値は system", () => {
  assert.equal(appearanceOf(null), "system");
  assert.equal(appearanceOf({}), "system");
  assert.equal(appearanceOf({ appearance: "Dark" }), "system");
  assert.equal(appearanceOf({ appearance: "dark" }), "dark");
  assert.equal(schemeOf({ appearance: "light" }, "dark"), "light");
  assert.equal(schemeOf({}, "dark"), "dark");
});

test("色の値: 文字列か、ちょうど light と dark の 2 つ", () => {
  assert.equal(colorValue("#fff", "dark"), "#fff");
  assert.equal(colorValue({ light: "#fff", dark: "#000" }, "dark"), "#000");
  assert.equal(colorValue({ light: "#fff", dark: "#000" }, "light"), "#fff");
  assert.equal(colorValue({ light: "#fff" }, "light"), undefined);
  assert.equal(colorValue({ light: "#fff", dark: "#000", x: "#111" }, "light"), undefined);
  assert.equal(colorValue("@color/x", "light"), undefined);
  assert.equal(colorValue("url(x)", "light"), undefined);
});

test("@color/… を表の色に置き換える（保存する JSON は変えない・無い名前はそのまま）", () => {
  const colors = new Map([["主", "#123456"], ["❤️", "#ff0000"]]);
  const doc: Json = { body: { type: "text", props: { color: "@color/主", background: "@color/無い", text: "@color/主 は色" }, children: [{ type: "divider", props: { color: "@color/❤️" } }] } };
  const before = JSON.stringify(doc);
  const shown = withThemeColors(doc, colors);
  assert.equal(JSON.stringify(doc), before);
  assert.ok(isObject(shown) && isObject(shown.body));
  assert.deepEqual(shown.body.props, { color: "#123456", background: "@color/無い", text: "@color/主 は色" });
  assert.deepEqual(shown.body.children, [{ type: "divider", props: { color: "#ff0000" } }]);
  // 置き換えるものが無ければ、同じ値（描き直しを増やさない）。
  const plain: Json = { body: { type: "text", props: { color: "#000" } } };
  assert.equal(withThemeColors(plain, colors), plain);
  assert.equal(withThemeColors(doc, new Map()), doc);
});

test("色を書く・消す・名前を変える・appearance を書く（元の値は変えない）", () => {
  const theme: Json = { colors: { a: "#000", b: "#111" }, spaces: { s: 8 } };
  const added = setColor(theme, "c", "#222");
  assert.deepEqual(added, { colors: { a: "#000", b: "#111", c: "#222" }, spaces: { s: 8 } });
  assert.deepEqual(theme, { colors: { a: "#000", b: "#111" }, spaces: { s: 8 } });
  assert.deepEqual(colorNames(renameColor(added, "a", "z")), ["z", "b", "c"]);
  assert.equal(renameColor(added, "a", "b"), null);
  assert.equal(renameColor(added, "missing", "q"), null);
  assert.deepEqual(removeColor(added, "b"), { colors: { a: "#000", c: "#222" }, spaces: { s: 8 } });
  assert.deepEqual(setAppearance(theme, "dark"), { colors: { a: "#000", b: "#111" }, spaces: { s: 8 }, appearance: "dark" });
  assert.deepEqual(setAppearance({ appearance: "dark" }, "system"), {});
  assert.deepEqual(setColor(null, "__proto__", "#fff"), JSON.parse('{"colors": {"__proto__": "#fff"}}'));
  assert.equal(nextColorName(null), "color");
  assert.equal(nextColorName({ colors: { color: "#000", color2: "#000" } }), "color3");
});

test("色の名前: 空・前後の空白・改行・65 文字は使えない", () => {
  assert.equal(isColorName("背景"), true);
  assert.equal(isColorName("brand/main"), true);
  assert.equal(isColorName(""), false);
  assert.equal(isColorName(" a"), false);
  assert.equal(isColorName("a\nb"), false);
  assert.equal(isColorName("a".repeat(64)), true);
  assert.equal(isColorName("a".repeat(65)), false);
});

test("色をライト・ダークで分ける・まとめる・片方を書く（並びの位置は変えない）", () => {
  const theme: Json = { appearance: "dark", colors: { brand: "#6B4A2F", text: "#333" } };
  const split = splitColor(theme, "brand", true);
  assert.deepEqual(split, { appearance: "dark", colors: { brand: { light: "#6B4A2F", dark: "#6B4A2F" }, text: "#333" } });
  assert.deepEqual(Object.keys(split.colors as object), ["brand", "text"]);
  const dark = setColorSide(split, "brand", "dark", "#E8C9A8");
  assert.deepEqual((dark.colors as Record<string, Json>).brand, { light: "#6B4A2F", dark: "#E8C9A8" });
  assert.deepEqual(themeColors(dark, "dark").get("brand"), "#E8C9A8");
  assert.deepEqual(themeColors(dark, "light").get("brand"), "#6B4A2F");
  const light = setColorSide(dark, "brand", "light", "#000000");
  assert.deepEqual((light.colors as Record<string, Json>).brand, { light: "#000000", dark: "#E8C9A8" });
  // まとめるとライトの色を残す。
  assert.deepEqual((splitColor(light, "brand", false).colors as Record<string, Json>).brand, "#000000");
  // もとのテーマは変えない。
  assert.deepEqual(theme, { appearance: "dark", colors: { brand: "#6B4A2F", text: "#333" } });
});

test("分けられない・まとめられない色はそのまま", () => {
  const theme: Json = { colors: { a: "#111", b: { light: "#fff", dark: "#000" }, c: { light: "#fff" }, d: 3 } };
  assert.deepEqual(splitColor(theme, "b", true), theme);
  assert.deepEqual(splitColor(theme, "a", false), theme);
  assert.deepEqual(splitColor(theme, "c", false), theme);
  assert.deepEqual(splitColor(theme, "d", true), theme);
  assert.deepEqual(splitColor(theme, "missing", true), theme);
  assert.deepEqual(setColorSide(theme, "a", "dark", "#222"), theme);
  assert.deepEqual(setColorSide(theme, "c", "dark", "#222"), theme);
  assert.equal(colorPair({ light: "#fff", dark: "#000", extra: 1 } as Json), null);
  assert.deepEqual(colorPair({ dark: "#000", light: "#fff" }), { light: "#fff", dark: "#000" });
  assert.equal(colorPair(null as unknown as Json), null);
  // 書いてある順のまま片方を書き換える。
  const reversed = setColorSide({ colors: { a: { dark: "#000", light: "#fff" } } }, "a", "light", "#eee");
  assert.deepEqual(Object.keys((reversed.colors as Record<string, Record<string, Json>>).a as object), ["dark", "light"]);
  assert.deepEqual((reversed.colors as Record<string, Json>).a, { dark: "#000", light: "#eee" });
});

test("名前付きのテーマの色をキャンバスの表に足す：既定のテーマが先に勝ち、名前付きは名前の順で先が勝つ", () => {
  const base = themeColors({ colors: { brand: "#111111" } } as Json, "light");
  const named = [
    { name: "zeta", theme: { colors: { shopBg: "#333333", brand: "#999999" } } as Json },
    { name: "alpha", theme: { colors: { shopBg: { light: "#222222", dark: "#000000" } } } as Json },
    { name: "empty", theme: null },
  ];
  const light = withNamedThemeColors(base, named, "light");
  assert.equal(light.get("brand"), "#111111");
  assert.equal(light.get("shopBg"), "#222222");
  assert.equal(withNamedThemeColors(base, named, "dark").get("shopBg"), "#000000");
  // 足すものが無ければ同じ表（キャンバスを描き直さない）。
  assert.equal(withNamedThemeColors(base, [], "light"), base);
  assert.equal(base.has("shopBg"), false);
});

test("色を使っている所を、式の中も含めて数える（名前は全部が合うときだけ）", () => {
  const sources: ColorSource[] = [
    ["ホーム", { body: { type: "column", props: { background: "@color/text2" }, children: [{ type: "text", props: { color: "${state.on ? '@color/text' : '@color/夜の色'}" } }] } }],
    ["カート", { a: ["@color/text", "@color/text", "@color/none", "@color/余り物", "@color/"] }],
    ["カート", { a: "説明の文字 @color/余り" }],
    ["壊れた画面", null],
  ];
  assert.deepEqual([...colorUses(["text", "text2", "夜の色", "余り"], sources)].sort((a, b) => (a[0] < b[0] ? -1 : 1)), [
    ["text", ["ホーム", "カート"]],
    ["text2", ["ホーム"]],
    ["夜の色", ["ホーム"]],
  ]);
  assert.equal(colorUses([], sources).size, 0);
  assert.equal(colorUses([""], [["a", "@color/none"]]).size, 0);
  // テーマの中の名前付きのスタイル・部品の既定値が使う色も数える（色の表そのものは数えない）。
  const theme: Json = { colors: { a: "#000000", b: "@color/a" }, styles: { card: { background: "@color/b" } }, defaults: { text: { color: "@color/c" } } };
  assert.deepEqual([...colorUses(["a", "b", "c"], [], theme).keys()], ["b", "c"]);
});
