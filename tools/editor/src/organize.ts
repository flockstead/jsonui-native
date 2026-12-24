// 画面・部品の束の整理（タグ・公開期間・アーカイブ。#999）の判定。React に触らない。
// 情報は配信の Worker の D1（/v1/admin/meta）に置き、配信する JSON には入れない。公開期間は一覧で分けて見せるためだけのもの。

import { scanNavigations } from "./board.ts";
import { distinctScreenLabel } from "./component-labels.ts";
import { appEntrances } from "./screen-openers.ts";
import { rootOf, treeRows, type Path } from "./tree.ts";
import { isObject, isRecord, type Json, type JsonObject } from "./json.ts";

/** 部品の束の札の名前の頭（配信の Worker と同じ）。 */
export const LIBRARY_ENTRY_PREFIX = "_components.";
/** 1 つの札に付けられるタグの数・タグ 1 つの長さ（コードポイント。配信の Worker の上限と同じ）。 */
export const MAX_TAGS_PER_ENTRY = 20;
export const MAX_TAG_LENGTH = 40;

/** 札 1 つの整理の情報（配信の Worker の GET /v1/admin/meta の値）。 */
export interface EntryMeta {
  tags: string[];
  startsAt: string | null;
  endsAt: string | null;
  archivedAt: string | null;
  actor?: string;
  updatedAt?: string;
}

/** 書いた項目だけを変える書き込み（PUT /v1/admin/meta の 1 札分）。 */
export interface MetaPatch {
  tags?: string[];
  startsAt?: string | null;
  endsAt?: string | null;
  archived?: boolean;
}

export const EMPTY_META: EntryMeta = { tags: [], startsAt: null, endsAt: null, archivedAt: null };

/** 一覧の 1 行（画面か部品の束）。 */
export interface OrganizeItem {
  kind: "screen" | "library";
  /** 画面名・束の名前（頭の `_components.` は付けない）。 */
  name: string;
  /** 配信中か（公開中の版がある）。 */
  published: boolean;
  meta: EntryMeta;
}

/** 札の名前（Worker に送る名前）。 */
export function entryKey(item: Pick<OrganizeItem, "kind" | "name">): string {
  return item.kind === "library" ? LIBRARY_ENTRY_PREFIX + item.name : item.name;
}

/** 公開期間から見た今の段階。none は期間を決めていない。 */
export type Phase = "none" | "scheduled" | "live" | "ended";

export const PHASE_LABEL: Record<Phase, string> = { none: "期間なし", scheduled: "予定", live: "公開中", ended: "終了" };

/**
 * 今の段階。始まり <= 今 < 終わり を公開中にする（終わりの時刻ちょうどで終了）。片方だけ決めたときは、決めた方だけを見る。
 * `now` は UTC のミリ秒。
 */
export function phaseOf(meta: Pick<EntryMeta, "startsAt" | "endsAt">, now: number): Phase {
  // 読めない日時は決めていないものとして扱う（並べ替えと同じ）。
  const read = (iso: string | null) => {
    const time = iso === null ? Number.NaN : Date.parse(iso);
    return Number.isFinite(time) ? time : null;
  };
  const start = read(meta.startsAt);
  const end = read(meta.endsAt);
  if (start === null && end === null) return "none";
  if (end !== null && now >= end) return "ended";
  if (start !== null && now < start) return "scheduled";
  return "live";
}

/**
 * タグを整える（配信の Worker と同じ決まり：前後の空白を外して NFC。空・長すぎる・制御文字を含むものは null）。
 * 大文字小文字は区別する。
 */
export function normalizeTag(value: string): string | null {
  const tag = value.normalize("NFC").trim();
  if (tag.length === 0 || [...tag].length > MAX_TAG_LENGTH) return null;
  if (/[\p{Cc}\p{Cf}\u2028\u2029]/u.test(tag.replace(/\u200d/g, ""))) return null;
  return tag;
}

