// 版の正本（D1）を、Git に置けるファイルの並びに書き出す（#720）。書き出しは一方向で、Git から D1 へは取り込まない。
//
//   index.json                         札ごとの下書き・公開中のハッシュ・更新時刻・試す版と、新しい順のリリース
//   screens/<名前>.draft.json          画面の下書き（.published.json は公開中。下書きと同じ版でも両方置く）
//   theme.draft.json・theme.published.json
//   apps/<名前>.draft.json・apps/<名前>.published.json
//   screen-tests/<画面名>.draft.json・….published.json  画面のテスト（jsonui-test.jar が読むファイルと同じ形。#1159）
//   screen-locales/<元の札>@<言語タグ>.draft.json・….published.json  言語の版（#1626。元の札は画面名・_app.<アプリ名>・_components.<束の名前>）
//   translations/<言語タグ>.draft.json  エディタの翻訳の画面の訳の表（#1626。公開しない）
//   board.json                         エディタのキャンバスの枠の位置
//   meta.json                          エディタで画面・部品の束を整理する情報（タグ・公開期間・アーカイブ。#999）
//
// 中身は 2 字下げで整形する（Git の差分で読めるように）。整形を外して詰めた JSON（JSON.stringify）は保存した本文と同じなので、
// 下書きの API にそのまま送れば同じハッシュになる。名前の順に並べ、同じ D1 からはいつも同じバイト列を作る。

import { isRecord } from "../../editor/src/json.ts";
import type { EntryMeta } from "./meta.ts";
import { metaView } from "./meta.ts";
import { releaseView } from "./release-api.ts";
import { APP_ENTRY_PREFIX, COMPONENTS_ENTRY_PREFIX, LOCALE_ENTRY_PREFIX, TESTS_ENTRY_PREFIX, THEME_ENTRY, THEMES_ENTRY_PREFIX, TRANSLATIONS_ENTRY_PREFIX, type Rollout, type Screen, type Store } from "./store.ts";

/** 書き出すファイル 1 つ（`path` は `/` 区切りの相対パス）。 */
export interface ExportFile {
  path: string;
  text: string;
}

/** 書き出しに入れるリリースの数（新しい順）。 */
export const EXPORT_RELEASES = 1000;

const pretty = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

/** 札の名前から、書き出すファイルの頭（`screens/home`・`theme`・`apps/shop`・`components/shop`）。 */
export function exportBase(name: string): string {
  if (name === THEME_ENTRY) return "theme";
  if (name.startsWith(APP_ENTRY_PREFIX)) return `apps/${name.slice(APP_ENTRY_PREFIX.length)}`;
  if (name.startsWith(COMPONENTS_ENTRY_PREFIX)) return `components/${name.slice(COMPONENTS_ENTRY_PREFIX.length)}`;
  if (name.startsWith(THEMES_ENTRY_PREFIX)) return `themes/${name.slice(THEMES_ENTRY_PREFIX.length)}`;
  if (name.startsWith(TESTS_ENTRY_PREFIX)) return `screen-tests/${name.slice(TESTS_ENTRY_PREFIX.length)}`;
  if (name.startsWith(LOCALE_ENTRY_PREFIX)) return `screen-locales/${name.slice(LOCALE_ENTRY_PREFIX.length)}`;
  if (name.startsWith(TRANSLATIONS_ENTRY_PREFIX)) return `translations/${name.slice(TRANSLATIONS_ENTRY_PREFIX.length)}`;
  return `screens/${name}`;
}

/**
 * 書き出しの元になる D1 の中身。Worker（`/v1/export`）は札・試す版・リリース・枠の位置（`exportIndex`、`bodies` は空）と、
 * 本文を数個ずつ（`?bodies=<ハッシュ>,…`、`exportBodies`）に分けて返す。1 回の応答を小さく保ち、Worker のメモリ・CPU の
 * 上限に、画面の数が増えても届かないように。整形（`exportFiles`）は受け取った側（GitHub Actions）で行う。本文は保存したとおりの文字列。
 */
export interface ExportDump {
  entries: Screen[];
  /** ハッシュ → 保存した本文。札が下書き・公開中として指しているものだけ。 */
  bodies: Record<string, string>;
  rollouts: Record<string, Rollout>;
  releases: Array<Record<string, unknown>>;
  positions: Record<string, { x: number; y: number }>;
  /** 整理の情報（#999）。これを足す前の Worker は返さないので、無くてもよい。 */
  meta?: Record<string, EntryMeta>;
}

/** 1 回の要求で返す本文の数（本文は 1 つ 256KB まで、下書きと公開中で 2 倍まで見込んでも 1 回 10MB 程度）。 */
export const EXPORT_BODIES_PER_REQUEST = 20;
const HASH = /^[0-9a-f]{64}$/;

