import assert from "node:assert/strict";
import type { Json } from "../src/json.ts";
import { test } from "node:test";
import {
  addTag,
  bulkArchivePatches,
  bulkTagPatches,
  copyMeta,
  copyName,
  renameTagPatches,
  archiveWarnings,
  DEFAULT_FILTER,
  EMPTY_META,
  entryKey,
  fromLocalInput,
  libraryComponentsUsedBy,
  matches,
  MAX_TAG_LENGTH,
  MAX_TAGS_PER_ENTRY,
  normalizeTag,
  phaseOf,
  sortItems,
  tagCounts,
  toLocalInput,
  type EntryMeta,
  type OrganizeItem,
} from "../src/organize.ts";

const NOW = Date.UTC(2026, 11, 14, 3, 0, 0);
const iso = (ms: number) => new Date(ms).toISOString();
const item = (name: string, meta: Partial<EntryMeta> = {}, extra: Partial<OrganizeItem> = {}): OrganizeItem => ({
  kind: "screen",
  name,
  published: false,
  meta: { ...EMPTY_META, ...meta },
  ...extra,
});

test("段階: 始まり <= 今 < 終わり が公開中。境界の 1 ミリ秒前・ちょうど・後", () => {
  assert.equal(phaseOf({ startsAt: null, endsAt: null }, NOW), "none");
  assert.equal(phaseOf({ startsAt: iso(NOW + 1), endsAt: null }, NOW), "scheduled");
  assert.equal(phaseOf({ startsAt: iso(NOW), endsAt: null }, NOW), "live");
  assert.equal(phaseOf({ startsAt: iso(NOW - 1), endsAt: null }, NOW), "live");
  assert.equal(phaseOf({ startsAt: null, endsAt: iso(NOW + 1) }, NOW), "live");
  assert.equal(phaseOf({ startsAt: null, endsAt: iso(NOW) }, NOW), "ended");
  assert.equal(phaseOf({ startsAt: iso(NOW - 10), endsAt: iso(NOW - 1) }, NOW), "ended");
  assert.equal(phaseOf({ startsAt: iso(NOW + 1), endsAt: iso(NOW + 10) }, NOW), "scheduled");
  // 読めない日時は決めていないものとして扱う。
  assert.equal(phaseOf({ startsAt: "x", endsAt: null }, NOW), "none");
  assert.equal(phaseOf({ startsAt: "x", endsAt: iso(NOW) }, NOW), "ended");
});

test("絞り込み: タグは AND、アーカイブは既定で隠す、種類・段階・名前とタグの部分一致", () => {
  const winter = item("winter", { tags: ["2026 冬", "セール"], startsAt: iso(NOW - 1) });
  const bf = item("bf", { tags: ["セール", "BF"], archivedAt: iso(NOW) });
  const lib = item("shop", { tags: ["ヘッダー"] }, { kind: "library" });
  const all = [winter, bf, lib];
  const pick = (filter: Partial<typeof DEFAULT_FILTER>) => all.filter((i) => matches(i, { ...DEFAULT_FILTER, ...filter }, NOW)).map((i) => i.name);
  assert.deepEqual(pick({}), ["winter", "shop"]);
  assert.deepEqual(pick({ showArchived: true }), ["winter", "bf", "shop"]);
  assert.deepEqual(pick({ tags: ["セール"], showArchived: true }), ["winter", "bf"]);
  assert.deepEqual(pick({ tags: ["セール", "BF"], showArchived: true }), ["bf"]);
  assert.deepEqual(pick({ tags: ["セール", "ヘッダー"], showArchived: true }), []);
  assert.deepEqual(pick({ kind: "library" }), ["shop"]);
  assert.deepEqual(pick({ phase: "live" }), ["winter"]);
  assert.deepEqual(pick({ phase: "none" }), ["shop"]);
  assert.deepEqual(pick({ query: "冬" }), ["winter"]);
  assert.deepEqual(pick({ query: " sho " }), ["shop"]);
  // NFD で打った「か + 濁点」も NFC のタグに当たる。
  const ga = item("ga", { tags: ["がま口"] });
  assert.equal(matches(ga, { ...DEFAULT_FILTER, query: "が" }, NOW), true);
});