/** 一覧の絞り込み。 */
export interface OrganizeFilter {
  /** 全部を持つ札だけ（AND）。 */
  tags: readonly string[];
  /** この段階の札だけ（null はすべて）。 */
  phase: Phase | null;
  /** 種類（null はすべて）。 */
  kind: OrganizeItem["kind"] | null;
  /** アーカイブした札も出す。 */
  showArchived: boolean;
  /** 名前・タグの部分一致（大文字小文字はそのまま比べる）。 */
  query: string;
}

export const DEFAULT_FILTER: OrganizeFilter = { tags: [], phase: null, kind: null, showArchived: false, query: "" };

export type OrganizeSort = "name" | "starts" | "ends" | "updated";

export const SORT_LABEL: Record<OrganizeSort, string> = { name: "名前の順", starts: "始まりの近い順", ends: "終わりの近い順", updated: "整理した新しい順" };

export function matches(item: OrganizeItem, filter: OrganizeFilter, now: number): boolean {
  if (!filter.showArchived && item.meta.archivedAt !== null) return false;
  if (filter.kind !== null && item.kind !== filter.kind) return false;
  if (filter.phase !== null && phaseOf(item.meta, now) !== filter.phase) return false;
  if (!filter.tags.every((tag) => item.meta.tags.includes(tag))) return false;
  const query = filter.query.normalize("NFC").trim();
  if (query !== "" && !item.name.includes(query) && !item.meta.tags.some((tag) => tag.includes(query))) return false;
  return true;
}

const byName = (a: OrganizeItem, b: OrganizeItem) => (a.name < b.name ? -1 : a.name > b.name ? 1 : a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : 0);

/**
 * 並べる。始まり・終わりの順は「今に近い順」：これから来るもの（近い順）→ 過ぎたもの（近い順）→ 決めていないもの（名前の順）。
 * 同じ時刻は名前の順（いつも同じ並びにする）。
 */
export function sortItems(items: readonly OrganizeItem[], sort: OrganizeSort, now: number): OrganizeItem[] {
  const copy = [...items];
  if (sort === "name") return copy.sort(byName);
  if (sort === "updated") {
    return copy.sort((a, b) => {
      const x = a.meta.updatedAt ?? "";
      const y = b.meta.updatedAt ?? "";
      return x > y ? -1 : x < y ? 1 : byName(a, b);
    });
  }
  const key = (item: OrganizeItem): [number, number] => {
    const value = sort === "starts" ? item.meta.startsAt : item.meta.endsAt;
    const time = value === null ? Number.NaN : Date.parse(value);
    if (!Number.isFinite(time)) return [2, 0];
    return time >= now ? [0, time - now] : [1, now - time];
  };
  return copy.sort((a, b) => {
    const [ga, da] = key(a);
    const [gb, db] = key(b);
    return ga !== gb ? ga - gb : da !== db ? da - db : byName(a, b);
  });
}

/** 使われているタグと数（多い順、同じ数は名前の順）。アーカイブした札のタグも数える（戻したときに使うので）。 */
export function tagCounts(items: readonly OrganizeItem[]): Array<{ tag: string; count: number }> {
  const counts = new Map<string, number>();
  for (const item of items) for (const tag of item.meta.tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  return [...counts]
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => (a.count !== b.count ? b.count - a.count : a.tag < b.tag ? -1 : a.tag > b.tag ? 1 : 0));
}

/** タグを足す（もう付いていれば何もしない）。上限を超えるなら null。 */
export function addTag(tags: readonly string[], tag: string): string[] | null {
  if (tags.includes(tag)) return [...tags];
  if (tags.length >= MAX_TAGS_PER_ENTRY) return null;
  return [...tags, tag];
}

/** datetime-local の値（端末の時刻）を UTC の ISO 8601 に。空は null、読めなければ undefined。 */
export function fromLocalInput(value: string): string | null | undefined {
  if (value === "") return null;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(value)) return undefined;
  const time = new Date(value).getTime();
  return Number.isFinite(time) ? new Date(time).toISOString() : undefined;
}

