// 古いライブラリのアプリに読める版を返す（#1068）。公開のときに中身ごとに要るライブラリの版（min_library）を記録し、
// X-JsonUI-Library-Version を送るアプリには、その版で読める一番新しい公開済みの版を返す。
// 今の能力表は since がどれも 0.1.0 なので、新しい版を要る中身は D1 の列を直に書いて作る。
import assert from "node:assert/strict";
import { test } from "node:test";
import { createApi } from "../src/api.ts";
import { checkComponentLibrary, checkDocument, checkTheme } from "../src/document.ts";
import { Store } from "../src/store.ts";
import { createTestDatabase } from "./sqlite-d1.ts";

const ORIGIN = "https://hosting.example";
const doc = (text: string) => JSON.stringify({ body: { type: "text", props: { text } } });

function setup() {
  const db = createTestDatabase();
  let now = Date.UTC(2026, 11, 11, 0, 0, 0);
  const api = createApi({
    store: new Store(db),
    authenticate: async (request) => {
      const user = request.headers.get("X-Test-User");
      return user ? { ok: true, email: user } : { ok: false, reason: "Access の署名が無い" };
    },
    now: () => (now += 1000),
    randomBytes: (length) => new Uint8Array(length).fill(1),
  });
  const call = (method: string, path: string, init: { body?: string; headers?: Record<string, string>; admin?: boolean } = {}) => {
    const headers: Record<string, string> = { ...init.headers };
    if (init.admin !== false) headers["X-Test-User"] = "me@example.com";
    if (init.body !== undefined) headers["Content-Type"] = "application/json";
    return api(new Request(`${ORIGIN}${path}`, { method, headers, body: init.body }));
  };
  /** 下書きを置いて公開し、その版の要るライブラリを minLibrary に書き換える（null は列を足す前の中身）。 */
  const publish = async (name: string, text: string, minLibrary: string | null): Promise<string> => {
    const put = await call("PUT", `/v1/admin/screens/${name}/draft`, { body: text });
    assert.equal(put.status, 200, await put.clone().text());
    const hash = ((await put.json()) as { draftHash: string }).draftHash;
    db.raw.prepare("UPDATE blobs SET min_library = ? WHERE hash = ?").run(minLibrary, hash);
    assert.equal((await call("POST", `/v1/admin/screens/${name}/publish`, { body: JSON.stringify({ hash }) })).status, 200);
    return hash;
  };
  const get = (name: string, library?: string) =>
    call("GET", `/v1/screens/${name}`, { admin: false, headers: library === undefined ? {} : { "X-JsonUI-Library-Version": library } });
  const text = async (response: Response) => ((await response.json()) as { body: { props: { text: string } } }).body.props.text;
  return { db, call, publish, get, text };
}

test("検査は中身ごとに要るライブラリの版を出す（今の能力表では 0.1.0）", async () => {
  const screen = await checkDocument(JSON.stringify({ body: { type: "toggle", props: { variant: "checkbox", bind: "state.on" } } }));
  assert.ok(screen.ok);
  assert.equal(screen.minLibrary, "0.1.0");
  const single = await checkDocument(JSON.stringify({ type: "text", props: { text: "x" } }));
  assert.ok(single.ok && single.minLibrary === "0.1.0");
  const library = await checkComponentLibrary(JSON.stringify({ version: 1, components: { card: { body: { type: "text" } } } }));
  assert.ok(library.ok && library.minLibrary === "0.1.0");
  const theme = await checkTheme(JSON.stringify({ colors: {} }));
  assert.ok(theme.ok && theme.minLibrary === "0.1.0");
});

test("下書きの保存で min_library を記録する", async () => {
  const { db, call } = setup();
  const put = await call("PUT", "/v1/admin/screens/home/draft", { body: doc("a") });
  const hash = ((await put.json()) as { draftHash: string }).draftHash;
  const row = db.raw.prepare("SELECT min_library FROM blobs WHERE hash = ?").get(hash) as { min_library: string | null };
  assert.equal(row.min_library, "0.1.0");
});

