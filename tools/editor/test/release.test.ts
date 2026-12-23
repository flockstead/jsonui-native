import assert from "node:assert/strict";
import { test } from "node:test";
import type { HostingRelease, HostingScreen } from "../src/hosting-client.ts";
import { canRollback, conflictText, entryChange, entryKey, entryLabel, initialChoice, issuesForChosen, keptChoice, leftOutBases, leftOutLibraries, releaseCandidates, usedComponents, withLocales } from "../src/release.ts";
import { checkRelease, type CheckIssue } from "../src/release-check.ts";

const s = (name: string, draftHash: string | null, publishedHash: string | null): HostingScreen => ({ name, draftHash, publishedHash, updatedAt: "" });

test("まとめて公開の候補は、公開中と違う下書きのある札だけ。画面 → テーマ → アプリの骨格の順", () => {
  const candidates = releaseCandidates(
    [s("detail", "d2", "d1"), s("home", "h1", "h1"), s("about", "a1", null), s("empty", null, null)],
    s("_theme", "t2", "t1"),
    [s("shop", "p1", null), s("cafe", "c1", "c1")],
  );
  assert.deepEqual(candidates, [
    { kind: "screen", name: "about", hash: "a1", publishedHash: null },
    { kind: "screen", name: "detail", hash: "d2", publishedHash: "d1" },
    { kind: "theme", name: null, hash: "t2", publishedHash: "t1" },
    { kind: "app", name: "shop", hash: "p1", publishedHash: null },
  ]);
  assert.deepEqual(releaseCandidates([], null, []), []);
  // 部品の束は画面より先（画面が使う部品を先に公開する）。
  const library = { name: "shop", draftHash: "c".repeat(64), publishedHash: null, updatedAt: "" };
  const screen = { name: "home", draftHash: "d".repeat(64), publishedHash: null, updatedAt: "" };
  assert.deepEqual(releaseCandidates([screen], null, [], [library]).map((c) => [c.kind, c.name]), [["components", "shop"], ["screen", "home"]]);
  assert.equal(entryLabel({ kind: "components", name: "shop" }), "店の共通のコンポーネント「shop」");
  assert.equal(entryKey({ kind: "components", name: "shop" }), "components:shop");
  // 名前付きのテーマは既定のテーマの後、骨格の前（骨格が指すテーマを先に公開する）。
  const named = { name: "shop", draftHash: "e".repeat(64), publishedHash: null, updatedAt: "" };
  const app = { name: "shop", draftHash: "f".repeat(64), publishedHash: null, updatedAt: "" };
  assert.deepEqual(releaseCandidates([screen], null, [app], [], [named]).map((c) => [c.kind, c.name]), [["screen", "home"], ["namedTheme", "shop"], ["app", "shop"]]);
  assert.equal(entryLabel({ kind: "namedTheme", name: "shop" }), "テーマ「shop」");
  assert.equal(entryKey({ kind: "namedTheme", name: "shop" }), "namedTheme:shop");
  assert.deepEqual(releaseCandidates([], s("_theme", "t", "t"), []), []);
  // 画面のテスト（#1159）は画面の後。同じ名前の画面とは別の札。公開中と同じテストは出さない。
  const tests = { name: "home", draftHash: "1".repeat(64), publishedHash: null, updatedAt: "" };
  assert.deepEqual(releaseCandidates([screen], null, [app], [library], [], [tests, { ...tests, name: "same", publishedHash: tests.draftHash }]).map((c) => [c.kind, c.name]), [["components", "shop"], ["screen", "home"], ["tests", "home"], ["app", "shop"]]);
  assert.equal(entryLabel({ kind: "tests", name: "home" }), "画面「home」のテスト");
  assert.notEqual(entryKey({ kind: "tests", name: "home" }), entryKey({ kind: "screen", name: "home" }));
});

