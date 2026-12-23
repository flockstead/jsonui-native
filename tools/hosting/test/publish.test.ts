import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { D1HttpDatabase, type Fetch } from "../src/d1-http.ts";
import { checkDocument } from "../src/document.ts";
import { collectSamples, formatReports, isFailure, planEntry, publishSamples, type SampleEntry } from "../src/publish.ts";
import { Store, type Screen } from "../src/store.ts";
import { fakeD1Api } from "./fake-d1-api.ts";
import { createTestDatabase } from "./sqlite-d1.ts";

// リポジトリの見本を配信に公開する手順（main で Workers Builds が動かす）。

const NOW = () => "2026-11-25T00:00:00.000Z";
const screenText = (label: string) => JSON.stringify({ version: 1, body: { type: "text", text: label } });
const screen = (name: string, label: string): SampleEntry => ({ kind: "screen", name, source: `demo/${name}.json`, text: screenText(label) });

async function hashOf(text: string): Promise<string> {
  const checked = await checkDocument(text);
  assert.ok(checked.ok);
  return checked.hash;
}

function row(draftHash: string | null, publishedHash: string | null): Screen {
  return { name: "x", draftHash, publishedHash, updatedAt: "" };
}

test("planEntry は中身のハッシュで、何をするかを決める", () => {
  const r = "repo";
  assert.equal(planEntry(null, r), "create");
  assert.equal(planEntry(row(r, r), r), "unchanged");
  // リポジトリは公開中から変わっていない。エディタの下書きには触らない。
  assert.equal(planEntry(row("editor", r), r), "keepDraft");
  assert.equal(planEntry(row(r, "old"), r), "publishDraft");
  assert.equal(planEntry(row(r, null), r), "publishDraft");
  assert.equal(planEntry(row("old", "old"), r), "update");
  assert.equal(planEntry(row(null, "old"), r), "update");
  // 公開中から変わり、エディタの公開していない下書きもある。リポジトリが正。
  assert.equal(planEntry(row("editor", "old"), r), "overwriteDraft");
  assert.equal(planEntry(row("editor", null), r), "overwriteDraft");
});

test("collectSamples は置き場の形から種類と名前を決め、画面・テーマ・骨格の順に並べる", () => {
  const { entries, problems } = collectSamples([
    { path: "shop.app.json", text: "{}" },
    { path: "shop.theme.json", text: "{}" },
    { path: "README.md", text: "" },
    { path: "shop/shop-home.json", text: "{}" },
    { path: "shop/notes.txt", text: "" },
    { path: "shop/deep/x.json", text: "{}" },
  ]);
  assert.deepEqual(problems, []);
  assert.deepEqual(
    entries.map((e) => [e.kind, e.name]),
    [
      ["screen", "shop-home"],
      ["theme", "theme"],
      ["app", "shop"],
    ],
  );
});

test("collectSamples はテーマが 2 つ・同じ画面名・使えない名前を問題にする", () => {
  const { entries, problems } = collectSamples([
    { path: "a.theme.json", text: "{}" },
    { path: "b.theme.json", text: "{}" },
    { path: "a/same.json", text: "{}" },
    { path: "b/same.json", text: "{}" },
    { path: "a/-bad.json", text: "{}" },
    { path: "a/日本語.json", text: "{}" },
  ]);
  assert.equal(entries.length, 2);
  assert.equal(problems.length, 4);
});

