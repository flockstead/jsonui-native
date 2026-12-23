import assert from "node:assert/strict";
import { test } from "node:test";
import { META, META_GET, META_SAVE, readMetaReply, type EmbedConfig } from "../src/embed.ts";
import type { EmbedChannel } from "../src/embed-channel.ts";
import { embedOrganizeSource } from "../src/organize-source.ts";
import { componentUsage } from "../src/organize.ts";

const config: EmbedConfig = { parentOrigin: "https://shop.example.com", look: "admin", hosting: false, pick: new Set(), roles: { keep: new Set() } };
const meta = { tags: ["冬"], startsAt: null, endsAt: "2026-12-31T14:59:59.000Z", archivedAt: null };

/** 親の代わり。送られた知らせを覚え、answer で答える。 */
function fakeParent() {
  const sent: Array<Record<string, unknown>> = [];
  const handlers = new Set<(origin: string, data: unknown) => void>();
  const channel: EmbedChannel = {
    post: (message) => sent.push(message as Record<string, unknown>),
    listen: (handler) => {
      handlers.add(handler);
      return () => handlers.delete(handler);
    },
  };
  const answer = (data: unknown, origin = config.parentOrigin) => {
    for (const handler of [...handlers]) handler(origin, data);
  };
  return { sent, channel, answer, listening: () => handlers.size };
}

test("読む：meta-get を送り、同じ id の答えだけを使う", async () => {
  const parent = fakeParent();
  const source = embedOrganizeSource(config, parent.channel);
  const pending = source.meta();
  assert.deepEqual(parent.sent, [{ type: META_GET, id: 1 }]);
  parent.answer({ type: META, id: 2, ok: true, meta: {} }); // 別の頼みの答え
  parent.answer({ type: META, id: 1, ok: true, meta: { home: meta } }, "https://evil.example.com"); // 違う origin
  parent.answer({ type: META, id: 1, ok: true, meta: { home: meta, broken: { tags: "冬" } } });
  assert.deepEqual(await pending, { ok: true, value: { meta: { home: meta } } });
  assert.equal(parent.listening(), 0);
});

test("書く：meta-save に書く項目を載せ、書いた数を返す。断られたら理由", async () => {
  const parent = fakeParent();
  const source = embedOrganizeSource(config, parent.channel);
  const saving = source.saveMeta({ home: { tags: ["冬"] } });
  assert.deepEqual(parent.sent, [{ type: META_SAVE, id: 1, meta: { home: { tags: ["冬"] } } }]);
  parent.answer({ type: META, id: 1, ok: true, saved: 1 });
  assert.deepEqual(await saving, { ok: true, value: { saved: 1 } });

  const refused = source.saveMeta({ home: { archived: true } });
  parent.answer({ type: META, id: 2, ok: false, message: "書けない" });
  const result = await refused;
  assert.equal(result.ok, false);
  assert.equal(!result.ok && result.message, "書けない");
});

test("答えない親は時間切れで失敗。答えに中身が無いのも失敗", async () => {
  const parent = fakeParent();
  const source = embedOrganizeSource(config, parent.channel, 20);
  const result = await source.meta();
  assert.equal(result.ok, false);
  assert.equal(parent.listening(), 0);

  const empty = source.meta();
  parent.answer({ type: META, id: 2, ok: true });
  assert.equal((await empty).ok, false);
});

test("画面の一覧・部品の束は埋め込みでは空", async () => {
  const source = embedOrganizeSource(config, fakeParent().channel);
  assert.deepEqual(await source.list(), { ok: true, value: { screens: [] } });
  assert.deepEqual(await source.listComponentLibraries(), { ok: true, value: { components: [] } });
});

test("答えの読み方：形の合わないものは捨て、書いた数は 0 以上の整数だけ", () => {
  assert.equal(readMetaReply(config, config.parentOrigin, { type: "jsonui-editor:set", id: 1, ok: true }), null);
  assert.equal(readMetaReply(config, config.parentOrigin, { type: META, id: "1", ok: true }), null);
  assert.deepEqual(readMetaReply(config, config.parentOrigin, { type: META, id: 1, ok: true, saved: -1 }), { id: 1, ok: true });
  assert.deepEqual(readMetaReply(config, config.parentOrigin, { type: META, id: 1, ok: true, saved: 1.5 }), { id: 1, ok: true });
  assert.deepEqual(readMetaReply(config, config.parentOrigin, { type: META, id: 1 }), { id: 1, ok: false, message: "親が断った" });
});

test("コンポーネントの使われ方：画面の木とコンポーネントの中の使い方を数え、使われていないものは空", () => {
  const home = {
    root: { type: "column", children: [{ type: "@component/storeHeader" }, { type: "@component/productShelf" }] },
    components: {
      storeHeader: { body: { type: "row", children: [{ type: "@component/searchBar" }] } },
      productShelf: { body: { type: "text" } },
      searchBar: { body: { type: "textField" } },
    },
  };
  const product = { root: { type: "@component/productShelf" }, components: { productShelf: { body: { type: "text" } } } };
  const plain = { root: { type: "text", text: "@component/x を書いた文字" } };
  assert.deepEqual(
    componentUsage(
      [
        ["product", product],
        ["home", home],
        ["plain", plain],
      ],
      ["infoNote", "productShelf"],
    ),
    [
      { name: "infoNote", screens: [] },
      { name: "productShelf", screens: ["home", "product"] },
      { name: "searchBar", screens: ["home"] },
      { name: "storeHeader", screens: ["home"] },
    ],
  );
  assert.deepEqual(componentUsage([]), []);
});