test("札の名前と鍵：同じ名前の画面とアプリは別の札。日本語・絵文字の名前もそのまま", () => {
  assert.equal(entryLabel({ kind: "screen", name: "home" }), "画面「home」");
  assert.equal(entryLabel({ kind: "theme", name: null }), "テーマ");
  assert.equal(entryLabel({ kind: "app", name: "ひとこと📱" }), "アプリ全体の設定「ひとこと📱」");
  assert.notEqual(entryKey({ kind: "screen", name: "x" }), entryKey({ kind: "app", name: "x" }));
  assert.equal(entryKey({ kind: "theme", name: null }), "theme");
});

test("札の動き・戻せるか・合わなかった札の文", () => {
  assert.equal(entryChange({ kind: "screen", name: "a", hash: "b", previousHash: null }), "新しく公開");
  assert.equal(entryChange({ kind: "screen", name: "a", hash: "b", previousHash: "a" }), "更新");
  assert.equal(entryChange({ kind: "screen", name: "a", hash: "b", previousHash: "b" }), "変わらず");
  assert.equal(entryChange({ kind: "screen", name: "a", hash: null, previousHash: "b" }), "公開をやめた");
  const release: HostingRelease = { id: "r", kind: "publish", note: "", reverts: null, revertedBy: null, actor: "", at: "", entries: [] };
  assert.equal(canRollback(release), true);
  assert.equal(canRollback({ ...release, revertedBy: "r2" }), false);
  assert.equal(conflictText(undefined), null);
  assert.equal(conflictText([]), null);
  assert.equal(conflictText([{ kind: "screen", name: "detail" }, { kind: "theme", name: null }]), "合わなかった札: 画面「detail」、テーマ");
});

test("公開の窓で初めに選ぶのは、開いている画面とその言語の版・テストだけ。ほかの画面・アプリ全体の設定は選ばない", () => {
  const candidates = releaseCandidates(
    [s("fukubukuro", "f1", null), s("account", "a2", "a1")],
    s("_theme", "t2", "t1"),
    [s("main", "m2", "m1"), s("fukubukuro", "p1", null)],
    [s("store", "c2", "c1")],
    [],
    [s("fukubukuro", "e1", null), s("account", "e2", null)],
    [s("fukubukuro@en", "l1", null), s("account@en", "l2", null), s("home@en", "l3", null), s("_components.store@en", "l4", null), s("_app.main@en", "l5", null)],
  );
  assert.deepEqual([...initialChoice(candidates, { kind: "screen", name: "fukubukuro" })].sort(), ["locale:fukubukuro@en", "screen:fukubukuro", "tests:fukubukuro"]);
  assert.deepEqual([...initialChoice(candidates, { kind: "translation" })].sort(), ["locale:home@en"]);
  assert.deepEqual([...initialChoice(candidates, { kind: "components", name: "store" })].sort(), ["components:store", "locale:_components.store@en"]);
  // 手で選んだときも、その言語の版を一緒に選ぶ。
  assert.deepEqual(withLocales(candidates, "screen:account"), ["screen:account", "locale:account@en"]);
  assert.deepEqual(withLocales(candidates, "app:main"), ["locale:_app.main@en", "app:main"]);
  assert.deepEqual(withLocales(candidates, "theme"), ["theme"]);
  // 言語の版だけを選ぶと、出していない変更のある元の札を知らせる。
  assert.deepEqual(leftOutBases(candidates, new Set(["locale:account@en", "locale:_components.store@en", "locale:home@en"])).map(entryKey), ["components:store", "screen:account"]);
  assert.deepEqual(leftOutBases(candidates, new Set(["locale:account@en", "screen:account"])), []);
  // 何も選んでいない・画面を開いているが変更が無いときは、画面そのものは選ばない。
  assert.deepEqual([...initialChoice(candidates, null)], []);
  assert.deepEqual([...initialChoice(candidates, { kind: "screen", name: "home" })], ["locale:home@en"]);
  assert.deepEqual([...initialChoice([], { kind: "screen", name: "home" })], []);
});

