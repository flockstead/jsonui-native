import assert from "node:assert/strict";
import { test } from "node:test";
import { checkDocument } from "../src/document.ts";
import { Store } from "../src/store.ts";
import { createTestDatabase } from "./sqlite-d1.ts";

// 1 つの D1 で別々のアプリ（店ごとなど）の札を持つ（#1642）。アプリごとの Store は互いの札・トークン・整理の情報を見ない。

const NOW = "2026-12-18T00:00:00.000Z";

async function blob(label: string) {
  const checked = await checkDocument(JSON.stringify({ version: 1, body: { type: "text", text: label } }));
  assert.ok(checked.ok);
  return { hash: checked.hash, body: checked.body, version: checked.version };
}

test("アプリごとの Store は、同じ名前の画面・公開・プレビューのトークン・整理の情報を分けて持つ", async () => {
  const db = createTestDatabase();
  const a = new Store(db, "shop-a");
  const b = new Store(db, "shop-b");
  const plain = new Store(db);
  const home = await blob("A のホーム");
  assert.equal(await a.saveDraft("home", home, "a@example.com", NOW), "ok");
  assert.equal(await a.publish("home", home.hash, "a@example.com", NOW), "ok");

  assert.deepEqual((await a.listScreens()).map((s) => s.name), ["home"]);
  assert.deepEqual(await b.listScreens(), []);
  assert.deepEqual(await plain.listScreens(), []);
  assert.equal(await b.getScreen("home"), null);
  // 公開した版の中身は、そのアプリからだけ公開済みに見える（ほかのアプリの配信から読めない）。
  assert.equal(await a.wasPublished(home.hash), true);
  assert.equal(await b.wasPublished(home.hash), false);
  // 同じ中身を別のアプリが置いても、版の中身は 1 つで、それぞれの札が指す。
  assert.equal(await b.saveDraft("home", home, "b@example.com", NOW), "ok");
  assert.equal((await b.getScreen("home"))?.draftHash, home.hash);
  assert.equal((await b.getScreen("home"))?.publishedHash, null);

  await a.addPreviewToken("tokenhash", "2026-12-19T00:00:00.000Z", "a@example.com", NOW);
  assert.equal(await a.isPreviewTokenValid("tokenhash", NOW), true);
  assert.equal(await b.isPreviewTokenValid("tokenhash", NOW), false);

  assert.deepEqual(await a.meta.save([{ name: "home", tags: ["冬"] }], "a@example.com", NOW), { ok: true, saved: 1 });
  assert.deepEqual([...(await a.meta.all()).keys()], ["home"]);
  assert.deepEqual([...(await b.meta.all()).keys()], []);
});
