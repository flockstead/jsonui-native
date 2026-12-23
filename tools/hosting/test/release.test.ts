import assert from "node:assert/strict";
import { test } from "node:test";
import { createApi } from "../src/api.ts";
import { MAX_RELEASE_ENTRIES, MAX_RELEASE_NOTE, parseReleaseInput } from "../src/release-api.ts";
import { Store } from "../src/store.ts";
import { createTestDatabase } from "./sqlite-d1.ts";

// リリース（#719）：いくつかの札（画面・テーマ・アプリの骨格）をまとめて公開し、まとめて戻す。

const ORIGIN = "https://hosting.example";
const screen = (text: string) => JSON.stringify({ body: { type: "text", props: { text } } });
const theme = JSON.stringify({ appearance: "light", colors: { brand: "#6B4A2F" } });
const app = JSON.stringify({ version: 1, initialTab: "home", tabs: [{ id: "home", label: "ホーム", icon: "house", route: "home" }] });
const HASH_A = "a".repeat(64);

function setup() {
  const db = createTestDatabase();
  let seed = 0;
  let now = Date.UTC(2026, 11, 6, 0, 0, 0);
  const api = createApi({
    store: new Store(db),
    authenticate: async () => ({ ok: true, email: "me@example.com" }),
    now: () => (now += 1000),
    randomBytes: (length) => new Uint8Array(length).fill(++seed),
  });
  return (method: string, path: string, body?: unknown) =>
    api(new Request(`${ORIGIN}${path}`, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body) }));
}

type Call = ReturnType<typeof setup>;

async function draft(call: Call, path: string, text: string): Promise<string> {
  const response = await call("PUT", `${path}/draft`, text);
  assert.equal(response.status, 200, await response.clone().text());
  return ((await response.json()) as { draftHash: string }).draftHash;
}

async function publishOne(call: Call, path: string, hash: string): Promise<void> {
  assert.equal((await call("POST", `${path}/publish`, { hash })).status, 200);
}

async function served(call: Call, path: string): Promise<string | number> {
  const response = await call("GET", path);
  if (response.status !== 200) return response.status;
  const value = (await response.json()) as { body?: { props: { text: string } } };
  return value.body?.props.text ?? "ok";
}

interface ReleaseBody {
  release: { id: string; kind: string; note: string; reverts: string | null; revertedBy: string | null; entries: Array<{ kind: string; name: string | null; hash: string | null; previousHash: string | null }> };
}

test("画面 2 つ・テーマ・骨格をまとめて公開し、まとめて戻す（前に公開していなかった札は公開をやめる）", async () => {
  const call = setup();
  const home1 = await draft(call, "/v1/admin/screens/home", screen("ホーム 1"));
  await publishOne(call, "/v1/admin/screens/home", home1);
  const home2 = await draft(call, "/v1/admin/screens/home", screen("ホーム 2"));
  const detail = await draft(call, "/v1/admin/screens/detail", screen("詳細"));
  const themeHash = await draft(call, "/v1/admin/theme", theme);
  const appHash = await draft(call, "/v1/admin/apps/shop", app);

  const created = await call("POST", "/v1/admin/releases", {
    note: "ホームと詳細を一緒に",
    entries: [{ kind: "screen", name: "home", hash: home2 }, { kind: "screen", name: "detail", hash: detail }, { kind: "theme", hash: themeHash }, { kind: "app", name: "shop", hash: appHash }],
  });
  assert.equal(created.status, 201, await created.clone().text());
  const { release } = (await created.json()) as ReleaseBody;
  assert.equal(release.kind, "publish");
  assert.equal(release.note, "ホームと詳細を一緒に");
  assert.deepEqual(release.entries.find((e) => e.name === "home"), { kind: "screen", name: "home", hash: home2, previousHash: home1 });
  assert.deepEqual(release.entries.find((e) => e.kind === "theme"), { kind: "theme", name: null, hash: themeHash, previousHash: null });
  assert.equal(await served(call, "/v1/screens/home"), "ホーム 2");
  assert.equal(await served(call, "/v1/screens/detail"), "詳細");
  assert.equal(await served(call, "/v1/theme"), "ok");
  assert.equal(await served(call, "/v1/apps/shop"), "ok");
  // 画面ごとの履歴にも公開が残る（画面ごとの巻き戻しの行き先になる）。
  const history = ((await (await call("GET", "/v1/admin/screens/home")).json()) as { history: Array<{ kind: string; hash: string }> }).history;
  assert.deepEqual(history[0], { ...history[0], kind: "publish", hash: home2 });

  const list = (await (await call("GET", "/v1/admin/releases")).json()) as { releases: Array<{ id: string }> };
  assert.deepEqual(list.releases.map((r) => r.id), [release.id]);
  assert.equal((await call("GET", `/v1/admin/releases/${release.id}`)).status, 200);

  const reverted = await call("POST", `/v1/admin/releases/${release.id}/rollback`, { note: "戻す" });
  assert.equal(reverted.status, 201, await reverted.clone().text());
  const back = ((await reverted.json()) as ReleaseBody).release;
  assert.equal(back.kind, "rollback");
  assert.equal(back.reverts, release.id);
  assert.equal(await served(call, "/v1/screens/home"), "ホーム 1");
  assert.equal(await served(call, "/v1/screens/detail"), 404);
  assert.equal(await served(call, "/v1/theme"), 404);
  assert.equal(await served(call, "/v1/apps/shop"), 404);
  const manifest = (await (await call("GET", "/v1/manifest")).json()) as Record<string, unknown>;
  assert.deepEqual(Object.keys(manifest.screens as object), ["home"]);
  assert.equal(manifest.theme, undefined);
  // 下書きは残る（公開をやめただけ）。
  assert.equal((await call("GET", "/v1/admin/screens/detail")).status, 200);
  assert.equal(((await (await call("GET", `/v1/admin/releases/${release.id}`)).json()) as ReleaseBody).release.revertedBy, back.id);

  // 同じリリースを 2 回は戻せない。
  const again = await call("POST", `/v1/admin/releases/${release.id}/rollback`, {});
  assert.equal(again.status, 409);
  assert.equal(((await again.json()) as { error: string }).error, "alreadyReverted");
});