test("古いライブラリには読める一番新しい公開済みの版を返す。読めるアプリ・見出しの無いアプリには今の版", async () => {
  const { publish, get, text } = setup();
  await publish("home", doc("最初"), null);
  await publish("home", doc("0.2 の版"), "0.2.0");
  await publish("home", doc("0.3 の版"), "0.3.0");

  // 見出しが無い・読めない値のアプリ（前からのアプリ）は今の版。
  for (const library of [undefined, "latest", "1.2"]) {
    const r = await get("home", library);
    assert.equal(r.status, 200);
    assert.equal(await text(r), "0.3 の版");
  }
  // 境界：同じ版なら読める。
  const same = await get("home", "0.3.0");
  assert.equal(await text(same), "0.3 の版");
  assert.equal(same.headers.get("X-JsonUI-Variant"), "published");
  const newer = await get("home", "0.10.0");
  assert.equal(await text(newer), "0.3 の版");

  const older = await get("home", "0.2.9");
  assert.equal(older.status, 200);
  assert.equal(await text(older), "0.2 の版");
  assert.equal(older.headers.get("X-JsonUI-Variant"), "fallback");
  assert.match(older.headers.get("Vary") ?? "", /X-JsonUI-Library-Version/);

  // 列を足す前の中身（null）は最初の版として読める。
  assert.equal(await text(await get("home", "0.1.0")), "最初");
});

test("読める版がどれも無ければ 406 libraryTooOld（アプリは同梱・手元の版で描く）", async () => {
  const { publish, get } = setup();
  await publish("home", doc("新しい"), "0.5.0");
  const r = await get("home", "0.4.0");
  assert.equal(r.status, 406);
  const value = (await r.json()) as { error: string; minLibrary: string };
  assert.equal(value.error, "libraryTooOld");
  assert.equal(value.minLibrary, "0.5.0");
  assert.equal(r.headers.get("Access-Control-Allow-Origin"), "*");
});

test("巻き戻した版も候補に入り、同じ版は一番新しい公開の順で見る", async () => {
  const { call, publish, get, text } = setup();
  const a = await publish("home", doc("A"), "0.1.0");
  await publish("home", doc("B"), "0.1.0");
  await publish("home", doc("C"), "0.9.0");
  // A に巻き戻して、また C を公開する。古いアプリには、B より後に配った A が返る。
  assert.equal((await call("POST", "/v1/admin/screens/home/rollback", { body: JSON.stringify({ hash: a }) })).status, 200);
  await publish("home", doc("C"), "0.9.0");
  assert.equal(await text(await get("home", "0.2.0")), "A");
});

test("下書きのプレビューは版で選ばない", async () => {
  const { db, call } = setup();
  const put = await call("PUT", "/v1/admin/screens/home/draft", { body: doc("下書き") });
  const hash = ((await put.json()) as { draftHash: string }).draftHash;
  db.raw.prepare("UPDATE blobs SET min_library = '0.9.0' WHERE hash = ?").run(hash);
  const token = ((await (await call("POST", "/v1/admin/preview-tokens", { body: "{}" })).json()) as { token: string }).token;
  const r = await call("GET", "/v1/screens/home?channel=draft", {
    admin: false,
    headers: { Authorization: `Bearer ${token}`, "X-JsonUI-Library-Version": "0.1.0" },
  });
  assert.equal(r.status, 200);
});

test("試す版が読めない古いアプリには、読める公開中の版を返す", async () => {
  const { db, call, publish, get, text } = setup();
  await publish("home", doc("公開中"), "0.1.0");
  const put = await call("PUT", "/v1/admin/screens/home/draft", { body: doc("試す版") });
  const hash = ((await put.json()) as { draftHash: string }).draftHash;
  db.raw.prepare("UPDATE blobs SET min_library = '0.4.0' WHERE hash = ?").run(hash);
  assert.equal((await call("PUT", "/v1/admin/screens/home/rollout", { body: JSON.stringify({ hash, percent: 100 }) })).status, 200);
  assert.equal(await text(await get("home", "0.4.0")), "試す版");
  const old = await get("home", "0.3.0");
  assert.equal(await text(old), "公開中");
  assert.equal(old.headers.get("X-JsonUI-Variant"), "fallback");
  assert.match(old.headers.get("Vary") ?? "", /X-JsonUI-Bucket.*X-JsonUI-Library-Version/);
});

