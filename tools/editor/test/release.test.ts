import assert from "node:assert/strict";
import { test } from "node:test";
import type { HostingRelease, HostingScreen } from "../src/hosting-client.ts";
import { canRollback, changedText, chosenFirst, conflictText, entryChange, entryKey, entryLabel, frontChoice, initialChoice, issuesForChosen, keptChoice, leftOutBases, leftOutLibraries, missingComponents, unreleasedComponents, publishedText, releaseCandidates, rollbackText, rolledBackText, usedComponents, withLocales } from "../src/release.ts";
import { checkRelease, type CheckIssue } from "../src/release-check.ts";

const s = (name: string, draftHash: string | null, publishedHash: string | null): HostingScreen => ({ name, draftHash, publishedHash, updatedAt: "" });

test("まとめて公開の候補は、公開中と違う下書きのある札だけ。画面 → テーマ → アプリの骨格の順", () => {
  const candidates = releaseCandidates(
    [s("detail", "d2", "d1"), s("home", "h1", "h1"), s("about", "a1", null), s("empty", null, null)],
    s("_theme", "t2", "t1"),
    [s("shop", "p1", null), s("cafe", "c1", "c1")],
  );
  assert.deepEqual(candidates, [
    { kind: "screen", name: "about", hash: "a1", publishedHash: null, updatedAt: "" },
    { kind: "screen", name: "detail", hash: "d2", publishedHash: "d1", updatedAt: "" },
    { kind: "theme", name: null, hash: "t2", publishedHash: "t1", updatedAt: "" },
    { kind: "app", name: "shop", hash: "p1", publishedHash: null, updatedAt: "" },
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
  // 画面のテストは画面の後。同じ名前の画面とは別の札。公開中と同じテストは出さない。
  const tests = { name: "home", draftHash: "1".repeat(64), publishedHash: null, updatedAt: "" };
  assert.deepEqual(releaseCandidates([screen], null, [app], [library], [], [tests, { ...tests, name: "same", publishedHash: tests.draftHash }]).map((c) => [c.kind, c.name]), [["components", "shop"], ["screen", "home"], ["tests", "home"], ["app", "shop"]]);
  assert.equal(entryLabel({ kind: "tests", name: "home" }), "画面「home」のテスト");
  assert.notEqual(entryKey({ kind: "tests", name: "home" }), entryKey({ kind: "screen", name: "home" }));
});

test("札の名前と鍵：同じ名前の画面とアプリは別の札。日本語・絵文字の名前もそのまま", () => {
  assert.equal(entryLabel({ kind: "screen", name: "home" }), "画面「home」");
  // 画面の題で呼ぶ（言語の版・テストも）。
  const title = (name: string) => (name === "home" ? "ホーム" : name);
  assert.equal(entryLabel({ kind: "screen", name: "home" }, title), "画面「ホーム」");
  assert.equal(entryLabel({ kind: "tests", name: "home" }, title), "画面「ホーム」のテスト");
  assert.equal(entryLabel({ kind: "locale", name: "home@en" }, title), "画面「ホーム」の英語（en）の版");
  assert.equal(entryLabel({ kind: "app", name: "home" }, title), "アプリ全体の設定「home」");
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
  assert.equal(conflictText([{ kind: "screen", name: "detail" }, { kind: "theme", name: null }]), "合わなかったもの: 画面「detail」、テーマ");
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
  // チェックを外して取り直しても、開いた所の札は前に残る。選んだほかの札も前に出る。
  assert.deepEqual([...frontChoice(candidates, { kind: "screen", name: "home" }, new Set())], ["locale:home@en"]);
  assert.deepEqual([...frontChoice(candidates, null, new Set(["screen:x"]))], ["screen:x"]);
  // 翻訳からは、選ばなかった言語の版も隠さない。
  assert.deepEqual([...frontChoice(candidates, { kind: "translation" }, new Set())], candidates.filter((c) => c.kind === "locale").map(entryKey));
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
  // まだ 1 度も出していないものは、束を選んでいないときだけ、画面が壊れるものとして挙げる。
  const uses = { body: { type: "@component/promoBanner" } };
  const facts = { library: { promoBanner: {} }, owners, released: {} };
  const left = leftOutLibraries(candidates, new Set(["screen:a"]), ["promoBanner"], owners);
  assert.deepEqual(missingComponents([uses, uses], left, facts), [{ name: "promoBanner", library: "store" }]);
  assert.deepEqual(missingComponents([uses], [], facts), []);
  assert.deepEqual(missingComponents([uses], left, { ...facts, released: { promoBanner: {} } }), []);
  // 束に変更が無ければ、使っていても知らせない。
  assert.deepEqual(leftOutLibraries(releaseCandidates([s("a", "a1", null)], null, []), new Set(["screen:a"]), ["promoBanner"], owners), []);
});

test("画面が使う共通のコンポーネントは、中で使うものまでたどる。画面が自分で持つ名前は数えない", () => {
  const library = { card: { type: "column", children: [{ type: "@component/badge" }] }, badge: { type: "@component/card" }, alone: { type: "text" } };
  const screen = { body: { type: "column", children: [{ type: "@component/card" }] } };
  assert.deepEqual([...usedComponents([screen, null], library)].sort(), ["badge", "card"]);
  assert.deepEqual([...usedComponents([{ ...screen, components: { card: { type: "@component/alone" } } }], library)], ["alone"]);
  assert.deepEqual([...usedComponents([], library)], []);
  // まだ 1 度も出していないものは、中で使うものも数える。どこにも無い名前は、ほかの検査が知らせる。
  assert.deepEqual(unreleasedComponents(screen, library, { card: library.card }), ["badge"]);
  assert.deepEqual(unreleasedComponents(screen, library, library), []);
  assert.deepEqual(unreleasedComponents({ body: { type: "@component/none" } }, library, {}), []);
  // 公開中の card がまだ badge を使っていなければ、画面だけ公開しても空にならない。
  assert.deepEqual(unreleasedComponents(screen, library, { card: { type: "text" } }), []);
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
  // まだ一度も公開していない画面（b）の知らせは、選んでいなければ出さない。
  assert.deepEqual(issuesForChosen(issues, [{ kind: "theme", name: null }], new Set(["a"])).filter((issue) => issue === a || issue === b), [a]);
  assert.deepEqual(issuesForChosen(issues, [{ kind: "theme", name: null }, { kind: "screen", name: "b" }], new Set()).filter((issue) => issue === a || issue === b), [b]);
  // 選んだテスト・言語の版の画面と、画面の間の食い違いは、公開したことが無くても残す。
  for (const entry of [{ kind: "tests", name: "b" }, { kind: "locale", name: "b@en" }] as const) assert.deepEqual(issuesForChosen(issues, [entry, { kind: "theme", name: null }], new Set()), issuesForChosen(issues, [entry]));
});

test("画面の間の食い違いの見分けが、公開の前の検査の実際の文と合う", () => {
  const go = { type: "button", title: "開く", onTap: [{ type: "navigate", route: "detail", onResult: [{ type: "back" }] }] };
  const screens = [{ name: "list", document: { version: 1, body: go } }, { name: "detail", document: { version: 1, body: { type: "text", text: "${env.route.id}" } } }] as never;
  const found = checkRelease(screens, { version: 1, tabs: [{ route: "list", title: "一覧" }] } as never);
  const shown = issuesForChosen(found, [{ kind: "screen", name: "none" }]);
  assert.deepEqual([...new Set(shown.map((i) => `${i.screen} ${i.kind}`))].sort(), ["detail route", "list result"]);
});

test("公開し終えたら、何が出たかを名前で言う。3 つからは残りの数にまとめる", () => {
  assert.equal(publishedText([]), "公開しました");
  assert.equal(publishedText(["画面「夏 🌻」"]), "画面「夏 🌻」を公開しました。アプリに出ています");
  assert.equal(publishedText(["a", "b"]), "a、bを公開しました。アプリに出ています");
  assert.equal(publishedText(["a", "b", "c"]), "a、b ほか 1 件を公開しました。アプリに出ています");
});

test("戻す前に、アプリから消えるものを名前で言う。消えるものが無ければ言わない", () => {
  const release = (kind: HostingRelease["kind"], hash: string | null, previousHash: string | null): HostingRelease => ({ id: "1", kind, note: "", actor: "a", at: "", revertedBy: null, reverts: null, entries: [{ kind: "screen", name: "夏", hash, previousHash }] });
  const nameOf = (entry: { name: string | null }) => `画面「${entry.name}」`;
  assert.equal(rollbackText(release("publish", "b", null), nameOf), "この公開の前の見た目に戻します。画面「夏」は、アプリから消えます。エディタの下書きは変わりません。");
  assert.equal(rollbackText(release("publish", "b", "a"), nameOf), "この公開の前の見た目に戻します。エディタの下書きは変わりません。");
  assert.equal(rollbackText(release("rollback", "b", null), nameOf), "戻す前の見た目に、もう一度します。画面「夏」は、アプリから消えます。エディタの下書きは変わりません。");
  const one = release("publish", "b", null);
  assert.equal(rollbackText({ ...one, entries: [...one.entries, { kind: "screen", name: "冬", hash: "c", previousHash: null }] }, nameOf), "この公開の前の見た目に戻します。画面「夏」、画面「冬」は、アプリから消えます。エディタの下書きは変わりません。");
  assert.match(rollbackText({ ...one, entries: [{ kind: "components", name: "shop", hash: "c", previousHash: "b" }] }, nameOf), /ほかの画面があれば、その所が空になります/);
  assert.equal(rollbackText(release("rollback", null, "a"), nameOf), "戻す前の見た目に、もう一度します。エディタの下書きは変わりません。");
});

test("選んである札（画面と、その言語の版）を先に並べ、ほかの順は変えない", () => {
  const of = (name: string) => ({ kind: "screen" as const, name, hash: "h", publishedHash: null, updatedAt: "" });
  const all = ["a", "b", "c", "d"].map(of);
  assert.deepEqual(chosenFirst(all, new Set([entryKey(of("b")), entryKey(of("d"))])).map((c) => c.name), ["b", "d", "a", "c"]);
  assert.deepEqual(chosenFirst(all, new Set()), all);
});

test("公開の候補の画面は、最後に変えたものから並べる", () => {
  const at = (name: string, updatedAt: string): HostingScreen => ({ name, draftHash: "d", publishedHash: null, updatedAt });
  const screens = [at("a", "2026-12-20T00:00:00.000Z"), at("c", "2026-12-23T00:00:00.000Z"), at("b", "2026-12-23T00:00:00.000Z")];
  assert.deepEqual(releaseCandidates(screens, null, []).map((c) => c.name), ["b", "c", "a"]);
  // 公開・戻すで付いた日時は、直した日時として扱わない。
  const after = releaseCandidates([...screens, at("d", "2026-12-24T00:00:00.000Z")], null, [], [], [], [], [], [{ at: "2026-12-24T00:00:00.000Z" }]);
  assert.deepEqual(after.map((c) => [c.name, c.updatedAt.slice(0, 10)]), [["b", "2026-12-23"], ["c", "2026-12-23"], ["a", "2026-12-20"], ["d", ""]]);
});

test("changedText: 最後に変えた日時を店の時間で短く言う", () => {
  const now = new Date("2026-01-01T01:00:00Z"); // 日本では 1/1 10:00
  const text = (at: string) => changedText(at, now, "Asia/Tokyo");
  assert.equal(text("2025-12-31T15:00:00Z"), "今日 0:00");
  assert.equal(text("2025-12-31T14:59:00Z"), "昨日 23:59");
  assert.equal(text("2025-12-30T14:59:00Z"), "2025年12月30日");
  assert.equal(changedText("2026-03-02T00:00:00Z", new Date("2026-03-09T00:00:00Z"), "Asia/Tokyo"), "3月2日");
  assert.equal(text(""), null);
});

test("戻した後は、前の版があるときだけ「変更を破棄」を案内する", () => {
  const release = (kind: string, previousHash: string | null) => ({ kind, entries: [{ kind: "screen", name: "home", hash: "b", previousHash }] }) as unknown as Parameters<typeof rolledBackText>[0];
  assert.match(rolledBackText(release("release", "a")), /「変更を破棄」/);
  assert.doesNotMatch(rolledBackText(release("release", null)), /変更を破棄/);
  assert.equal(rolledBackText(release("rollback", "a")), "戻したのを取り消しました");
});