test("1 つでも下書きが変わっていれば（無い札も）、何も公開しない", async () => {
  const call = setup();
  const home = await draft(call, "/v1/admin/screens/home", screen("ホーム"));
  const old = await draft(call, "/v1/admin/screens/detail", screen("詳細 1"));
  await draft(call, "/v1/admin/screens/detail", screen("詳細 2"));
  const response = await call("POST", "/v1/admin/releases", {
    entries: [{ kind: "screen", name: "home", hash: home }, { kind: "screen", name: "detail", hash: old }, { kind: "screen", name: "missing", hash: HASH_A }],
  });
  assert.equal(response.status, 409);
  const body = (await response.json()) as { conflicts: Array<{ kind: string; name: string }> };
  assert.deepEqual(body.conflicts, [{ kind: "screen", name: "detail" }, { kind: "screen", name: "missing" }]);
  assert.equal(await served(call, "/v1/screens/home"), 404);
  assert.deepEqual(((await (await call("GET", "/v1/admin/releases")).json()) as { releases: unknown[] }).releases, []);
});

test("試す版（#223）をリリースに入れると全員に広がって試す版は止まる。戻すと前の版に戻り、試す版は戻らない", async () => {
  const call = setup();
  const v1 = await draft(call, "/v1/admin/screens/home", screen("1"));
  await publishOne(call, "/v1/admin/screens/home", v1);
  const v2 = await draft(call, "/v1/admin/screens/home", screen("2"));
  assert.equal((await call("PUT", "/v1/admin/screens/home/rollout", { hash: v2, percent: 10 })).status, 200);
  // 試す版のまま下書きを進めても、試す版のハッシュで入れられる。
  await draft(call, "/v1/admin/screens/home", screen("3"));
  const created = await call("POST", "/v1/admin/releases", { entries: [{ kind: "screen", name: "home", hash: v2 }] });
  assert.equal(created.status, 201, await created.clone().text());
  const { release } = (await created.json()) as ReleaseBody;
  assert.equal(await served(call, "/v1/screens/home"), "2");
  assert.equal(((await (await call("GET", "/v1/admin/screens/home")).json()) as { rollout: unknown }).rollout, null);

  assert.equal((await call("PUT", "/v1/admin/screens/home/rollout", { hash: (await draft(call, "/v1/admin/screens/home", screen("4"))), percent: 10 })).status, 200);
  assert.equal((await call("POST", `/v1/admin/releases/${release.id}/rollback`, {})).status, 201);
  assert.equal(await served(call, "/v1/screens/home"), "1");
  assert.equal(((await (await call("GET", "/v1/admin/screens/home")).json()) as { rollout: unknown }).rollout, null);
});