test("部品の束も同じく選ぶ", async () => {
  const { db, call } = setup();
  const library = (text: string) => JSON.stringify({ version: 1, components: { card: { body: { type: "text", props: { text } } } } });
  const put1 = await call("PUT", "/v1/admin/components/shop/draft", { body: library("前") });
  const h1 = ((await put1.json()) as { draftHash: string }).draftHash;
  assert.equal((await call("POST", "/v1/admin/components/shop/publish", { body: JSON.stringify({ hash: h1 }) })).status, 200);
  const put2 = await call("PUT", "/v1/admin/components/shop/draft", { body: library("後") });
  const h2 = ((await put2.json()) as { draftHash: string }).draftHash;
  db.raw.prepare("UPDATE blobs SET min_library = '0.7.0' WHERE hash = ?").run(h2);
  assert.equal((await call("POST", "/v1/admin/components/shop/publish", { body: JSON.stringify({ hash: h2 }) })).status, 200);
  const r = await call("GET", "/v1/components/shop", { admin: false, headers: { "X-JsonUI-Library-Version": "0.6.0" } });
  assert.equal(r.status, 200);
  assert.equal(((await r.json()) as { components: { card: { body: { props: { text: string } } } } }).components.card.body.props.text, "前");
});

test("消して同じ名前で作り直した画面では、消した画面の版を選ばない（消し損ねた削除は印を変えない）", async () => {
  const { call, publish, get, text } = setup();
  const old = await publish("home", doc("消した画面"), "0.1.0");
  // 下書きが変わっていて消せない削除（409）は、印を置かない。
  assert.equal((await call("DELETE", "/v1/admin/screens/home", { body: JSON.stringify({ hash: "0".repeat(64) }) })).status, 409);
  assert.equal(await text(await get("home", "0.2.0")), "消した画面");
  assert.equal((await call("DELETE", "/v1/admin/screens/home", { body: JSON.stringify({ hash: old }) })).status, 200);
  await publish("home", doc("作り直した"), "0.5.0");
  assert.equal((await get("home", "0.2.0")).status, 406);
  await publish("home", doc("作り直した 2"), "0.6.0");
  await publish("home", doc("作り直した 3"), "0.7.0");
  assert.equal(await text(await get("home", "0.5.0")), "作り直した");
});

test("同じ中身を置き直すと、要るライブラリの版を計算し直す", async () => {
  const { db, call, publish } = setup();
  const hash = await publish("home", doc("x"), "0.9.0");
  assert.equal((await call("PUT", "/v1/admin/screens/other/draft", { body: doc("x") })).status, 200);
  assert.equal(db.raw.prepare("SELECT min_library AS m FROM blobs WHERE hash = ?").get(hash)?.m, "0.1.0");
});

test("fallback の版にも ETag と 304 が効き、見出しの無い取得にも Vary を付け、406 には Variant を付けない", async () => {
  const { publish, get, call } = setup();
  const a = await publish("home", doc("A"), "0.1.0");
  await publish("home", doc("B"), "0.9.0");
  const r = await get("home", "0.2.0");
  assert.equal(r.headers.get("ETag"), `"${a}"`);
  const again = await call("GET", "/v1/screens/home", { admin: false, headers: { "X-JsonUI-Library-Version": "0.2.0", "If-None-Match": `"${a}"` } });
  assert.equal(again.status, 304);
  assert.match((await get("home")).headers.get("Vary") ?? "", /X-JsonUI-Library-Version/);
  await publish("solo", doc("新しい"), "0.9.0");
  const none = await get("solo", "0.1.0");
  assert.equal(none.status, 406);
  assert.equal(none.headers.get("X-JsonUI-Variant"), null);
});

// #1083：古いライブラリのアプリに配る画面と部品の束を食い違わせない。
const screenUsing = (text: string, ...components: string[]) =>
  JSON.stringify({ body: { type: "column", children: [{ type: "text", props: { text } }, ...components.map((name) => ({ type: `@component/${name}` }))] } });
const libraryOf = (...names: string[]) =>
  JSON.stringify({ version: 1, components: Object.fromEntries(names.map((name) => [name, { body: { type: "text", props: { text: name } } }])) });
const firstText = async (response: Response) =>
  ((await response.json()) as { body: { children: Array<{ props?: { text: string } }> } }).body.children[0]?.props?.text;

function setupLibraries() {
  const base = setup();
  const publishLibrary = async (name: string, text: string, minLibrary: string | null) => {
    const put = await base.call("PUT", `/v1/admin/components/${name}/draft`, { body: text });
    assert.equal(put.status, 200, await put.clone().text());
    const hash = ((await put.json()) as { draftHash: string }).draftHash;
    base.db.raw.prepare("UPDATE blobs SET min_library = ? WHERE hash = ?").run(minLibrary, hash);
    assert.equal((await base.call("POST", `/v1/admin/components/${name}/publish`, { body: JSON.stringify({ hash }) })).status, 200);
  };
  return { ...base, publishLibrary };
}