test("並べ替え: 近い順は これから → 過ぎた → 決めていない。同じ時刻は名前の順", () => {
  const items = [
    item("none-b"),
    item("past-far", { startsAt: iso(NOW - 100) }),
    item("soon", { startsAt: iso(NOW + 10) }),
    item("none-a"),
    item("past-near", { startsAt: iso(NOW - 5) }),
    item("later", { startsAt: iso(NOW + 50) }),
    item("now", { startsAt: iso(NOW) }),
  ];
  assert.deepEqual(sortItems(items, "starts", NOW).map((i) => i.name), ["now", "soon", "later", "past-near", "past-far", "none-a", "none-b"]);
  assert.deepEqual(sortItems(items, "name", NOW).map((i) => i.name), ["later", "none-a", "none-b", "now", "past-far", "past-near", "soon"]);
  const ends = [item("b", { endsAt: iso(NOW + 1) }), item("a", { endsAt: iso(NOW + 1) }), item("c")];
  assert.deepEqual(sortItems(ends, "ends", NOW).map((i) => i.name), ["a", "b", "c"]);
  const updated = [item("a", { updatedAt: "2026-12-01T00:00:00.000Z" }), item("b", { updatedAt: "2026-12-02T00:00:00.000Z" }), item("c")];
  assert.deepEqual(sortItems(updated, "updated", NOW).map((i) => i.name), ["b", "a", "c"]);
  // 元の並びを変えない。
  assert.equal(items[0]?.name, "none-b");
});

test("タグの数: 多い順、同じ数は名前の順。アーカイブした札も数える", () => {
  const items = [item("a", { tags: ["冬", "セール"] }), item("b", { tags: ["セール"], archivedAt: iso(NOW) }), item("c", { tags: ["BF"] })];
  assert.deepEqual(tagCounts(items), [
    { tag: "セール", count: 2 },
    { tag: "BF", count: 1 },
    { tag: "冬", count: 1 },
  ]);
  assert.deepEqual(tagCounts([]), []);
});

test("タグを整える・足す: 境界（長さ・数）と、日本語・絵文字・結合文字", () => {
  assert.equal(normalizeTag("  冬 "), "冬");
  assert.equal(normalizeTag("が"), "が");
  assert.equal(normalizeTag("❤️"), "❤️");
  assert.equal(normalizeTag("👨‍👩‍👧"), "👨‍👩‍👧");
  assert.equal(normalizeTag(""), null);
  assert.equal(normalizeTag("a\nb"), null);
  assert.equal(normalizeTag("😀".repeat(MAX_TAG_LENGTH)), "😀".repeat(MAX_TAG_LENGTH));
  assert.equal(normalizeTag("😀".repeat(MAX_TAG_LENGTH + 1)), null);
  const full = (n: number) => Array.from({ length: n }, (_, i) => `t${i}`);
  assert.deepEqual(addTag(full(MAX_TAGS_PER_ENTRY - 1), "x")?.length, MAX_TAGS_PER_ENTRY);
  assert.equal(addTag(full(MAX_TAGS_PER_ENTRY), "x"), null);
  // もう付いているタグは上限でも足せる（何も変わらない）。
  assert.deepEqual(addTag(full(MAX_TAGS_PER_ENTRY), "t0"), full(MAX_TAGS_PER_ENTRY));
});

test("日時の入力: 端末の時刻と UTC を行き来しても変わらない。空は null、読めないものは undefined", () => {
  for (const value of ["2026-12-20T09:00", "2027-01-01T00:00", "2026-03-08T12:30"]) {
    const utc = fromLocalInput(value);
    assert.equal(typeof utc, "string");
    assert.equal(toLocalInput(utc as string), value);
  }
  assert.equal(fromLocalInput(""), null);
  assert.equal(fromLocalInput("2026-12-20"), undefined);
  assert.equal(fromLocalInput("冬"), undefined);
  assert.equal(toLocalInput(null), "");
  assert.equal(toLocalInput("x"), "");
});

test("アーカイブの前に知らせる: 配信中と、部品の束を使っている画面（画面の中の部品・アーカイブした画面は数えない）", () => {
  const owners = new Map([
    ["badge", "shop"],
    ["card", "shop"],
    ["hero", "other"],
  ]);
  const screens = new Map<string, Json | null>([
    ["home", { body: { type: "column", children: [{ type: "@component/badge" }] } }],
    ["detail", { body: { type: "@component/hero" } }],
    // 画面の components に同じ名前があれば、束の部品ではない。
    ["own", { components: { card: { body: { type: "text" } } }, body: { type: "@component/card" } }],
    ["old", { body: { type: "@component/card" } }],
    ["cart", { body: { type: "@component/card" } }],
  ]);
  const library = item("shop", {}, { kind: "library" });
  assert.deepEqual(archiveWarnings(library, owners, screens, new Set(["old"])), ["「cart」「home」で使っています。"]);
  assert.deepEqual(archiveWarnings(item("unused", {}, { kind: "library" }), owners, screens, new Set()), []);
  const live = archiveWarnings(item("home", {}, { published: true }), owners, screens, new Set());
  assert.equal(live.length, 1);
  assert.match(live[0] ?? "", /公開中.*出たまま/);
  assert.deepEqual(archiveWarnings(item("draft"), owners, screens, new Set()), []);
  assert.deepEqual([...libraryComponentsUsedBy(screens.get("own"))], []);
});