test("リポジトリの見本はどれも collectSamples で読め、配信の検査を通る", async () => {
  const dir = join(import.meta.dirname, "../../editor/samples");
  const files: Array<{ path: string; text: string }> = [];
  for (const item of readdirSync(dir, { withFileTypes: true })) {
    if (item.isFile()) files.push({ path: item.name, text: readFileSync(join(dir, item.name), "utf8") });
    else if (item.isDirectory()) {
      for (const child of readdirSync(join(dir, item.name))) files.push({ path: `${item.name}/${child}`, text: readFileSync(join(dir, item.name, child), "utf8") });
    }
  }
  const testsDir = join(import.meta.dirname, "../../editor/screen-tests");
  const tests: Array<{ path: string; text: string }> = [];
  for (const app of readdirSync(testsDir, { withFileTypes: true })) {
    if (!app.isDirectory()) continue;
    for (const child of readdirSync(join(testsDir, app.name))) tests.push({ path: `${app.name}/${child}`, text: readFileSync(join(testsDir, app.name, child), "utf8") });
  }
  // 画面の言語の版（#1626）。
  const localesDir = join(import.meta.dirname, "../../editor/screen-locales");
  const locales: Array<{ path: string; text: string }> = [];
  for (const app of existsSync(localesDir) ? readdirSync(localesDir, { withFileTypes: true }) : []) {
    if (!app.isDirectory()) continue;
    for (const child of readdirSync(join(localesDir, app.name))) locales.push({ path: `${app.name}/${child}`, text: readFileSync(join(localesDir, app.name, child), "utf8") });
  }
  const { entries, problems } = collectSamples(files, tests, locales);
  assert.deepEqual(problems, []);
  assert.ok(entries.some((e) => e.kind === "theme"));
  // 画面のテスト（#1172）も全部、画面の後に並び、検査を通る
  assert.equal(entries.filter((e) => e.kind === "tests").length, tests.filter((t) => t.path.endsWith(".json")).length);
  const kinds = entries.map((e) => e.kind);
  assert.ok(kinds.indexOf("tests") > kinds.lastIndexOf("screen"));
  assert.ok(entries.some((e) => e.kind === "app" && e.name === "catalog"));
  const store = new Store(createTestDatabase());
  const reports = await publishSamples(store, entries, { actor: "repo", now: NOW, dryRun: true });
  assert.deepEqual(reports.filter(isFailure), []);
});

test("初回は公開し、2 回目は何もしない", async () => {
  const store = new Store(createTestDatabase());
  const entries = [screen("a", "一"), { kind: "theme" as const, name: "theme", source: "t.theme.json", text: JSON.stringify({ colors: { brand: "#336699" } }) }];
  const first = await publishSamples(store, entries, { actor: "repo", now: NOW });
  assert.deepEqual(first.map((r) => r.result), ["create", "create"]);
  const a = await store.getScreen("a");
  assert.equal(a?.publishedHash, await hashOf(screenText("一")));
  assert.equal((await store.getScreen("_theme"))?.publishedHash, first[1]?.hash);
  const second = await publishSamples(store, entries, { actor: "repo", now: NOW });
  assert.deepEqual(second.map((r) => r.result), ["unchanged", "unchanged"]);
  // 履歴は 1 回分（下書き・公開）だけ。
  assert.deepEqual((await store.history("a")).map((e) => [e.kind, e.actor]), [
    ["publish", "repo"],
    ["draft", "repo"],
  ]);
});

test("リポジトリが変わっていなければ、エディタの下書きは残す", async () => {
  const store = new Store(createTestDatabase());
  await publishSamples(store, [screen("a", "一")], { actor: "repo", now: NOW });
  const edited = await checkDocument(screenText("エディタで直した"));
  assert.ok(edited.ok);
  assert.equal(await store.saveDraft("a", edited, "me@example.com", NOW()), "ok");
  const [report] = await publishSamples(store, [screen("a", "一")], { actor: "repo", now: NOW });
  assert.equal(report?.result, "keepDraft");
  assert.equal(report?.draftHash, edited.hash);
  assert.equal((await store.getScreen("a"))?.draftHash, edited.hash);
});

test("リポジトリが変わったら、エディタの下書きを上書きして公開する（上書きした下書きは履歴と中身に残る）", async () => {
  const store = new Store(createTestDatabase());
  await publishSamples(store, [screen("a", "一")], { actor: "repo", now: NOW });
  const edited = await checkDocument(screenText("エディタで直した"));
  assert.ok(edited.ok);
  await store.saveDraft("a", edited, "me@example.com", NOW());
  const [report] = await publishSamples(store, [screen("a", "二")], { actor: "repo", now: NOW });
  assert.equal(report?.result, "overwriteDraft");
  assert.equal(report?.draftHash, edited.hash);
  const after = await store.getScreen("a");
  assert.equal(after?.publishedHash, await hashOf(screenText("二")));
  assert.equal(after?.draftHash, after?.publishedHash);
  assert.ok((await store.history("a")).some((e) => e.kind === "draft" && e.hash === edited.hash));
  assert.notEqual(await store.getBlob(edited.hash), null);
  assert.match(formatReports([report!]).join("\n"), /管理 API の下書きを上書き/);
});

test("検査で断った見本は飛ばし、残りは公開する", async () => {
  const store = new Store(createTestDatabase());
  const bad: SampleEntry = { kind: "screen", name: "bad", source: "demo/bad.json", text: JSON.stringify({ version: 1, body: { type: 3 } }) };
  const reports = await publishSamples(store, [bad, screen("ok", "よい")], { actor: "repo", now: NOW });
  assert.deepEqual(reports.map((r) => r.result), ["invalid", "create"]);
  assert.equal(await store.getScreen("bad"), null);
  assert.ok(isFailure(reports[0]!));
});