test("束が古い版に戻るアプリには、その束に無い部品を使う今の画面でなく、部品が揃う前の版を返す", async () => {
  const { publish, publishLibrary, get } = setupLibraries();
  await publishLibrary("shop", libraryOf("card"), "0.1.0");
  await publish("home", screenUsing("前", "card"), "0.1.0");
  // 束に badge を足した版は新しい能力も使う（0.2.0 から）。画面は badge を使うが、画面そのものは 0.1.0 で読める。
  await publishLibrary("shop", libraryOf("card", "badge"), "0.2.0");
  await publish("home", screenUsing("後", "card", "badge"), "0.1.0");

  const old = await get("home", "0.1.0");
  assert.equal(old.status, 200);
  assert.equal(await firstText(old), "前");
  assert.equal(old.headers.get("X-JsonUI-Variant"), "fallback");
  // 束を今の版で読めるアプリ・見出しの無いアプリには今の画面。
  for (const library of ["0.2.0", undefined]) {
    const r = await get("home", library);
    assert.equal(await firstText(r), "後");
    assert.equal(r.headers.get("X-JsonUI-Variant"), "published");
  }
});

test("画面が古い版に戻るとき、今の束から消えた部品を使う版は飛ばす", async () => {
  const { publish, publishLibrary, get } = setupLibraries();
  await publishLibrary("shop", libraryOf("legacy"), "0.1.0");
  await publish("home", screenUsing("card を使う", "card"), "0.1.0");
  await publish("home", screenUsing("legacy を使う", "legacy"), "0.1.0");
  await publishLibrary("shop", libraryOf("card"), "0.1.0");
  await publish("home", screenUsing("新しい能力", "card"), "0.3.0");
  // 読める一番新しい版（legacy を使う）は今の束に無い部品を使うので飛ばす。
  assert.equal(await firstText(await get("home", "0.1.0")), "card を使う");
  // 部品が揃う版が 1 つも無ければ 406。
  await publish("solo", screenUsing("legacy だけ", "legacy"), "0.1.0");
  await publish("solo", screenUsing("新しい", "card"), "0.3.0");
  const none = await get("solo", "0.1.0");
  assert.equal(none.status, 406);
  const detail = (await none.json()) as { error: string; reason?: string; missing?: string[] };
  assert.equal(detail.error, "libraryTooOld");
  assert.equal(detail.reason, "componentsMissing");
  assert.deepEqual(detail.missing, ["legacy"]);
});

test("画面の components にある名前・読める版の無い束は突き合わせに入れ、今の版が揃えばそのまま返す", async () => {
  const { publish, publishLibrary, get } = setupLibraries();
  await publishLibrary("shop", libraryOf("card"), "0.1.0");
  await publishLibrary("shop", libraryOf("card", "badge"), "0.2.0");
  // 読める版の無い束（アプリには 406 で配られない）の部品は揃わない。
  await publishLibrary("extra", libraryOf("ribbon"), "0.5.0");
  const own = JSON.stringify({
    components: { badge: { body: { type: "text", props: { text: "画面の badge" } } } },
    body: { type: "column", children: [{ type: "text", props: { text: "自前の badge" } }, { type: "@component/badge" }, { type: "@component/card" }] },
  });
  await publish("home", own, "0.1.0");
  const r = await get("home", "0.1.0");
  assert.equal(r.status, 200);
  assert.equal(await firstText(r), "自前の badge");
  assert.equal(r.headers.get("X-JsonUI-Variant"), "published");
  await publish("ribbon", screenUsing("ribbon", "ribbon"), "0.1.0");
  assert.equal((await get("ribbon", "0.1.0")).status, 406);
  assert.equal((await get("ribbon", "0.5.0")).status, 200);
});

test("配信の束が定義したことの無い部品（アプリが同梱した束・定義の無い部品）は突き合わせない", async () => {
  const { publish, publishLibrary, get } = setupLibraries();
  // 束を 1 つも配信していなくても、前のとおり読める古い版を返す。
  await publish("home", screenUsing("同梱の部品", "bundled"), "0.1.0");
  await publish("home", screenUsing("新しい", "bundled"), "0.3.0");
  assert.equal(await firstText(await get("home", "0.1.0")), "同梱の部品");
  // 束が古い版に戻っても、束に無い名前は見ない。
  await publishLibrary("shop", libraryOf("card"), "0.1.0");
  await publishLibrary("shop", libraryOf("card", "badge"), "0.2.0");
  await publish("other", screenUsing("同梱と card", "bundled", "card"), "0.1.0");
  const r = await get("other", "0.1.0");
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("X-JsonUI-Variant"), "published");
});