test("画面をアーカイブする前に、そこへ移る入口が残っている画面を題で知らせる", () => {
  const go = [{ type: "navigate", route: "sale" }];
  const screens = new Map<string, Json | null>([
    ["home", { version: 1, navigation: { title: "ホーム🏠" }, body: { type: "@component/banner", args: { to: "sale" } } }],
    ["old", { version: 1, body: { type: "text", onTap: go } }],
    ["sale", { version: 1, body: { type: "text", onTap: go } }],
    ["broken", null],
  ]);
  const library = { banner: { args: { to: "" }, body: { type: "text", onTap: [{ type: "navigate", route: "${args.to}" }] } } };
  const warnings = archiveWarnings(item("sale"), new Map(), screens, new Set(["old"]), library);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0] ?? "", /^「ホーム🏠」に、この画面を開く所が残っています/);
  assert.deepEqual(archiveWarnings(item("home"), new Map(), screens, new Set(), library), []);
  const app = { tabs: [{ label: "セール", route: "sale" }, { label: "ホーム", route: "home" }], links: [{ pattern: "/sale", route: "sale" }] };
  assert.match(archiveWarnings(item("sale"), new Map(), screens, new Set(["old"]), library, app)[0] ?? "", /^下のタブ「セール」、URL「\/sale」、「ホーム🏠」に、この画面を開く所が残っています/);
  assert.match(archiveWarnings(item("sale"), new Map(), screens, new Set(["old", "home"]), library, app)[0] ?? "", /^下のタブ「セール」、URL「\/sale」に、/);
});

test("札の名前: 部品の束は頭に _components. を付ける", () => {
  assert.equal(entryKey({ kind: "screen", name: "home" }), "home");
  assert.equal(entryKey({ kind: "library", name: "shop" }), "_components.shop");
});

test("まとめてタグ: 付いている札は書かない・上限の札は飛ばして知らせる・外す", () => {
  const full = Array.from({ length: MAX_TAGS_PER_ENTRY }, (_, i) => `t${i}`);
  const items = [item("a", { tags: ["冬"] }), item("b"), item("c", { tags: full }), item("shop", {}, { kind: "library" })];
  assert.deepEqual(bulkTagPatches(items, "冬", true), {
    patches: { b: { tags: ["冬"] }, "_components.shop": { tags: ["冬"] } },
    skipped: ["c"],
  });
  assert.deepEqual(bulkTagPatches(items, "冬", false), { patches: { a: { tags: [] } }, skipped: [] });
  assert.deepEqual(bulkTagPatches([], "冬", true), { patches: {}, skipped: [] });
});

test("タグの名前を変える: 付いている札だけ、元の位置で。新しい名前がもうあれば 1 つにまとめる", () => {
  const items = [item("a", { tags: ["BF", "セール", "冬"] }), item("b", { tags: ["セール", "ブラックフライデー", "BF"] }), item("c", { tags: ["冬"] })];
  assert.deepEqual(renameTagPatches(items, "BF", "ブラックフライデー"), {
    a: { tags: ["ブラックフライデー", "セール", "冬"] },
    b: { tags: ["セール", "ブラックフライデー"] },
  });
  assert.deepEqual(renameTagPatches(items, "BF", "BF"), {});
  assert.deepEqual(renameTagPatches(items, "無い", "x"), {});
});

test("まとめてアーカイブ: もうそうなっている札は書かない", () => {
  const items = [item("a"), item("b", { archivedAt: iso(NOW) })];
  assert.deepEqual(bulkArchivePatches(items, true), { a: { archived: true } });
  assert.deepEqual(bulkArchivePatches(items, false), { b: { archived: false } });
});

test("複製の名前: -2 から、末尾の番号の次から、使われていれば次。64 文字に収める", () => {
  assert.equal(copyName("sale-bf", new Set()), "sale-bf-2");
  assert.equal(copyName("sale-bf", new Set(["sale-bf-2"])), "sale-bf-3");
  assert.equal(copyName("sale-2025", new Set()), "sale-2026");
  assert.equal(copyName("x-9", new Set(["x-10"])), "x-11");
  // 名前が数だけで終わる（- の前が空）のは、そのまま -2 を付ける。
  assert.equal(copyName("-5".replace("-", "a-"), new Set()), "a-6");
  const long = "a".repeat(64);
  assert.equal(copyName(long, new Set()), `${"a".repeat(62)}-2`);
  assert.equal(copyName(long, new Set()).length, 64);
  assert.equal(copyName("a".repeat(63), new Set()).length, 64);
});

test("複製の整理の情報: タグは引き継ぎ、期間は空、アーカイブしない", () => {
  const meta: EntryMeta = { tags: ["BF"], startsAt: iso(NOW), endsAt: iso(NOW + 1), archivedAt: iso(NOW) };
  const copy = copyMeta(meta);
  assert.deepEqual(copy, { tags: ["BF"], startsAt: null, endsAt: null, archived: false });
  copy.tags?.push("x");
  assert.deepEqual(meta.tags, ["BF"]);
});