test("読んだ後にエディタで保存されたら、上書きせずに conflict にする", async () => {
  const db = createTestDatabase();
  const store = new Store(db);
  await publishSamples(store, [screen("a", "一")], { actor: "repo", now: NOW });
  const racing = await checkDocument(screenText("同時に保存"));
  assert.ok(racing.ok);
  // 札を読んだ直後に、エディタの保存が割り込む。
  const raced = Object.create(store) as Store;
  raced.getScreen = async (name) => {
    const current = await store.getScreen(name);
    await store.saveDraft(name, racing, "me@example.com", NOW());
    raced.getScreen = (n) => store.getScreen(n);
    return current;
  };
  const [report] = await publishSamples(raced, [screen("a", "二")], { actor: "repo", now: NOW });
  assert.equal(report?.result, "conflict");
  assert.equal((await store.getScreen("a"))?.draftHash, racing.hash);
});

test("dryRun は何も書かない", async () => {
  const store = new Store(createTestDatabase());
  const [report] = await publishSamples(store, [screen("a", "一")], { actor: "repo", now: NOW, dryRun: true });
  assert.equal(report?.result, "create");
  assert.equal(await store.getScreen("a"), null);
});

/** Cloudflare の D1 の API の代わり。batch を 1 つのトランザクションで手元の SQLite に流す（数は文字列で届く）。 */

test("D1 の API 越しでも同じ手順で公開できる（数は文字列で送る）", async () => {
  const seen: Array<{ url: string; body: unknown }> = [];
  const store = new Store(new D1HttpDatabase({ accountId: "acc123", databaseId: "db-1", token: "secret-token", fetch: fakeD1Api(seen) }));
  const first = await publishSamples(store, [screen("a", "一")], { actor: "repo", now: NOW });
  assert.deepEqual(first.map((r) => r.result), ["create"]);
  const again = await publishSamples(store, [screen("a", "一")], { actor: "repo", now: NOW });
  assert.deepEqual(again.map((r) => r.result), ["unchanged"]);
  assert.equal((await store.getBlob(first[0]!.hash!))?.version, 1);
  assert.equal(seen[0]?.url, "https://api.cloudflare.com/client/v4/accounts/acc123/d1/database/db-1/query");
  const params = seen.flatMap((s) => (s.body as { batch: Array<{ params: unknown[] }> }).batch.flatMap((b) => b.params));
  assert.ok(params.every((p) => typeof p === "string" || p === null));
});

test("D1 の API の失敗は投げ、アカウント ID を出さない", async () => {
  const db = new D1HttpDatabase({
    accountId: "acc123",
    databaseId: "db-1",
    token: "secret-token",
    fetch: async () => Response.json({ success: false, errors: [{ message: "bad acc123" }] }, { status: 403 }),
  });
  await assert.rejects(db.prepare("SELECT 1").first(), (error: Error) => {
    assert.match(error.message, /HTTP 403/);
    assert.doesNotMatch(error.message, /acc123/);
    assert.doesNotMatch(error.message, /secret-token/);
    return true;
  });
  const short = new D1HttpDatabase({
    accountId: "a",
    databaseId: "d",
    token: "t",
    fetch: async () => Response.json({ success: true, result: [] }),
  });
  await assert.rejects(short.batch([short.prepare("SELECT 1"), short.prepare("SELECT 2")]), /結果の数が合わない/);
});

test("D1 の API の失敗は、その見本の failed になり、残りは続ける", async () => {
  let calls = 0;
  const api = fakeD1Api();
  const store = new Store(
    new D1HttpDatabase({
      accountId: "a",
      databaseId: "d",
      token: "secret-token",
      fetch: async (url, init) => (++calls === 1 ? Response.json({ success: false, errors: [] }, { status: 500 }) : api(url, init)),
    }),
  );
  const reports = await publishSamples(store, [screen("a", "一"), screen("b", "二")], { actor: "repo", now: NOW });
  assert.deepEqual(reports.map((r) => r.result), ["failed", "create"]);
});