/** 本文を除いた中身を読む（問い合わせは札の数によらず 6 回）。 */
export async function exportIndex(store: Store): Promise<ExportDump> {
  const [entries, rollouts, releases, positions, meta] = await Promise.all([
    store.listEntries(),
    store.allRollouts(),
    store.releases.list(EXPORT_RELEASES),
    store.boardPositions(),
    store.meta.all(),
  ]);
  return {
    entries,
    bodies: {},
    rollouts: Object.fromEntries(rollouts),
    releases: releases.map(releaseView),
    positions: Object.fromEntries(positions.map((row) => [row.name, { x: row.x, y: row.y }])),
    meta: metaView(meta),
  };
}

/** `?bodies=` の値（`,` 区切りのハッシュ）を読む。形が違う・多すぎるときは null。 */
export function parseBodiesQuery(value: string): string[] | null {
  const hashes = [...new Set(value.split(","))];
  if (hashes.length === 0 || hashes.length > EXPORT_BODIES_PER_REQUEST || !hashes.every((hash) => HASH.test(hash))) return null;
  return hashes;
}

/** 札が指している本文のうち `hashes` のもの。 */
export async function exportBodies(store: Store, hashes: readonly string[]): Promise<Record<string, string>> {
  return Object.fromEntries(await store.entryBodies(hashes));
}

/** 札が指しているハッシュ（本文を取りに行く分。重複なし、名前の順）。 */
export function referencedHashes(dump: ExportDump): string[] {
  const hashes = new Set<string>();
  for (const entry of dump.entries) for (const hash of [entry.draftHash, entry.publishedHash]) if (hash !== null) hashes.add(hash);
  return [...hashes].sort();
}

/** `exportIndex` と本文を、受け取った側と同じ手順で合わせる（テストと、Worker を通さない読み方で使う）。 */
export async function exportDump(store: Store): Promise<ExportDump> {
  const dump = await exportIndex(store);
  const hashes = referencedHashes(dump);
  for (let i = 0; i < hashes.length; i += EXPORT_BODIES_PER_REQUEST) {
    Object.assign(dump.bodies, await exportBodies(store, hashes.slice(i, i + EXPORT_BODIES_PER_REQUEST)));
  }
  return dump;
}

/** 読んだ中身をファイルの並びにする（名前の順。同じ中身からはいつも同じバイト列）。 */
export function exportFiles(dump: ExportDump): ExportFile[] {
  const files: ExportFile[] = [];
  const index: Array<Record<string, unknown>> = [];
  for (const entry of dump.entries) {
    const base = exportBase(entry.name);
    const rollout = entry.name.startsWith("_") ? undefined : dump.rollouts[entry.name];
    index.push({ file: base, draftHash: entry.draftHash, publishedHash: entry.publishedHash, updatedAt: entry.updatedAt, ...(rollout === undefined ? {} : { rollout }) });
    for (const [suffix, hash] of [["draft", entry.draftHash], ["published", entry.publishedHash]] as const) {
      if (hash === null) continue;
      const body = dump.bodies[hash];
      // 札が指す中身は消さないので無いはずはないが、無ければ index のハッシュだけを残す。
      if (body !== undefined) files.push({ path: `${base}.${suffix}.json`, text: pretty(JSON.parse(body)) });
    }
  }
  files.push({ path: "index.json", text: pretty({ entries: index, releases: dump.releases }) });
  files.push({ path: "board.json", text: pretty({ positions: dump.positions }) });
  if (dump.meta !== undefined) files.push({ path: "meta.json", text: pretty({ meta: dump.meta }) });
  return files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

export async function exportSnapshot(store: Store): Promise<ExportFile[]> {
  return exportFiles(await exportDump(store));
}

/**
 * 札の名前（画面名・`_theme`・`_app.<アプリ名>`・`_components.<束の名前>`・`_themes.<テーマの名前>`・`_tests.<画面名>`・
 * `_locale.<元の札>@<言語タグ>`・`_translations.<言語タグ>`）。ファイルのパスになるので、受け取った側でも確かめる。
 */
const ENTRY_NAME = /^(_theme|(_app\.|_components\.|_themes\.|_tests\.)?[A-Za-z0-9][A-Za-z0-9_-]{0,63}|_locale\.(_app\.|_components\.)?[A-Za-z0-9][A-Za-z0-9_-]{0,63}@[A-Za-z][A-Za-z0-9-]{1,63}|_translations\.[A-Za-z][A-Za-z0-9-]{1,63})$/;

const isHash = (value: unknown) => value === null || typeof value === "string";

/** Worker から受け取った JSON が ExportDump の形か（札の名前がパスとして安全かも見る）。 */
export function isExportDump(value: unknown): value is ExportDump {
  if (!isRecord(value) || !Array.isArray(value.entries) || !isRecord(value.bodies) || !isRecord(value.rollouts) || !Array.isArray(value.releases) || !isRecord(value.positions)) {
    return false;
  }
  const entriesOk = value.entries.every(
    (entry) => isRecord(entry) && typeof entry.name === "string" && ENTRY_NAME.test(entry.name) && isHash(entry.draftHash) && isHash(entry.publishedHash) && typeof entry.updatedAt === "string",
  );
  const metaOk = value.meta === undefined || isRecord(value.meta);
  return entriesOk && metaOk && Object.values(value.bodies).every((body) => typeof body === "string");
}
