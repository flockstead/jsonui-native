// テーマに無い名前を指すトークン（src/release-theme.ts）。ライブラリは指定なしとして描くので、両 OS で黙って色・余白が消える。
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Json } from "../src/json.ts";
import { checkDrafts, checkRelease } from "../src/release-check.ts";
import { checkThemeDefaults, checkThemeTokens, mergeThemes } from "../src/release-theme.ts";

const theme = {
  colors: { brand: "#123456", text: { light: "#000000", dark: "#FFFFFF" }, gone: null },
  spaces: { m: 16 },
  radii: { card: 12 },
  typography: { body: { fontSize: 15 } },
  styles: { primary: { background: "@color/brand" } },
  defaults: { button: "@style/primary", card: ["@style/primary", "@style/secondery"], text: "@style/body" },
};
const found = (document: unknown) => checkThemeTokens(document as Json, theme as Json).map((i) => `${i.path} ${i.message}`);

test("テーマに無い名前のトークンを、種類ごとのグループで引いて知らせる（綴りの近い名前も出す）", () => {
  const doc = {
    body: {
      type: "column",
      props: { background: "@color/brnd", padding: { top: "@space/m", bottom: "@radius/m" }, cornerRadius: "@radius/card", style: ["@style/primary", "@style/primry", null] },
      children: [
        { type: "text", props: { text: "@color/nothing", typography: "@typography/body", color: "@color/text" } },
        { type: "text", props: { text: "x", typography: "@typography/title", color: "@color/gone", border: { color: "@color/" } } },
      ],
    },
  };
  assert.deepEqual(found(doc), [
    "/body/props/background テーマの colors に brnd が無い（@color/brnd は指定なしとして描く）（brand の書き間違い？）",
    "/body/props/padding/bottom テーマの radii に m が無い（@radius/m は指定なしとして描く）",
    "/body/props/style/1 テーマの styles に primry が無い（@style/primry は指定なしとして描く）（primary の書き間違い？）",
    "/body/children/1/props/typography テーマの typography に title が無い（@typography/title は指定なしとして描く）",
    "/body/children/1/props/color テーマの colors に gone が無い（@color/gone は指定なしとして描く）",
    "/body/children/1/props/border/color @color/ に名前が無い（指定なしとして描く）",
  ]);
});

test("式の中の文字の定数のトークンも見て、state の初めの値と大文字小文字の違いは区別する", () => {
  const doc = {
    state: { c: "@color/nothing" },
    body: { type: "text", props: { text: "x", color: "${state.on ? '@color/brand' : '@color/Brand'}", background: "${'#FFF'}" } },
  };
  assert.deepEqual(found(doc), ["/body/props/color テーマの colors に Brand が無い（@color/Brand は指定なしとして描く）（brand の書き間違い？）"]);
});

test("テーマの defaults が styles に無い名前を指す所を知らせる", () => {
  assert.deepEqual(
    checkThemeDefaults(theme as Json).map((i) => `${i.path} ${i.message}`),
    [
      "/defaults/card/1 テーマの styles に secondery が無い（@style/secondery は使わない）",
      "/defaults/text テーマの styles に body が無い（@style/body は使わない）",
    ],
  );
});

test("checkRelease はテーマを渡したときだけ見て、骨格・部品の束も見る", () => {
  const screens = [{ name: "home", document: { body: { type: "text", props: { text: "x", color: "@color/brnd" } } } as Json }];
  const app = { initialRoute: "home", navigation: { tint: "@color/tnt" } };
  const library = { components: { card: { body: { type: "column", props: { background: "@color/srface" } } } } };
  assert.deepEqual(checkRelease(screens, null).filter((i) => i.kind === "theme"), []);
  const issues = checkRelease(screens, app as Json, { theme: { colors: { brand: "#000000" } } as Json, componentLibrary: library as Json }).filter((i) => i.kind === "theme");
  assert.deepEqual(
    issues.map((i) => `${i.screen ?? "(app)"} ${i.path}`),
    ["home /body/props/color", "(app) /navigation/tint", "(app) (束)/components/card/body/props/background"],
  );
});

test("公開の窓（checkDrafts）は配信にテーマがあるときだけ、どのテーマにも無い名前を知らせ、テーマごとの defaults も見る", () => {
  const screens = [{ name: "home", draft: { body: { type: "text", props: { text: "x", color: "@color/brand", background: "@color/night", padding: "@space/m" } } } as Json }];
  const apps = [{ name: "main", draft: { initialRoute: "home", navigation: { tint: "@color/tnt" } } as Json }];
  const themeIssues = (themes: Array<{ name: string; draft: Json | null }>) => checkDrafts(screens, apps, themes).filter((i) => i.kind === "theme").map((i) => `${i.app ?? i.screen ?? "-"} ${i.path}`);
  assert.deepEqual(themeIssues([]), []);
  assert.deepEqual(themeIssues([{ name: "既定", draft: null }]), []);
  assert.deepEqual(
    themeIssues([
      { name: "既定", draft: { colors: { brand: "#000000" }, styles: { a: {} }, defaults: { text: "@style/b" } } },
      { name: "dark", draft: { colors: { night: "#111111" } } },
    ]),
    ["home /body/props/padding", "main /navigation/tint", "- (テーマ 既定)/defaults/text"],
  );
});

test("mergeThemes はグループごとに名前を足し、null の値は数えない", () => {
  const merged = mergeThemes([{ colors: { a: "#000000", b: null } }, { colors: { c: "#FFFFFF" }, spaces: { m: 8 } }, null] as Json[]);
  assert.deepEqual(Object.keys((merged as { colors: object }).colors), ["a", "c"]);
  assert.deepEqual((merged as { spaces: object }).spaces, { m: 8 });
});
