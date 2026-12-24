import assert from "node:assert/strict";
import { test } from "node:test";
import type { Json } from "../src/json.ts";
import { checkRelease } from "../src/release-check.ts";
import { BUILTIN_ICONS, checkAppIcons, checkIcons } from "../src/release-icons.ts";

const icon = (name: string) => ({ type: "icon", props: { name } });
const screen = (children: unknown[], extra: Record<string, unknown> = {}) => ({ version: 1, ...extra, body: { type: "column", children } }) as Json;

test("組み込みに無いアイコンの名前を、語を分け合う名前と一緒に知らせる（#1425）", () => {
  const issues = checkIcons(screen([icon("chevron.right"), icon("chevronForward"), icon("heart.fill"), icon("${state.icon}")]), null);
  assert.deepEqual(issues.map((i) => i.path), ["/body/children/0/props/name"]);
  assert.match(issues[0]?.message ?? "", /chevron\.right は組み込み/);
  assert.match(issues[0]?.message ?? "", /近い名前: .*chevronForward/);
  assert.match(issues[0]?.message ?? "", /能力宣言の icons に書く/);
  assert.ok(BUILTIN_ICONS.has("home") && BUILTIN_ICONS.has("home.fill"));
});

test("式の分かれ道が返す文字の名前も見る。比べる相手の文字は見ない（#1600）", () => {
  const issues = checkIcons(
    screen([
      icon("${item.id == env.route.selected ? 'checkmark.circle.fill' : 'checkmark.circle'}"),
      icon("${state.on ? 'star.fill' : 'star'}"),
      icon("${state.icon ?? 'bolt'}"),
      icon("${item.kind == 'coffee' ? 'cup' : 'takeout'}"),
      // 分かれ道の値が文字をつなぐ式なら、その頭の文字は名前ではない。
      icon("${(length(state.picked) > 1 ? ' / ' + state.picked[1] : '') == '' ? 'checkCircle.fill' : 'info'}"),
    ]),
    null,
  );
  assert.deepEqual(
    issues.map((i) => i.message.split(" は")[0]),
    ["アイコンの名前 checkmark.circle.fill", "アイコンの名前 checkmark.circle", "アイコンの名前 bolt"],
  );
  assert.deepEqual(issues.map((i) => i.path), ["/body/children/0/props/name", "/body/children/0/props/name", "/body/children/2/props/name"]);
});

test("menu・swipeActions の項目、バーのボタン、骨格のタブも見る。アプリが宣言した名前は除く", () => {
  const doc = screen(
    [
      { type: "button", props: { title: "…" }, menu: [{ label: "共有", icon: "square.and.arrow.up" }, { label: "消す", icon: "trash" }] },
      { type: "list", items: [], template: { type: "text", props: { text: "x" }, swipeActions: { trailing: [{ label: "消す", icon: "bin" }] } } },
    ],
    { navigation: { title: "t", actions: [{ id: "a", label: "a", icon: "brandLogo" }] } },
  );
  assert.deepEqual(
    checkIcons(doc, null).map((i) => i.path),
    ["/body/children/0/menu/0/icon", "/body/children/1/template/swipeActions/trailing/0/icon", "/navigation/actions/0/icon"],
  );
  assert.deepEqual(checkIcons(doc, new Set(["brandLogo", "bin", "square.and.arrow.up"])), []);
  assert.deepEqual(
    checkAppIcons({ tabs: [{ id: "h", label: "ホーム", route: "home", icon: "house", selectedIcon: "home.fill" }] } as Json, null).map((i) => i.path),
    ["/tabs/0/icon"],
  );
});

test("アイコンが画像だけのタブを知らせる（読み込むまで何も出ない。#1855）", () => {
  const iconImage = { url: "https://example.com/a.png" };
  const app = { tabs: [{ iconImage }, { icon: "home", iconImage }, { icon: null, iconImage: null }, { icon: null, iconImage }] } as Json;
  assert.deepEqual(checkAppIcons(app, null).map((i) => i.path), ["/tabs/0/iconImage", "/tabs/3/iconImage"]);
});

test("公開前の検査に kind icon で出て、能力宣言の icons を読む", () => {
  const screens = [{ name: "s", document: screen([icon("brandLogo")]) }];
  assert.deepEqual(checkRelease(screens, null, { checkRoutes: false }).filter((i) => i.kind === "icon").map((i) => i.path), ["/body/children/0/props/name"]);
  assert.deepEqual(checkRelease(screens, null, { checkRoutes: false, app: { icons: ["brandLogo"] } }).filter((i) => i.kind === "icon"), []);
});

test("table のセルの icon も見る（配列の行・オブジェクトの行。式の行は見ない。#1697）", () => {
  const table = {
    type: "table",
    props: {
      columns: ["機能", { title: "在庫", key: "stock" }, { title: "印", key: "badge.mark" }],
      rows: [
        ["送料", { icon: "check", alt: "あり" }],
        ["ポイント", { icon: "checkmark" }],
        { stock: { text: "残り", icon: "truck" }, badge: { mark: { icon: "flag" } }, meta: { icon: "notACell" } },
        "${state.row}",
      ],
    },
  };
  const issues = checkIcons(screen([table]), null);
  assert.deepEqual(issues.map((i) => i.path), [
    "/body/children/0/props/rows/1/1/icon",
    "/body/children/0/props/rows/2/stock/icon",
    "/body/children/0/props/rows/2/badge/mark/icon",
  ]);
  assert.deepEqual(checkIcons(screen([table]), new Set(["checkmark", "truck", "flag"])), []);
});

test("左のボタンのアイコンも見る", () => {
  const doc = { navigation: { leadingActions: [{ id: "a", label: "A", icon: "menu" }, { id: "b", label: "B", icon: "noSuchIcon" }] }, body: { type: "column" } } as unknown as Json;
  assert.deepEqual(checkIcons(doc, null).map((i) => i.path), ["/navigation/leadingActions/1/icon"]);
});