test("公開・破棄の後に取り直しても、選んでいなかった札・新しく増えた札は選ばない", () => {
  const after = releaseCandidates([s("a", "a1", null), s("new", "n1", null)], null, []);
  assert.deepEqual([...keptChoice(after, new Set(["screen:a", "screen:gone"]))], ["screen:a"]);
  assert.deepEqual([...keptChoice(after, new Set())], []);
});

test("選んだ画面が使う共通のコンポーネントに出していない変更があれば、選んでいない束を返す", () => {
  const candidates = releaseCandidates([s("a", "a1", null)], null, [], [s("store", "c2", "c1"), s("other", "o2", "o1")]);
  const owners = new Map([["promoBanner", "store"], ["card", "other"]]);
  assert.deepEqual(leftOutLibraries(candidates, new Set(["screen:a"]), ["promoBanner", "unknown"], owners).map((c) => c.name), ["store"]);
  assert.deepEqual(leftOutLibraries(candidates, new Set(["screen:a", "components:store"]), ["promoBanner"], owners), []);
  assert.deepEqual(leftOutLibraries(candidates, new Set(["screen:a"]), [], owners), []);
  // 束に変更が無ければ、使っていても知らせない。
  assert.deepEqual(leftOutLibraries(releaseCandidates([s("a", "a1", null)], null, []), new Set(["screen:a"]), ["promoBanner"], owners), []);
});

test("画面が使う共通のコンポーネントは、中で使うものまでたどる。画面が自分で持つ名前は数えない", () => {
  const library = { card: { type: "column", children: [{ type: "@component/badge" }] }, badge: { type: "@component/card" }, alone: { type: "text" } };
  const screen = { body: { type: "column", children: [{ type: "@component/card" }] } };
  assert.deepEqual([...usedComponents([screen, null], library)].sort(), ["badge", "card"]);
  assert.deepEqual([...usedComponents([{ ...screen, components: { card: { type: "@component/alone" } } }], library)], ["alone"]);
  assert.deepEqual([...usedComponents([], library)], []);
});

test("検査の知らせは、選んだ画面のもの・画面に結び付かないもの・画面の間の食い違いだけにする。束・テーマ・骨格を選んだら全部", () => {
  const issue = (screen: string | null, kind: CheckIssue["kind"] = "layout", message = "") => ({ screen, kind, message });
  const [a, b, none] = [issue("a"), issue("b"), issue(null)];
  const result = issue("c", "result", "a は back で result を返さないので、onResult は走らない");
  const params = issue("c", "route", "env.route.id を読むが、どれも渡さない");
  const missing = issue("c", "route", "行き先の画面 x が公開する画面の中に無い");
  const issues = [a, b, none, result, params, missing];
  assert.deepEqual(issuesForChosen(issues, [{ kind: "screen", name: "a" }]), [a, none, result, params]);
  assert.deepEqual(issuesForChosen(issues, [{ kind: "locale", name: "b@en" }]), [b, none, result, params]);
  assert.deepEqual(issuesForChosen(issues, []), [none, result, params]);
  const wide = [{ kind: "components", name: "store" }, { kind: "theme", name: null }, { kind: "namedTheme", name: "x" }, { kind: "app", name: "shop" }, { kind: "locale", name: "_components.store@en" }, { kind: "locale", name: "_app.shop@en" }] as const;
  for (const entry of wide) assert.deepEqual(issuesForChosen(issues, [{ kind: "screen", name: "a" }, entry]), issues);
});

test("画面の間の食い違いの見分けが、公開の前の検査の実際の文と合う", () => {
  const go = { type: "button", title: "開く", onTap: [{ type: "navigate", route: "detail", onResult: [{ type: "back" }] }] };
  const screens = [{ name: "list", document: { version: 1, body: go } }, { name: "detail", document: { version: 1, body: { type: "text", text: "${env.route.id}" } } }] as never;
  const found = checkRelease(screens, { version: 1, tabs: [{ route: "list", title: "一覧" }] } as never);
  const shown = issuesForChosen(found, [{ kind: "screen", name: "none" }]);
  assert.deepEqual([...new Set(shown.map((i) => `${i.screen} ${i.kind}`))].sort(), ["detail route", "list result"]);
});
