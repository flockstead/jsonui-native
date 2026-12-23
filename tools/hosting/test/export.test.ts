import assert from "node:assert/strict";
import { test } from "node:test";
import { createApi } from "../src/api.ts";
import { exportBase, exportDump, exportFiles, exportSnapshot, isExportDump } from "../src/export.ts";
import { Store } from "../src/store.ts";
import { createTestDatabase } from "./sqlite-d1.ts";

// 版の正本（D1）を Git に置くファイルに書き出す（#720）。

function setup() {
  const db = createTestDatabase();
  const store = new Store(db);
  let seed = 0;
  let now = Date.UTC(2026, 11, 6, 0, 0, 0);
  const api = createApi({ store, authenticate: async () => ({ ok: true, email: "me@example.com" }), now: () => (now += 1000), randomBytes: (n) => new Uint8Array(n).fill(++seed) });
  const call = (method: string, path: string, body?: unknown) =>
    api(new Request(`https://hosting.example${path}`, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body) }));
  return { store, call };
}

async function draft(call: ReturnType<typeof setup>["call"], path: string, text: string): Promise<string> {
  const response = await call("PUT", `${path}/draft`, text);
  assert.equal(response.status, 200, await response.clone().text());
  return ((await response.json()) as { draftHash: string }).draftHash;
}

test("札ごとに下書き・公開中を整形して書き出し、index にハッシュとリリース、board に枠の位置。名前の順で、同じ D1 から同じバイト列", async () => {
  const { store, call } = setup();
  const homeText = JSON.stringify({ body: { type: "text", props: { text: "ホーム❤️" } } });
  const home = await draft(call, "/v1/admin/screens/home", homeText);
  assert.equal((await call("POST", "/v1/admin/releases", { note: "最初", entries: [{ kind: "screen", name: "home", hash: home }] })).status, 201);
  await draft(call, "/v1/admin/screens/about", JSON.stringify({ body: { type: "text", props: { text: "下書きだけ" } } }));
  const theme = await draft(call, "/v1/admin/theme", JSON.stringify({ colors: { brand: "#123456" } }));
  await call("POST", "/v1/admin/theme/publish", { hash: theme });
  await draft(call, "/v1/admin/apps/shop", JSON.stringify({ version: 1, initialTab: "home", tabs: [{ id: "home", label: "ホーム", icon: "house", route: "home" }] }));
  await call("PUT", "/v1/admin/board/positions", { positions: { home: { x: 1, y: 2 } } });

  const files = await exportSnapshot(store);
  assert.deepEqual(files.map((f) => f.path), [
    "apps/shop.draft.json",
    "board.json",
    "index.json",
    "meta.json",
    "screens/about.draft.json",
    "screens/home.draft.json",
    "screens/home.published.json",
    "theme.draft.json",
    "theme.published.json",
  ]);
  const home2 = files.find((f) => f.path === "screens/home.published.json") ?? { text: "" };
  assert.ok(home2.text.endsWith("}\n"));
  // 整形を外すと保存した本文に戻る（下書きの API に送れば同じハッシュ）。
  assert.equal(JSON.stringify(JSON.parse(home2.text)), homeText);
  const index = JSON.parse(files.find((f) => f.path === "index.json")!.text) as { entries: Array<{ file: string; draftHash: string | null; publishedHash: string | null }>; releases: Array<{ note: string; entries: unknown[] }> };
  assert.deepEqual(index.entries.map((e) => e.file), ["apps/shop", "theme", "screens/about", "screens/home"]);
  assert.equal(index.entries.find((e) => e.file === "screens/home")?.publishedHash, home);
  // テーマは画面ごとの公開の API で出したので、リリースは 1 つ。
  assert.equal(index.releases.length, 1);
  assert.equal(index.releases[0]?.note, "最初");
  assert.deepEqual(JSON.parse(files.find((f) => f.path === "board.json")!.text), { positions: { home: { x: 1, y: 2 } } });
  assert.deepEqual(await exportSnapshot(store), files);
});

test("空の D1 でも index と board は書く。札の名前からファイルの頭", async () => {
  const { store } = setup();
  assert.deepEqual((await exportSnapshot(store)).map((f) => f.path), ["board.json", "index.json", "meta.json"]);
  assert.equal(exportBase("home"), "screens/home");
  assert.equal(exportBase("_theme"), "theme");
  assert.equal(exportBase("_app.cafe"), "apps/cafe");
});

test("Worker が返す中身（dump）は JSON を通しても同じファイルになる。リリースは 100 件を超えても読める", async () => {
  const { store, call } = setup();
  const hash = await draft(call, "/v1/admin/screens/home", JSON.stringify({ body: { type: "text", props: { text: "か\u3099" } } }));
  await call("PUT", "/v1/admin/screens/home/rollout", { hash, percent: 10 });
  // D1 の 1 つの問い合わせに渡せる値は 100 まで。リリースを 120 件にして、全部の札が読めるか見る。
  for (let i = 0; i < 120; i++) {
    const next = await draft(call, "/v1/admin/screens/home", JSON.stringify({ body: { type: "text", props: { text: `版 ${i}` } } }));
    assert.equal((await call("POST", "/v1/admin/releases", { entries: [{ kind: "screen", name: "home", hash: next }] })).status, 201);
  }
  const dump = await exportDump(store);
  assert.equal(dump.releases.length, 120);
  assert.ok(dump.releases.every((release) => Array.isArray(release.entries) && release.entries.length === 1));
  const wire: unknown = JSON.parse(JSON.stringify(dump));
  assert.ok(isExportDump(wire));
  assert.deepEqual(exportFiles(wire), await exportSnapshot(store));
});

test("受け取った dump の形を確かめる。札の名前がパスとして危ないものは断る", () => {
  const ok = { entries: [{ name: "home", draftHash: "h", publishedHash: null, updatedAt: "t" }], bodies: { h: "{}" }, rollouts: {}, releases: [], positions: {} };
  assert.equal(isExportDump(ok), true);
  for (const name of ["_app.cafe", "_components.shop", "_themes.shop", "_tests.home", "_theme", "a-b_c"]) {
    assert.equal(isExportDump({ ...ok, entries: [{ ...ok.entries[0], name }] }), true, name);
  }
  for (const name of ["../x", "a/b", "", "_app.", "_app../x", "_components.", "_components../x", "_themes.", "_themes../x", "_tests.", "_tests../x", ".git", "ホーム", "x".repeat(65)]) {
    assert.equal(isExportDump({ ...ok, entries: [{ ...ok.entries[0], name }] }), false, name);
  }
  assert.equal(isExportDump(null), false);
  assert.equal(isExportDump({ ...ok, bodies: { h: 1 } }), false);
  assert.equal(isExportDump({ ...ok, entries: {} }), false);
  // 整理の情報（#999）は、足す前の Worker が返さないので無くてもよい。あるならオブジェクト。
  assert.equal(isExportDump({ ...ok, meta: {} }), true);
  assert.equal(isExportDump({ ...ok, meta: [] }), false);
});