test("まだ無い名前を読んだ後にエディタで作られたら、上書きせずに conflict にする", async () => {
  const store = new Store(createTestDatabase());
  const racing = await checkDocument(screenText("エディタで作った"));
  assert.ok(racing.ok);
  const raced = Object.create(store) as Store;
  raced.getScreen = async (name) => {
    const current = await store.getScreen(name);
    await store.saveDraft(name, racing, "me@example.com", NOW());
    raced.getScreen = (n) => store.getScreen(n);
    return current;
  };
  const [report] = await publishSamples(raced, [screen("a", "一")], { actor: "repo", now: NOW });
  assert.equal(report?.result, "conflict");
  const after = await store.getScreen("a");
  assert.equal(after?.draftHash, racing.hash);
  assert.equal(after?.publishedHash, null);
});

test("下書きがすでにリポジトリと同じなら、公開だけする", async () => {
  const store = new Store(createTestDatabase());
  const same = await checkDocument(screenText("一"));
  assert.ok(same.ok);
  await store.saveDraft("a", same, "me@example.com", NOW());
  const [report] = await publishSamples(store, [screen("a", "一")], { actor: "repo", now: NOW });
  assert.equal(report?.result, "publishDraft");
  assert.equal((await store.getScreen("a"))?.publishedHash, same.hash);
  assert.deepEqual((await store.history("a")).map((e) => e.kind), ["publish", "draft"]);
});

test("公開した後に読み直して札が違えば failed にする", async () => {
  const store = new Store(createTestDatabase());
  const broken = Object.create(store) as Store;
  broken.publish = async () => "ok";
  const [report] = await publishSamples(broken, [screen("a", "一")], { actor: "repo", now: NOW });
  assert.equal(report?.result, "failed");
});

test("画面のテストは札 _tests.<画面名> に公開し、見本に無い画面・違うフォルダは問題にする（#1172）", async () => {
  const screenText = JSON.stringify({ body: { type: "text", props: { text: "かご" } } });
  const testText = (screen: string) => JSON.stringify({ screen, tests: [{ name: "出す", steps: [] }] });
  const { entries, problems } = collectSamples(
    [
      { path: "shop/shop-cart.json", text: screenText },
      { path: "cafe/cafe-menu.json", text: screenText },
    ],
    [
      { path: "shop/shop-cart.json", text: testText("shop-cart") },
      { path: "shop/cafe-menu.json", text: testText("cafe-menu") },
      { path: "shop/shop-gone.json", text: testText("shop-gone") },
      { path: "shop/README.md", text: "メモ" },
      { path: "loose.json", text: "{}" },
    ],
  );
  assert.deepEqual(problems, ["screen-tests/shop/cafe-menu.json: 画面は cafe/ にある（同じアプリのフォルダに置く）", "screen-tests/shop/shop-gone.json: テストする画面「shop-gone」が見本に無い"]);
  assert.deepEqual(
    entries.map((e) => [e.kind, e.name]),
    [
      ["screen", "cafe-menu"],
      ["screen", "shop-cart"],
      ["tests", "shop-cart"],
    ],
  );
  const store = new Store(createTestDatabase());
  const first = await publishSamples(store, entries, { actor: "repo", now: NOW });
  assert.deepEqual(first.map((r) => r.result), ["create", "create", "create"]);
  assert.notEqual((await store.getScreen("_tests.shop-cart"))?.publishedHash ?? null, null);
  // テストの screen が札の画面名と違えば断る（管理 API と同じ検査）
  const wrong = await publishSamples(store, [{ kind: "tests", name: "shop-cart", source: "x", text: testText("cafe-menu") }], { actor: "repo", now: NOW });
  assert.equal(wrong[0]?.result, "invalid");
  const again = await publishSamples(store, entries, { actor: "repo", now: NOW });
  assert.deepEqual(again.map((r) => r.result), ["unchanged", "unchanged", "unchanged"]);
});

test("collectSamples は言語の版を画面の後に並べ、形の違う名前・無い画面を問題にする", () => {
  const screen = { path: "shop/cart.json", text: "{}" };
  const { entries, problems } = collectSamples([screen], [], [
    { path: "shop/cart@en.json", text: "{}" },
    { path: "shop/cart@en-us.json", text: "{}" },
    { path: "shop/nothing@en.json", text: "{}" },
    { path: "cafe/cart@fr.json", text: "{}" },
    { path: "shop/cart.json", text: "{}" },
  ]);
  assert.deepEqual(entries.map((e) => [e.kind, e.name]), [["screen", "cart"], ["locale", "cart@en"]]);
  assert.equal(problems.length, 4, problems.join("\n"));
  assert.match(problems.join("\n"), /en-US/);
});