/** UTC の ISO 8601 を datetime-local の値（端末の時刻、分まで）に。 */
export function toLocalInput(iso: string | null): string {
  if (iso === null) return "";
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** 期間を短く見せる（端末の時刻。年は今年と違うときだけ）。 */
export function periodLabel(meta: Pick<EntryMeta, "startsAt" | "endsAt">, now: number): string {
  const year = new Date(now).getFullYear();
  const show = (iso: string | null) => {
    if (iso === null) return "";
    const date = new Date(iso);
    if (!Number.isFinite(date.getTime())) return "?";
    const pad = (n: number) => String(n).padStart(2, "0");
    const day = `${date.getMonth() + 1}/${date.getDate()} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
    return date.getFullYear() === year ? day : `${date.getFullYear()}/${day}`;
  };
  if (meta.startsAt === null && meta.endsAt === null) return "";
  return `${show(meta.startsAt)} 〜 ${show(meta.endsAt)}`;
}

const COMPONENT_TYPE_PREFIX = "@component/";

/** 画面が部品の束から使う部品の名前（画面の `components` が持つ名前は入れない）。 */
export function libraryComponentsUsedBy(document: unknown): Set<string> {
  const own = isRecord(document) && isRecord(document.components) ? new Set(Object.keys(document.components)) : new Set<string>();
  const used = new Set<string>();
  const stack: unknown[] = [document];
  while (stack.length > 0) {
    const current = stack.pop();
    if (Array.isArray(current)) {
      for (const child of current) stack.push(child);
    } else if (isRecord(current)) {
      const type = current.type;
      if (typeof type === "string" && type.startsWith(COMPONENT_TYPE_PREFIX)) {
        const name = type.slice(COMPONENT_TYPE_PREFIX.length);
        if (!own.has(name)) used.add(name);
      }
      for (const child of Object.values(current)) stack.push(child);
    }
  }
  return used;
}

/**
 * アーカイブの前に知らせること。公開中ならアプリには出たままなこと、画面ならそこへ移る入口が残っている画面、部品の束ならそれを使っている画面（アーカイブしていない画面だけ。名前の順）。
 * `owners` は部品の名前 → 束の名前、`screens` は画面名 → 中身、`library` は店の共通のコンポーネントの表（引数で渡した行き先を拾うため）、`app` はアプリ全体の設定（下のタブ・URL の入口を拾うため）。
 */
export function archiveWarnings(
  item: OrganizeItem,
  owners: ReadonlyMap<string, string>,
  screens: ReadonlyMap<string, Json | null>,
  archived: ReadonlySet<string>,
  library: JsonObject | null = null,
  app: Json | null = null,
): string[] {
  const labels = (names: readonly string[]): string => names.map((name) => `「${distinctScreenLabel(name, screens)}」`).join("");
  const warnings: string[] = [];
  if (item.published) {
    warnings.push(
      item.kind === "screen"
        ? "アプリで公開中です。アーカイブはこの一覧を片付けるだけで、お客さんには出たままです。アプリから無くすには「画面を削除…」を使います。"
        : "アプリで公開中です。アーカイブはこの一覧を片付けるだけで、アプリでは使われたままです。",
    );
  }
  if (item.kind === "screen") {
    const sources = [...screens].filter(([name, document]) => name !== item.name && !archived.has(name) && scanNavigations(document, library).navigations.some((n) => n.route === item.name)).map(([name]) => name);
    const places = [...appEntrances(app, item.name), ...(sources.length > 0 ? [labels(sources.sort())] : [])];
    if (places.length > 0) warnings.push(`${places.join("、")}に、この画面を開く所が残っています。使わないなら、先にそちらを外すか行き先を変えてください。`);
  }
  if (item.kind === "library") {
    const users: string[] = [];
    for (const [screen, document] of screens) {
      if (archived.has(screen)) continue;
      for (const component of libraryComponentsUsedBy(document)) {
        if (owners.get(component) === item.name) {
          users.push(screen);
          break;
        }
      }
    }
    users.sort();
    if (users.length > 0) warnings.push(`${labels(users)}で使っています。`);
  }
  return warnings;
}

/** まとめて書く本文（札の名前 → 書く項目）と、上限で書けなかった札。 */
export interface BulkPatches {
  patches: Record<string, MetaPatch>;
  /** タグの上限（`MAX_TAGS_PER_ENTRY`）で足せなかった札の名前。 */
  skipped: string[];
}

/** 選んだ札にタグを付ける・外す。もう付いている（外すなら付いていない）札は書かない。 */
export function bulkTagPatches(items: readonly OrganizeItem[], tag: string, add: boolean): BulkPatches {
  const patches: Record<string, MetaPatch> = {};
  const skipped: string[] = [];
  for (const item of items) {
    const has = item.meta.tags.includes(tag);
    if (add === has) continue;
    if (!add) {
      patches[entryKey(item)] = { tags: item.meta.tags.filter((t) => t !== tag) };
      continue;
    }
    const next = addTag(item.meta.tags, tag);
    if (next === null) skipped.push(item.name);
    else patches[entryKey(item)] = { tags: next };
  }
  return { patches, skipped };
}

/**
 * タグの名前を変える（付いている札を全部書き換える）。新しい名前がもう付いている札では 1 つにまとめ、元の位置に置く。
 * 同じ名前なら何も書かない。まとめるので数は増えず、上限で書けない札は無い。
 */
export function renameTagPatches(items: readonly OrganizeItem[], from: string, to: string): Record<string, MetaPatch> {
  const patches: Record<string, MetaPatch> = {};
  if (from === to) return patches;
  for (const item of items) {
    if (!item.meta.tags.includes(from)) continue;
    const tags: string[] = [];
    for (const tag of item.meta.tags) {
      const next = tag === from ? to : tag;
      if (!tags.includes(next)) tags.push(next);
    }
    patches[entryKey(item)] = { tags };
  }
  return patches;
}

/** まとめてアーカイブする・戻す（もうそうなっている札は書かない）。 */
export function bulkArchivePatches(items: readonly OrganizeItem[], archived: boolean): Record<string, MetaPatch> {
  const patches: Record<string, MetaPatch> = {};
  for (const item of items) if ((item.meta.archivedAt !== null) !== archived) patches[entryKey(item)] = { archived };
  return patches;
}

/**
 * 複製した画面の名前の候補：`<名前>-2`、あれば `-3`…（末尾が `-数` ならその次から）。64 文字に収まるよう元の名前を切る。
 * 名前の決まり（英数字で始まり、英数字・`-`・`_` の 64 文字まで）は元の名前が守っているので、切っても崩れない。
 */
export function copyName(name: string, taken: ReadonlySet<string>): string {
  const match = /^(.*?)-(\d+)$/.exec(name);
  const base = match?.[1] !== undefined && match[1] !== "" ? match[1] : name;
  let n = match !== null && base !== name ? Number(match[2]) + 1 : 2;
  for (;;) {
    const suffix = `-${n}`;
    const candidate = base.slice(0, 64 - suffix.length) + suffix;
    if (!taken.has(candidate)) return candidate;
    n += 1;
  }
}

/** 複製の名前の候補。呼び名のある画面は「冬のセールのコピー」（画面の名前は作るときに自動で付く）、無ければ `copyName`。 */
export function suggestCopyName(name: string, label: string, taken: ReadonlySet<string>): string {
  return label === name ? copyName(name, taken) : `${label}のコピー`;
}

/** 複製に付ける整理の情報：タグは引き継ぎ、期間は空にして付け直してもらう。アーカイブはしない。 */
export function copyMeta(meta: EntryMeta): MetaPatch {
  return { tags: [...meta.tags], startsAt: null, endsAt: null, archived: false };
}

/** アーカイブした画面の名前（整理の情報の札から。部品の束の札は入れない）。 */
export function archivedScreenNames(meta: Readonly<Record<string, Pick<EntryMeta, "archivedAt">>> | ReadonlyMap<string, Pick<EntryMeta, "archivedAt">>): Set<string> {
  const names = new Set<string>();
  const entries = meta instanceof Map ? meta.entries() : Object.entries(meta);
  for (const [key, value] of entries) if (!key.startsWith(LIBRARY_ENTRY_PREFIX) && value.archivedAt !== null) names.add(key);
  return names;
}

/**
 * キャンバス・レイヤー・ページの一覧で隠す画面。アーカイブを出すときは何も隠さない。
 * 今ある画面だけを返す（消した画面の札が残っていても数えない）。
 */
export function hiddenScreens(archived: ReadonlySet<string>, screens: Iterable<string>, showArchived: boolean): Set<string> {
  const hidden = new Set<string>();
  if (showArchived) return hidden;
  for (const name of screens) if (archived.has(name)) hidden.add(name);
  return hidden;
}

/** アーカイブした画面の数（今ある画面のうち。出す・隠すの切り替えに数を見せる）。 */
export function archivedCount(archived: ReadonlySet<string>, screens: Iterable<string>): number {
  let count = 0;
  for (const name of screens) if (archived.has(name)) count += 1;
  return count;
}

/** コンポーネント 1 つの使われ方。 */
export interface ComponentUse {
  name: string;
  /** 使っている画面（名前の順。アーカイブした画面も入れる）。 */
  screens: string[];
}

/**
 * コンポーネントの使われ方（コンポーネント → 使っている画面）。画面の木と、画面の `components` の中身（コンポーネントの中のコンポーネント）
 * にある `@component/` を数える。`known`（部品の束の名前など）と画面の `components` にあって誰も使わない名前は、空の一覧で入れる。名前の順。
 */
export function componentUsage(screens: Iterable<readonly [string, unknown]>, known: Iterable<string> = []): ComponentUse[] {
  const users = new Map<string, Set<string>>();
  const user = (name: string) => {
    let set = users.get(name);
    if (set === undefined) users.set(name, (set = new Set()));
    return set;
  };
  for (const name of known) user(name);
  for (const [screen, document] of screens) {
    if (isRecord(document) && isRecord(document.components)) for (const name of Object.keys(document.components)) user(name);
    const stack: unknown[] = [document];
    while (stack.length > 0) {
      const current = stack.pop();
      if (Array.isArray(current)) {
        for (const child of current) stack.push(child);
      } else if (isRecord(current)) {
        const type = current.type;
        if (typeof type === "string" && type.startsWith(COMPONENT_TYPE_PREFIX)) user(type.slice(COMPONENT_TYPE_PREFIX.length)).add(screen);
        for (const child of Object.values(current)) stack.push(child);
      }
    }
  }
  return [...users]
    .map(([name, set]) => ({ name, screens: [...set].sort() }))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

/**
 * 画面 [document] の中で、コンポーネント [name] を使っている所のうち上から最初の場所。画面に直に置いていなければ、
 * 中でそれを使うコンポーネント（この画面の定義）の場所。どこにも無ければ null。
 */
export function firstUse(document: Json, name: string): Path | null {
  const root = rootOf(document);
  if (root === null) return null;
  const rows = treeRows(root.node);
  const definitions = isObject(document) && isObject(document.components) ? Object.entries(document.components) : [];
  const inside = definitions.map(([outer, definition]) => ({ outer, uses: new Set(componentUsage([["", definition]]).map((use) => use.name)) }));
  // 中で使うコンポーネントを、さらに中で使うものへ広げながら探す（近いものを先に）。同じ名前は 1 度だけ見るので止まる。
  const seen = new Set([name]);
  for (let names = [name]; names.length > 0; ) {
    const types = new Set(names.map((entry) => `${COMPONENT_TYPE_PREFIX}${entry}`));
    const row = rows.find(({ type }) => types.has(type));
    if (row !== undefined) return row.path;
    names = inside.filter(({ outer, uses }) => !seen.has(outer) && names.some((entry) => uses.has(entry))).map(({ outer }) => outer);
    for (const outer of names) seen.add(outer);
  }
  return null;
}
