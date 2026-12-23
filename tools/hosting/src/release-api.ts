// リリース（#719）の管理 API の判定。応答は { status, body } で返し、HTTP の形は api.ts が作る。
//
//   GET  /v1/admin/releases                 新しい順のリリース（50 件まで）
//   GET  /v1/admin/releases/<id>            1 件
//   POST /v1/admin/releases                 { "note"?: "…", "entries": [{ "kind": "screen" | "theme" | "app" | "components" | "namedTheme" | "tests" | "locale", "name"?: "…", "hash": "…" }] }
//                                           まとめて公開する（どれか 1 つでも今の下書き・試す版・公開中でなければ何もしない）
//   POST /v1/admin/releases/<id>/rollback   { "note"?: "…" } まとめて戻す

import { isObject } from "./document.ts";
import type { Release, ReleaseStore } from "./release-store.ts";
import { parseLocaleName } from "./locale-entry.ts";
import { APP_ENTRY_PREFIX, COMPONENTS_ENTRY_PREFIX, LOCALE_ENTRY_PREFIX, TESTS_ENTRY_PREFIX, THEME_ENTRY, THEMES_ENTRY_PREFIX } from "./store.ts";

/** 1 つのリリースに入れられる札の数。 */
export const MAX_RELEASE_ENTRIES = 200;
/** リリースのメモの長さ（UTF-16 の長さではなくコードポイントで数える）。 */
export const MAX_RELEASE_NOTE = 500;

const NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const HASH = /^[0-9a-f]{64}$/;
const ID = /^[A-Za-z0-9_-]{8,64}$/;

/** 札の種類。`tests` は画面のテスト（name は画面名。#1159）、`locale` は言語の版（name は `<元の札>@<言語タグ>`。元の札は画面名・`_app.<アプリ名>`・`_components.<束の名前>`。#1626）。 */
export type ReleaseKind = "screen" | "theme" | "app" | "components" | "namedTheme" | "tests" | "locale";

/** API に出すリリースの札（札の名前を、種類と名前に分けて返す）。 */
export interface ReleaseEntryView {
  kind: ReleaseKind;
  name: string | null;
  hash: string | null;
  previousHash: string | null;
}

export interface ReleaseResponse {
  status: number;
  body: Record<string, unknown>;
}

/** 札の名前（store の screens の name）から、種類と名前。 */
export function entryView(key: string): { kind: ReleaseKind; name: string | null } {
  if (key === THEME_ENTRY) return { kind: "theme", name: null };
  if (key.startsWith(APP_ENTRY_PREFIX)) return { kind: "app", name: key.slice(APP_ENTRY_PREFIX.length) };
  if (key.startsWith(COMPONENTS_ENTRY_PREFIX)) return { kind: "components", name: key.slice(COMPONENTS_ENTRY_PREFIX.length) };
  if (key.startsWith(THEMES_ENTRY_PREFIX)) return { kind: "namedTheme", name: key.slice(THEMES_ENTRY_PREFIX.length) };
  if (key.startsWith(TESTS_ENTRY_PREFIX)) return { kind: "tests", name: key.slice(TESTS_ENTRY_PREFIX.length) };
  if (key.startsWith(LOCALE_ENTRY_PREFIX)) return { kind: "locale", name: key.slice(LOCALE_ENTRY_PREFIX.length) };
  return { kind: "screen", name: key };
}

export function releaseView(release: Release): Record<string, unknown> {
  return {
    ...release,
    entries: release.entries.map((entry): ReleaseEntryView => ({ ...entryView(entry.name), hash: entry.hash, previousHash: entry.previousHash })),
  };
}

/** 本文の `note`（無ければ空）。読めなければ null。 */
function parseNote(value: unknown): string | null {
  if (value === undefined) return "";
  if (typeof value !== "string" || [...value].length > MAX_RELEASE_NOTE) return null;
  return value;
}

/**
 * まとめて公開する本文を読む。札は種類と名前で書き、同じ札を 2 回書けない。1 つでも読めなければ全部断る。
 */