test("リリースの後に公開し直した・消した札があれば、何も戻さない", async () => {
  const call = setup();
  const a1 = await draft(call, "/v1/admin/screens/a", screen("a1"));
  const b1 = await draft(call, "/v1/admin/screens/b", screen("b1"));
  const { release } = (await (await call("POST", "/v1/admin/releases", { entries: [{ kind: "screen", name: "a", hash: a1 }, { kind: "screen", name: "b", hash: b1 }] })).json()) as ReleaseBody;
  const b2 = await draft(call, "/v1/admin/screens/b", screen("b2"));
  await publishOne(call, "/v1/admin/screens/b", b2);
  const response = await call("POST", `/v1/admin/releases/${release.id}/rollback`, {});
  assert.equal(response.status, 409);
  assert.deepEqual(((await response.json()) as { conflicts: unknown }).conflicts, [{ kind: "screen", name: "b" }]);
  assert.equal(await served(call, "/v1/screens/a"), "a1");
  assert.equal(await served(call, "/v1/screens/b"), "b2");
  assert.equal(((await (await call("GET", `/v1/admin/releases/${release.id}`)).json()) as ReleaseBody).release.revertedBy, null);

  // 消した札も動いたとみなす。
  assert.equal((await call("DELETE", "/v1/admin/screens/a", { hash: a1 })).status, 200);
  const deleted = await call("POST", `/v1/admin/releases/${release.id}/rollback`, {});
  assert.equal(deleted.status, 409);
  assert.deepEqual(((await deleted.json()) as { conflicts: unknown }).conflicts, [{ kind: "screen", name: "a" }, { kind: "screen", name: "b" }]);
});

test("公開中と同じ札は、何も変えずにリリースに入る（戻しても同じ版のまま）", async () => {
  const call = setup();
  const a = await draft(call, "/v1/admin/screens/a", screen("a"));
  await publishOne(call, "/v1/admin/screens/a", a);
  const b = await draft(call, "/v1/admin/screens/b", screen("b"));
  const { release } = (await (await call("POST", "/v1/admin/releases", { entries: [{ kind: "screen", name: "a", hash: a }, { kind: "screen", name: "b", hash: b }] })).json()) as ReleaseBody;
  assert.deepEqual(release.entries[0], { kind: "screen", name: "a", hash: a, previousHash: a });
  assert.equal((await call("POST", `/v1/admin/releases/${release.id}/rollback`, {})).status, 201);
  assert.equal(await served(call, "/v1/screens/a"), "a");
  assert.equal(await served(call, "/v1/screens/b"), 404);
});

test("本文の検査：札の数の上限・同じ札・種類・名前・メモの長さ（コードポイントで数える）", async () => {
  const entry = (i: number) => ({ kind: "screen", name: `s${i}`, hash: HASH_A });
  assert.equal(parseReleaseInput(null).ok, false);
  assert.equal(parseReleaseInput({ entries: [] }).ok, false);
  assert.equal(parseReleaseInput({ entries: Array.from({ length: MAX_RELEASE_ENTRIES }, (_, i) => entry(i)) }).ok, true);
  assert.equal(parseReleaseInput({ entries: Array.from({ length: MAX_RELEASE_ENTRIES + 1 }, (_, i) => entry(i)) }).ok, false);
  assert.equal(parseReleaseInput({ entries: [entry(1), entry(1)] }).ok, false);
  assert.equal(parseReleaseInput({ entries: [{ kind: "theme", hash: HASH_A }, { kind: "theme", hash: HASH_A }] }).ok, false);
  assert.equal(parseReleaseInput({ entries: [{ kind: "theme", name: "x", hash: HASH_A }] }).ok, false);
  assert.equal(parseReleaseInput({ entries: [{ kind: "page", name: "x", hash: HASH_A }] }).ok, false);
  assert.equal(parseReleaseInput({ entries: [{ kind: "screen", name: "_theme", hash: HASH_A }] }).ok, false);
  assert.equal(parseReleaseInput({ entries: [{ kind: "screen", name: "x", hash: "A".repeat(64) }] }).ok, false);
  // 同じ名前でも、画面とアプリは別の札。
  assert.equal(parseReleaseInput({ entries: [{ kind: "screen", name: "x", hash: HASH_A }, { kind: "app", name: "x", hash: HASH_A }] }).ok, true);
  // メモは 500 コードポイントまで（絵文字・結合文字・異体字セレクタを含む）。
  const emoji = "❤️"; // U+2764 U+FE0F の 2 コードポイント
  const kana = "が"; // 結合文字の 2 コードポイント
  const note500 = `${emoji.repeat(100)}${kana.repeat(100)}${"🍣".repeat(100)}`;
  assert.equal([...note500].length, MAX_RELEASE_NOTE);
  assert.equal(parseReleaseInput({ note: note500, entries: [entry(1)] }).ok, true);
  assert.equal(parseReleaseInput({ note: `${note500}あ`, entries: [entry(1)] }).ok, false);
  assert.equal(parseReleaseInput({ note: 1, entries: [entry(1)] }).ok, false);

  const call = setup();
  assert.equal((await call("POST", "/v1/admin/releases", "[]")).status, 400);
  assert.equal((await call("GET", "/v1/admin/releases/nope")).status, 404);
  assert.equal((await call("GET", "/v1/admin/releases/AAAAAAAAAAAAAAAA")).status, 404);
  assert.equal((await call("POST", "/v1/admin/releases/AAAAAAAAAAAAAAAA/rollback", {})).status, 404);
  assert.equal((await call("DELETE", "/v1/admin/releases")).status, 405);
});
