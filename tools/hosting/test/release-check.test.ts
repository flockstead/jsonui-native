import assert from "node:assert/strict";
import { test } from "node:test";
import { ensureReleaseCheck, RELEASE_CHECK_NOTE, RELEASE_CHECK_SCREEN } from "../src/release-check.ts";
import { D1HttpDatabase } from "../src/d1-http.ts";
import { Store } from "../src/store.ts";
import { fakeD1Api } from "./fake-d1-api.ts";
import { createTestDatabase } from "./sqlite-d1.ts";

// デプロイが本物の D1 で 1 回だけ通す、まとめて公開と戻すの確かめ（#719）。

function setup() {
  const store = new Store(createTestDatabase());
  let seed = 0;
  let clock = Date.UTC(2026, 11, 6, 7, 0, 0);
  const options = { now: () => new Date((clock += 1000)).toISOString(), newId: () => `check-id-${++seed}` };
  return { store, options };
}

test("公開して戻し、画面を消して、リリースの記録だけを残す。2 回目は何もしない", async () => {
  const { store, options } = setup();
  const first = await ensureReleaseCheck(store, options);
  assert.equal(first.ok, true, first.lines.join("\n"));
  assert.equal(first.lines.length, 4);
  assert.equal(await store.getScreen(RELEASE_CHECK_SCREEN), null);
  const releases = await store.releases.list();
  assert.deepEqual(
    releases.map((r) => [r.kind, r.note, r.entries.map((e) => [e.name, e.hash === null, e.previousHash === null])]),
    [
      ["rollback", RELEASE_CHECK_NOTE, [[RELEASE_CHECK_SCREEN, true, false]]],
      ["publish", RELEASE_CHECK_NOTE, [[RELEASE_CHECK_SCREEN, false, true]]],
    ],
  );
  assert.equal(releases[1]?.revertedBy, releases[0]?.id);
  assert.deepEqual(await ensureReleaseCheck(store, options), { ok: true, lines: [] });
  assert.equal((await store.releases.list()).length, 2);
});

test("途中で止まっても続きから進む（公開だけ済んでいれば戻して消す）", async () => {
  const { store, options } = setup();
  await ensureReleaseCheck(store, options);
  // 戻す前で止まった形を作る：戻しの記録を消し、公開中に戻す。
  const db = (store as unknown as { db: { prepare(q: string): { run(): Promise<unknown> } } }).db;
  const [rollback, publish] = await store.releases.list();
  await db.prepare(`UPDATE releases SET reverted_by = NULL WHERE id = '${publish?.id}'`).run();
  await db.prepare(`DELETE FROM release_entries WHERE release_id = '${rollback?.id}'`).run();
  await db.prepare(`DELETE FROM releases WHERE id = '${rollback?.id}'`).run();
  const hash = publish?.entries[0]?.hash ?? "";
  await db.prepare(`INSERT INTO screens (name, draft_hash, published_hash, updated_at) VALUES ('${RELEASE_CHECK_SCREEN}', '${hash}', '${hash}', 't')`).run();

  const resumed = await ensureReleaseCheck(store, options);
  assert.equal(resumed.ok, true, resumed.lines.join("\n"));
  assert.match(resumed.lines.join("\n"), /戻した/);
  assert.doesNotMatch(resumed.lines.join("\n"), /まとめて公開した/);
  assert.equal(await store.getScreen(RELEASE_CHECK_SCREEN), null);
});

test("記録が無いのに確かめの画面が公開中なら、何もせず失敗にする", async () => {
  const { store, options } = setup();
  const db = (store as unknown as { db: { prepare(q: string): { run(): Promise<unknown> } } }).db;
  const hash = "c".repeat(64);
  await db.prepare(`INSERT INTO blobs (hash, body, version, size, created_at) VALUES ('${hash}', '{}', 1, 2, 't')`).run();
  await db.prepare(`INSERT INTO screens (name, draft_hash, published_hash, updated_at) VALUES ('${RELEASE_CHECK_SCREEN}', '${hash}', '${hash}', 't')`).run();
  const result = await ensureReleaseCheck(store, options);
  assert.equal(result.ok, false);
  assert.equal((await store.releases.list()).length, 0);
});

test("D1 の Cloudflare の API 越し（数を文字列で送る）でも、まとめて公開と戻すが通る（デプロイの確かめはこの道）", async () => {
  const store = new Store(new D1HttpDatabase({ accountId: "acc123", databaseId: "db-1", token: "secret-token", fetch: fakeD1Api() }));
  let seed = 0;
  let clock = Date.UTC(2026, 11, 6, 7, 0, 0);
  const result = await ensureReleaseCheck(store, { now: () => new Date((clock += 1000)).toISOString(), newId: () => `http-id-${++seed}` });
  assert.equal(result.ok, true, result.lines.join("\n"));
  assert.equal((await store.releases.list()).length, 2);
  assert.equal(await store.getScreen(RELEASE_CHECK_SCREEN), null);
});