export function parseReleaseInput(
  input: Record<string, unknown> | null,
): { ok: true; note: string; entries: Array<{ name: string; hash: string }> } | { ok: false; message: string } {
  if (input === null) return { ok: false, message: "本文は JSON のオブジェクト" };
  const note = parseNote(input.note);
  if (note === null) return { ok: false, message: `note は ${MAX_RELEASE_NOTE} 文字までの文字列` };
  const entries = input.entries;
  if (!Array.isArray(entries) || entries.length === 0 || entries.length > MAX_RELEASE_ENTRIES) {
    return { ok: false, message: `entries は 1〜${MAX_RELEASE_ENTRIES} 個の札の配列` };
  }
  const result: Array<{ name: string; hash: string }> = [];
  const seen = new Set<string>();
  for (const [index, entry] of entries.entries()) {
    if (!isObject(entry)) return { ok: false, message: `entries[${index}] はオブジェクト` };
    const { kind, name, hash } = entry;
    if (typeof hash !== "string" || !HASH.test(hash)) return { ok: false, message: `entries[${index}].hash は sha256 の 16 進 64 文字` };
    let key: string;
    if (kind === "theme") {
      if (name !== undefined) return { ok: false, message: `entries[${index}]: テーマに name は書かない` };
      key = THEME_ENTRY;
    } else if (kind === "screen" || kind === "app" || kind === "components" || kind === "namedTheme" || kind === "tests") {
      if (typeof name !== "string" || !NAME.test(name)) return { ok: false, message: `entries[${index}].name は英数字で始まり、英数字・-・_ の 64 文字まで` };
      key = (kind === "app" ? APP_ENTRY_PREFIX : kind === "components" ? COMPONENTS_ENTRY_PREFIX : kind === "namedTheme" ? THEMES_ENTRY_PREFIX : kind === "tests" ? TESTS_ENTRY_PREFIX : "") + name;
    } else if (kind === "locale") {
      const parsed = typeof name === "string" ? parseLocaleName(name) : null;
      if (parsed === null || parsed.locale === null) return { ok: false, message: `entries[${index}].name は <元の札>@<形をそろえた言語タグ>（元の札は画面名・_app.<アプリ名>・_components.<束の名前>）` };
      key = LOCALE_ENTRY_PREFIX + (name as string);
    } else {
      return { ok: false, message: `entries[${index}].kind は screen・theme・app・components・namedTheme・tests・locale のどれか` };
    }
    if (seen.has(key)) return { ok: false, message: `entries[${index}]: 同じ札が 2 回ある` };
    seen.add(key);
    result.push({ name: key, hash });
  }
  return { ok: true, note, entries: result };
}

/**
 * `/v1/admin/releases` の下の要求を判定する。`id` と `action` はパスの続き、`input` は POST の本文（読めなければ null）、
 * `newId` は新しいリリースの ID。
 */
export async function releaseRoute(
  releases: ReleaseStore,
  method: string,
  id: string | undefined,
  action: string | undefined,
  readInput: () => Promise<Record<string, unknown> | null>,
  context: { actor: string; now: string; newId: string },
): Promise<ReleaseResponse> {
  const fail = (status: number, error: string, message: string, extra: Record<string, unknown> = {}): ReleaseResponse => ({ status, body: { error, message, ...extra } });
  if (id === undefined) {
    if (method === "GET") return { status: 200, body: { releases: (await releases.list()).map(releaseView) } };
    if (method !== "POST") return fail(405, "methodNotAllowed", "GET か POST だけ");
    const parsed = parseReleaseInput(await readInput());
    if (!parsed.ok) return fail(400, "invalidRelease", parsed.message);
    const result = await releases.publish(context.newId, parsed.entries, parsed.note, context.actor, context.now);
    if (!result.ok) {
      const conflicts = result.reason === "conflict" ? result.names.map(entryView) : [];
      return fail(409, "conflict", "下書きが変わった・無い札がある（読み直してから公開する）。何も公開していない", { conflicts });
    }
    console.info("リリースを公開した", JSON.stringify({ id: context.newId, entries: parsed.entries.length, actor: context.actor }));
    return { status: 201, body: { release: releaseView(result.release) } };
  }
  if (!ID.test(id)) return fail(404, "notFound", "そのリリースは無い");
  if (action === undefined) {
    if (method !== "GET") return fail(405, "methodNotAllowed", "GET だけ");
    const release = await releases.get(id);
    return release === null ? fail(404, "notFound", "そのリリースは無い") : { status: 200, body: { release: releaseView(release) } };
  }
  if (action !== "rollback") return fail(404, "notFound", "その API は無い");
  if (method !== "POST") return fail(405, "methodNotAllowed", "POST だけ");
  const input = await readInput();
  const note = input === null ? null : parseNote(input.note);
  if (note === null) return fail(400, "invalidRelease", `本文は JSON のオブジェクトで、note は ${MAX_RELEASE_NOTE} 文字までの文字列`);
  const result = await releases.rollback(context.newId, id, note, context.actor, context.now);
  if (!result.ok) {
    if (result.reason === "notFound") return fail(404, "notFound", "そのリリースは無い");
    if (result.reason === "reverted") return fail(409, "alreadyReverted", "このリリースはもう戻してある");
    return fail(409, "conflict", "リリースの後に公開し直した・消した札があるので戻せない。何も戻していない", { conflicts: result.names.map(entryView) });
  }
  console.info("リリースを戻した", JSON.stringify({ id: context.newId, reverts: id, actor: context.actor }));
  return { status: 201, body: { release: releaseView(result.release) } };
}
