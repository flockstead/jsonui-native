// 保存・公開・配信の HTTP API。経路の判定と応答の形だけを持ち、保存先・認証・時刻は外から渡す。
//
// 配信（誰でも読める・GET だけ）:
//   GET /v1/manifest                     公開中の全画面の { screens: { name: { hash, version } } }（テーマを公開していれば theme: { hash }、
//                                        アプリの骨格を公開していれば apps: { name: { hash, version } }、部品の束を公開していれば
//                                        components: { name: { hash, version } }、名前付きのテーマを公開していれば themes: { name: { hash, version } } も）
//   GET /v1/screens/<name>               公開中の画面 JSON（?channel=draft と Authorization: Bearer <プレビュー用トークン> で下書き）。
//                                        試す版（段階的な公開）があれば、条件に合う端末にはそちらを返す（見出しは src/rollout.ts）。
//                                        どちらを返したかは応答の X-JsonUI-Variant（published / rollout）。
//                                        X-JsonUI-Library-Version（アプリのライブラリの版 x.y.z）を送ると、その版で読めない版の代わりに
//                                        読める一番新しい公開済みの版を返す（X-JsonUI-Variant: fallback。無ければ 406 libraryTooOld。#1068）。
//                                        画面は、そのアプリに配る部品の束の版に使う部品が揃う版から選ぶ（#1083）。
//                                        骨格・部品の束・テーマも同じ。
//                                        言語の版（#1626）があれば ?locale= か Accept-Language で選ぶ（src/locale.ts。Content-Language・Vary: Accept-Language。
//                                        骨格・部品の束も同じ）
//   GET /v1/apps/<name>                  公開中のアプリの骨格（仕様 18 節の JSON。?channel=draft はプレビュー用トークンで下書き）
//   GET /v1/components/<name>            公開中の部品の束（仕様 1.6 節の JSON。?channel=draft はプレビュー用トークンで下書き）
//   GET /v1/theme                        公開中のテーマ（仕様 15 節の JSON。?channel=draft はプレビュー用トークンで下書き）
//   GET /v1/themes/<name>                公開中の名前付きのテーマ（骨格の theme が指す。?channel=draft はプレビュー用トークンで下書き）
//   GET /v1/blobs/<sha256>.json          公開されたことのある版の中身（不変）
//   GET /v1/demo/...                     見本のアプリが読む架空の商品の API と見本の画像・動画（src/demo/demo.ts）
// 管理（Access の署名が要る）:
//   GET  /v1/admin/me                    ログイン中の人
//   GET  /v1/admin/screens               全画面の札
//   GET  /v1/admin/screens/<name>        札・下書きの中身・履歴（?published=1 で公開中の版の中身 published も）
//   PUT  /v1/admin/screens/<name>/draft  下書きを保存（本文は画面ドキュメント。If-Match: "<今の下書きのハッシュ>" で上書きを防ぐ。
//                                        まだ無い名前の最初の保存は If-None-Match: * で、もうあれば 412）
//   POST /v1/admin/screens/<name>/publish   { "hash": 今の下書きのハッシュ }
//   POST /v1/admin/screens/<name>/rollback  { "hash": 過去に公開した版のハッシュ }（試す版も止める）
//   PUT  /v1/admin/screens/<name>/rollout   { "hash": 今の下書きか今の試す版, "percent": 1〜100, "minAppVersion"?: "1.2", "platforms"?: ["ios"] }
//                                        試す版を置く・条件を変える。公開（publish）に今の試す版のハッシュを渡すと、全員に広げて試す版は止まる
//   DELETE /v1/admin/screens/<name>/rollout 試す版を止める
//   DELETE /v1/admin/screens/<name>      { "hash": 今の下書きのハッシュ } 画面を消す（配信からも消える。中身と履歴は残す）
//   GET  /v1/admin/theme                 テーマの札・下書きの中身・履歴（まだ無ければ 404）
//   PUT  /v1/admin/theme/draft           テーマの下書きを保存（If-Match は画面と同じ）
//   POST /v1/admin/theme/publish         { "hash": 今の下書きのハッシュ }
//   POST /v1/admin/theme/rollback        { "hash": 過去に公開した版のハッシュ }
//   GET  /v1/admin/apps                  アプリの骨格の札の一覧
//   GET  /v1/admin/apps/<name>           札・下書きの中身・履歴。PUT …/draft・POST …/publish・POST …/rollback・DELETE は画面と同じ
//   GET  /v1/admin/components            部品の束の札の一覧
//   GET  /v1/admin/components/<name>     札・下書きの中身・履歴。PUT …/draft・POST …/publish・POST …/rollback・DELETE は画面と同じ
//   GET  /v1/admin/themes                名前付きのテーマの札の一覧
//   GET  /v1/admin/themes/<name>         札・下書きの中身・履歴。PUT …/draft・POST …/publish・POST …/rollback・DELETE は画面と同じ
//   GET  /v1/admin/tests                 画面のテスト（#1159。本文は {"screen": 画面名, "tests": [テスト…]}）の札の一覧
//   GET  /v1/admin/tests/<screen>        札・下書きの中身・履歴。PUT …/draft・POST …/publish・POST …/rollback・DELETE は画面と同じ。
//                                        アプリには配らない（/v1/… の配信と manifest に出さない）
//   GET  /v1/admin/releases              リリース（いくつかの札をまとめて公開・戻す。#719）の一覧。POST でまとめて公開、
//                                        GET …/<id> で 1 件、POST …/<id>/rollback でまとめて戻す（src/release-api.ts）
//   GET  /v1/admin/locales               言語の版（#1626）の札の一覧。…/locales/<元の札>@<言語タグ>（元の札は画面名・_app.<アプリ名>・
//                                        _components.<束の名前>）は画面と同じく GET・PUT …/draft・POST …/publish・POST …/rollback・DELETE
//                                        （元の札が無ければ下書きを置けない）
//   GET  /v1/admin/translations          訳の表（#1626。エディタの翻訳の画面が使う）の札の一覧。…/translations/<言語タグ> は GET・
//                                        PUT …/draft・DELETE（公開しない・アプリに配らない）
//   POST /v1/admin/preview-tokens        下書きを読むトークンを発行
//   GET  /v1/admin/board                 キャンバスの枠の位置 { positions: { name: { x, y } } }（エディタだけが使う）
//   PUT  /v1/admin/board/positions       枠の位置をまとめて書く（本文は { positions: { name: { x, y } } }。書かなかった画面・無い画面は書かない）
//   GET  /v1/admin/meta                  画面・部品の束の整理の情報 { meta: { 札の名前: { tags, startsAt, endsAt, archivedAt, actor, updatedAt } } }
//                                        （#999。エディタだけが使う。部品の束は _components.<名前>）
//   PUT  /v1/admin/meta                  まとめて書く（本文は { meta: { 札の名前: { tags?, startsAt?, endsAt?, archived? } } }。
//                                        書いた項目だけを変える。無い札は書かない。src/meta.ts）

import { checkApp, checkComponentLibrary, checkDocument, checkScreenTests, checkTheme, checkTranslations, isObject, MAX_APP_BYTES, MAX_COMPONENT_LIBRARY_BYTES, MAX_DOCUMENT_BYTES, MAX_SCREEN_TESTS_BYTES, MAX_THEME_BYTES, MAX_TRANSLATIONS_BYTES, sha256Hex, type CheckedDocument } from "./document.ts";
import type { AuthResult } from "./access.ts";
import { byteRange, demoImage, demoRoute, demoVideo } from "./demo/demo.ts";
import { BASE_LIBRARY_VERSION, compareLibraryVersions, parseLibraryVersion } from "../../editor/src/release-library.ts";
import { MAX_META_BYTES, metaView, parseMetaPatches } from "./meta.ts";
import { releaseRoute } from "./release-api.ts";
import { inRollout, parseRolloutInput, rolloutClient } from "./rollout.ts";
import { componentNamesOf, libraryComponentsUsedBy } from "./component-match.ts";
import { matchLocale, normalizeLocale } from "./locale.ts";
import { parseLocaleName } from "./locale-entry.ts";
import { APP_ENTRY_PREFIX, COMPONENTS_ENTRY_PREFIX, localeEntryName, TESTS_ENTRY_PREFIX, THEME_ENTRY, THEMES_ENTRY_PREFIX, TRANSLATIONS_ENTRY_PREFIX, type Blob, type Screen, type Store } from "./store.ts";

/** 画面名。英数字で始まり、英数字・`-`・`_` の 64 文字まで（保存先の名前や URL にそのまま入れても安全な文字だけ）。 */
export const SCREEN_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const HASH = /^[0-9a-f]{64}$/;
/** プレビュー用トークンの有効期間。 */
export const PREVIEW_TOKEN_TTL_MS = 24 * 60 * 60 * 1000;
/** 一度に書ける枠の位置の数。 */
export const MAX_BOARD_POSITIONS = 500;
/** 枠の位置の座標の絶対値の上限（キャンバスの外へ飛ばした値・桁あふれを入れない）。 */
export const MAX_BOARD_COORDINATE = 10_000_000;
/** 枠の位置の本文の大きさの上限。 */
const MAX_BOARD_BYTES = 64 * 1024;

/** 見本の API の応答をキャッシュしてよい秒数（中身は置き直したときだけ変わる）。 */
export const DEMO_MAX_AGE = 300;

/** 公開中の画面と manifest をキャッシュしてよい秒数。公開が端末に届くまでの遅れの上限になる。 */
export const PUBLISHED_MAX_AGE = 30;

export interface ApiDeps {
  store: Store;
  /** 管理 API のリクエストの送り主を確かめる。 */
  authenticate(request: Request): Promise<AuthResult>;
  now(): number;
  randomBytes(length: number): Uint8Array;
  /**
   * 元の版（言語を付けずに作った画面）の言語（#1626）。書けば、その言語を望む端末にも元の版を返す（`ja, en` を望む端末に、
   * 日本語で作った元の版があるのに英語の版を返さない）。無ければ元の版は「どの言語の版も合わないとき」だけ返す。
   */
  baseLocale?: string | null;
}

type Handler = (request: Request) => Promise<Response>;

const PUBLIC_CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, If-None-Match, X-JsonUI-Schema, Range, X-JsonUI-Bucket, X-JsonUI-App-Version, X-JsonUI-Platform, X-JsonUI-Library-Version, Accept-Language",
  "Access-Control-Expose-Headers": "ETag, Accept-Ranges, Content-Range, Content-Length, Content-Language, X-JsonUI-Variant",
};

function json(status: number, value: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers },
  });
}

function error(status: number, code: string, message: string, extra: Record<string, unknown> = {}, headers: Record<string, string> = {}): Response {
  return json(status, { error: code, message, ...extra }, headers);
}

/**
 * `If-None-Match` が今の版 `etag` に合うか（RFC 9110 13.1.2 の弱い比較）。カンマで並べたどれかが合えばよく、`W/` は外して比べ、
 * `*` は今の版があれば合う（途中の CDN・プロキシが ETag を `W/` に弱めても 304 にする。#519）。
 */
function noneMatch(header: string | null, etag: string): boolean {
  if (header === null) return false;
  if (header.trim() === "*") return true;
  return header.split(",").some((value) => value.trim().replace(/^W\//, "") === etag);
}

/** 中身をそのまま返す（保存した本文の文字列を変えない。ハッシュと一致させるため）。 */
function body(text: string, hash: string, cacheControl: string, request: Request, headers: Record<string, string>): Response {
  const etag = `"${hash}"`;
  const common = { ETag: etag, "Cache-Control": cacheControl, ...headers };
  if (noneMatch(request.headers.get("If-None-Match"), etag)) return new Response(null, { status: 304, headers: common });
  return new Response(text, { status: 200, headers: { "Content-Type": "application/json; charset=utf-8", ...common } });
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** 本文を最大 `limit` バイトまで読む。超えたら途中でやめて null（Content-Length の無い要求でも全部は読まない）。 */
async function readTextLimited(request: Request, limit: number): Promise<string | null> {
  if (request.body === null) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

async function readJsonObject(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const value: unknown = await request.json();
    return isObject(value) ? value : null;
  } catch {
    return null;
  }
}

/**
 * 画面の版が、ライブラリの版が `readable` で読めるアプリに配る部品の束（束ごとに公開中か、読める一番新しい公開済みの版）と
 * 揃うかを決める（#1083）。読める版の無い束は 406 で配らないので、その部品は揃わない。
 * 突き合わせるのは、配信している束のどれかの公開済みの版が定義したことのある名前だけ（アプリが同梱した束の部品・定義の無い部品は
 * 配信の束と関係が無いので見ない）。本文の読めない束の版は読み飛ばす（束の取得でもその版は配らない）。
 */
function componentFit(
  libraries: ReadonlyArray<{ name: string; hash: string; minLibrary: string | null }>,
  readable: (min: string | null) => boolean,
  store: Store,
): (candidate: Blob) => Promise<{ fits: true } | { fits: false; missing: string[] }> {
  let served: Promise<Set<string>> | null = null;
  let known: Promise<Set<string>> | null = null;
  const namesIn = async (hash: string, into: Set<string>) => {
    const blob = await store.getBlob(hash);
    for (const name of (blob === null ? null : componentNamesOf(blob.body)) ?? []) into.add(name);
  };
  const servedNames = async () => {
    const names = new Set<string>();
    for (const entry of libraries) {
      const hash = readable(entry.minLibrary) ? entry.hash : (await store.publishedVersions(entry.name)).find((v) => readable(v.minLibrary))?.hash;
      if (hash !== undefined) await namesIn(hash, names);
    }
    return names;
  };
  // 束から消えた部品も「配信の束の部品」として数えるため、公開済みの版（束ごとに 50 版まで）を全部見る。要るときだけ読む。
  const knownNames = async () => {
    const names = new Set<string>();
    for (const entry of libraries) {
      await namesIn(entry.hash, names);
      for (const version of await store.publishedVersions(entry.name)) await namesIn(version.hash, names);
    }
    return names;
  };
  return async (candidate) => {
    const used = libraryComponentsUsedBy(candidate.body);
    if (used === null || used.size === 0) return { fits: true };
    served ??= servedNames();
    const have = await served;
    const absent = [...used].filter((name) => !have.has(name));
    if (absent.length === 0) return { fits: true };
    known ??= knownNames();
    const all = await known;
    const missing = absent.filter((name) => all.has(name)).sort();
    return missing.length === 0 ? { fits: true } : { fits: false, missing };
  };
}

export function createApi(deps: ApiDeps): Handler {
  const { store } = deps;
  const iso = () => new Date(deps.now()).toISOString();

  async function previewAllowed(request: Request): Promise<boolean> {
    const match = /^Bearer ([A-Za-z0-9_-]{16,128})$/.exec(request.headers.get("Authorization") ?? "");
    if (match === null) return false;
    return store.isPreviewTokenValid(await sha256Hex(match[1] as string), iso());
  }

  /**
   * 公開中の版のある札の { 名前: { hash, version } }（manifest の apps・components・themes）。`prefix` の札に公開中の言語の版が
   * あれば locales も付ける（#1626）。
   */
  async function publishedOf(entries: Screen[], locales: ReadonlyMap<string, string[]> = new Map(), prefix = ""): Promise<Record<string, { hash: string; version: number; locales?: string[] }>> {
    const out: Record<string, { hash: string; version: number; locales?: string[] }> = {};
    for (const entry of entries) {
      const blob = entry.publishedHash === null ? null : await store.getBlob(entry.publishedHash);
      const tags = locales.get(prefix + entry.name);
      if (entry.publishedHash !== null && blob !== null) out[entry.name] = { hash: entry.publishedHash, version: blob.version, ...(tags === undefined ? {} : { locales: tags }) };
    }
    return out;
  }

  async function publicRoute(request: Request, path: string[]): Promise<Response> {
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: PUBLIC_CORS });
    if (request.method !== "GET" && request.method !== "HEAD") {
      return error(405, "methodNotAllowed", "配信 API は読み取り専用", {}, { ...PUBLIC_CORS, Allow: "GET, HEAD, OPTIONS" });
    }
    const [head, second, ...rest] = path;
    if (head === "manifest" && second === undefined) {
      // 試す版のある画面は rollout: true（hash は公開中の版で、端末によっては別の版が返る。ハッシュだけで取り直しを省かない）。
      // 公開中の言語の版のある画面は locales（hash は元の版で、端末の言語によっては別の版が返る。#1626）。
      const screens: Record<string, { hash: string; version: number; rollout?: true; locales?: string[] }> = {};
      const rollouts = await store.rolloutNames();
      const locales = new Map<string, string[]>();
      for (const entry of await store.listLocales()) {
        const parsed = parseLocaleName(entry.name);
        if (entry.publishedHash === null || parsed === null || parsed.locale === null) continue;
        locales.set(parsed.base, [...(locales.get(parsed.base) ?? []), parsed.locale]);
      }
      for (const row of await store.listPublished()) {
        const tags = locales.get(row.name);
        screens[row.name] = {
          hash: row.hash, version: row.version, ...(rollouts.has(row.name) ? { rollout: true as const } : {}), ...(tags === undefined ? {} : { locales: tags }),
        };
      }
      const theme = (await store.getScreen(THEME_ENTRY))?.publishedHash ?? null;
      // 骨格・部品の束も、公開中の言語の版があれば locales（#1626）。
      const apps = await publishedOf(await store.listApps(), locales, APP_ENTRY_PREFIX);
      const components = await publishedOf(await store.listComponentLibraries(), locales, COMPONENTS_ENTRY_PREFIX);
      const themes = await publishedOf(await store.listThemes());
      const text = JSON.stringify({
        screens,
        ...(theme === null ? {} : { theme: { hash: theme } }),
        ...(Object.keys(apps).length === 0 ? {} : { apps }),
        ...(Object.keys(components).length === 0 ? {} : { components }),
        ...(Object.keys(themes).length === 0 ? {} : { themes }),
      });
      return body(text, await sha256Hex(text), `public, max-age=${PUBLISHED_MAX_AGE}`, request, PUBLIC_CORS);
    }
    const isTheme = head === "theme" && second === undefined;
    const isApp = head === "apps" && second !== undefined && rest.length === 0;
    const isLibrary = head === "components" && second !== undefined && rest.length === 0;
    const isNamedTheme = head === "themes" && second !== undefined && rest.length === 0;
    // 段階的な公開を持たない札（テーマ・骨格・部品の束・名前付きのテーマ）。
    const plain = isTheme || isApp || isLibrary || isNamedTheme;
    if (plain || (head === "screens" && second !== undefined && rest.length === 0)) {
      const missing = isTheme ? "テーマは公開されていない" : isApp ? "そのアプリは無い" : isLibrary ? "その部品の束は無い" : isNamedTheme ? "そのテーマは無い" : "その画面は無い";
      if (!isTheme && !SCREEN_NAME.test(second as string)) return error(404, "notFound", missing, {}, PUBLIC_CORS);
      const prefix = isApp ? APP_ENTRY_PREFIX : isLibrary ? COMPONENTS_ENTRY_PREFIX : isNamedTheme ? THEMES_ENTRY_PREFIX : "";
      let entry = isTheme ? THEME_ENTRY : prefix + (second as string);
      const url = new URL(request.url);
      const channel = url.searchParams.get("channel") ?? "published";
      if (channel !== "published" && channel !== "draft") {
        return error(400, "invalidChannel", "channel は published か draft", {}, PUBLIC_CORS);
      }
      if (channel === "draft" && !(await previewAllowed(request))) {
        return error(401, "previewTokenRequired", "下書きを読むにはプレビュー用のトークンが要る", {}, PUBLIC_CORS);
      }
      const headers: Record<string, string> = { ...PUBLIC_CORS };
      // 言語の版（#1626。仕様 16 節）。?locale= か Accept-Language で選び、合わなければ元の版。元の版が無ければ言語の版も返さない。
      // 言語の版を持てるのは画面・骨格・部品の束（テーマは持たない）。
      let localized = false;
      const localeBase = isApp || isLibrary || !plain ? entry : null;
      if (localeBase !== null) {
        const available = await store.localesOf(localeBase, channel);
        if (available.length > 0) {
          const base = deps.baseLocale == null ? null : normalizeLocale(deps.baseLocale);
          const candidates = base === null || available.includes(base) ? available : [...available, base].sort();
          const chosen = matchLocale(candidates, url.searchParams.get("locale"), request.headers.get("Accept-Language"));
          const baseScreen = await store.getScreen(localeBase);
          if (chosen !== null && available.includes(chosen) && (channel === "draft" ? baseScreen?.draftHash : baseScreen?.publishedHash) != null) {
            entry = localeEntryName(localeBase, chosen);
            localized = true;
          }
          const language = localized ? chosen : base;
          if (language !== null) headers["Content-Language"] = language;
          // 見出しで中身が変わるので、共有のキャッシュを言語ごとに分ける。
          headers.Vary = "Accept-Language";
        }
      }
      const screen = await store.getScreen(entry);
      let hash = channel === "draft" ? screen?.draftHash : screen?.publishedHash;
      let cache = channel === "draft" ? "private, no-store" : `public, max-age=${PUBLISHED_MAX_AGE}`;
      // 段階的な公開は画面だけ（テーマ・骨格・部品の束は持たない）。公開中の版が無ければ試す版も返さない。言語の版は試す版を持たない。
      if (channel === "published" && !plain && !localized && hash != null) {
        const rollout = await store.getRollout(entry);
        const chosen = rollout !== null && (await inRollout(entry, rollout, rolloutClient(request.headers)));
        if (chosen) hash = rollout.hash;
        headers["X-JsonUI-Variant"] = chosen ? "rollout" : "published";
        if (rollout !== null) {
          // 端末ごとに中身が変わるので、共有のキャッシュ（CDN・途中のプロキシ）に置かせない。端末のキャッシュは公開中と同じ秒数。
          cache = `private, max-age=${PUBLISHED_MAX_AGE}`;
          const rolloutVary = "X-JsonUI-Bucket, X-JsonUI-App-Version, X-JsonUI-Platform";
          headers.Vary = headers.Vary === undefined ? rolloutVary : `${headers.Vary}, ${rolloutVary}`;
        }
      }
      let blob = hash == null ? null : await store.getBlob(hash);
      if (hash == null || blob === null) return error(404, "notFound", missing, {}, PUBLIC_CORS);
      if (channel === "published") {
        // 古いライブラリのアプリには、読める一番新しい公開済みの版を返す（#1068）。下書きは見るためのものなので選ばない。
        // 画面は、使う束の部品がそのアプリに配る部品の束の版に揃う版から選ぶ（束だけ古い版に戻って部品が欠ける・画面だけ
        // 古い版に戻って今の束に無い部品を使う、の食い違いを避ける。#1083）。骨格・テーマとの組み合わせは見ない。
        // 応答は版ごとに 1 つに決まるので、共有のキャッシュに置いてよい（Vary で分ける）。
        headers.Vary = headers.Vary === undefined ? "X-JsonUI-Library-Version" : `${headers.Vary}, X-JsonUI-Library-Version`;
        const library = request.headers.get("X-JsonUI-Library-Version")?.trim() ?? "";
        const readable = (min: string | null): boolean => compareLibraryVersions(min ?? BASE_LIBRARY_VERSION, library) <= 0;
        if (parseLibraryVersion(library) !== null) {
          const libraries = plain ? [] : await store.publishedComponentLibraries();
          const librariesFallBack = libraries.some((entry) => !readable(entry.minLibrary));
          if (!readable(blob.minLibrary) || librariesFallBack) {
            // 束のどれかが古い版に戻るか、画面が古い版に戻るときだけ、配る束の部品と突き合わせる（本文を読むので）。
            const fit = plain ? null : componentFit(libraries, readable, store);
            let missing: string[] = [];
            const fits = async (candidate: Blob): Promise<boolean> => {
              if (fit === null) return true;
              const result = await fit(candidate);
              if (!result.fits && missing.length === 0) missing = result.missing;
              return result.fits;
            };
            if (!readable(blob.minLibrary) || !(await fits(blob))) {
              let chosen: { hash: string; blob: Blob } | null = null;
              for (const version of await store.publishedVersions(entry)) {
                if (!readable(version.minLibrary)) continue;
                const candidate = await store.getBlob(version.hash);
                if (candidate !== null && (await fits(candidate))) {
                  chosen = { hash: version.hash, blob: candidate };
                  break;
                }
              }
              if (chosen === null) {
                delete headers["X-JsonUI-Variant"];
                // 部品が揃わないせいなら、どの部品か（reason: componentsMissing）。minLibrary は画面の今の版が要る版のまま。
                if (missing.length > 0) {
                  return error(406, "libraryTooOld", `ライブラリ ${library} のアプリに配る部品の束で、使う部品（${missing.join("・")}）が揃う公開済みの版が無い`, { minLibrary: blob.minLibrary ?? BASE_LIBRARY_VERSION, reason: "componentsMissing", missing }, headers);
                }
                return error(406, "libraryTooOld", `ライブラリ ${library} で読める公開済みの版が無い（今の版はライブラリ ${blob.minLibrary ?? BASE_LIBRARY_VERSION} から）`, { minLibrary: blob.minLibrary ?? BASE_LIBRARY_VERSION }, headers);
              }
              hash = chosen.hash;
              blob = chosen.blob;
              headers["X-JsonUI-Variant"] = "fallback";
            }
          }
        }
      }
      return body(blob.body, hash, cache, request, headers);
    }
    if (head === "blobs" && second !== undefined && rest.length === 0) {
      const hash = second.endsWith(".json") ? second.slice(0, -".json".length) : "";
      // 下書きだけの版は返さない（ハッシュが漏れても、公開前の中身は読めない）。
      const blob = HASH.test(hash) && (await store.wasPublished(hash)) ? await store.getBlob(hash) : null;
      if (blob === null) return error(404, "notFound", "その版は無い", {}, PUBLIC_CORS);
      return body(blob.body, hash, "public, max-age=31536000, immutable", request, PUBLIC_CORS);
    }
    if (head === "demo" && second === "images") {
      const image = rest.length === 1 ? demoImage(rest[0] as string) : null;
      if (image === null) return error(404, "notFound", "その画像は無い", {}, PUBLIC_CORS);
      // 中身は版ごとに決まる（生成したファイルを置き直すまで変わらない）ので、見本の API と同じだけ覚えさせる。
      // SVG は文書として開かれてもスクリプトを走らせない（見本の SVG にスクリプトは無いが、CDN の origin で動かさない守り）。
      const headers = {
        ...PUBLIC_CORS, "Content-Type": image.type, "Cache-Control": `public, max-age=${DEMO_MAX_AGE}`,
        "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      };
      return new Response(request.method === "HEAD" ? null : image.bytes, { status: 200, headers });
    }
    if (head === "demo" && second === "videos") {
      const video = rest.length === 1 ? demoVideo(rest[0] as string) : null;
      if (video === null) return error(404, "notFound", "その動画は無い", {}, PUBLIC_CORS);
      const size = video.bytes.byteLength;
      const headers: Record<string, string> = {
        ...PUBLIC_CORS, "Content-Type": video.type, "Cache-Control": `public, max-age=${DEMO_MAX_AGE}`, "Accept-Ranges": "bytes",
      };
      const range = byteRange(request.headers.get("Range"), size);
      if (range === "unsatisfiable") return new Response(null, { status: 416, headers: { ...headers, "Content-Range": `bytes */${size}` } });
      if (range === null) return new Response(request.method === "HEAD" ? null : video.bytes, { status: 200, headers: { ...headers, "Content-Length": String(size) } });
      const part = video.bytes.slice(range.start, range.end + 1);
      headers["Content-Range"] = `bytes ${range.start}-${range.end}/${size}`;
      headers["Content-Length"] = String(part.byteLength);
      return new Response(request.method === "HEAD" ? null : part, { status: 206, headers });
    }
    if (head === "demo") {
      const result = demoRoute(path.slice(1));
      if (result.status === 404) return error(404, "notFound", result.message, {}, PUBLIC_CORS);
      return json(200, result.value, { ...PUBLIC_CORS, "Cache-Control": `public, max-age=${DEMO_MAX_AGE}` });
    }
    return error(404, "notFound", "その API は無い", {}, PUBLIC_CORS);
  }

  async function adminRoute(request: Request, path: string[], actor: string): Promise<Response> {
    const [head, name, action, ...rest] = path;
    const method = request.method;
    if (rest.length > 0) return error(404, "notFound", "その API は無い");
    if (head === "me" && name === undefined) {
      return method === "GET" ? json(200, { email: actor }) : error(405, "methodNotAllowed", "GET だけ");
    }
    if (head === "preview-tokens" && name === undefined) {
      if (method !== "POST") return error(405, "methodNotAllowed", "POST だけ");
      const token = toBase64Url(deps.randomBytes(32));
      const expiresAt = new Date(deps.now() + PREVIEW_TOKEN_TTL_MS).toISOString();
      await store.addPreviewToken(await sha256Hex(token), expiresAt, actor, iso());
      return json(201, { token, expiresAt });
    }
    if (head === "releases") {
      const context = { actor, now: iso(), newId: toBase64Url(deps.randomBytes(12)) };
      const result = await releaseRoute(store.releases, method, name, action, () => readJsonObject(request), context);
      return json(result.status, result.body);
    }
    if (head === "board") {
      if (name === undefined) {
        if (method !== "GET") return error(405, "methodNotAllowed", "GET だけ");
        const positions: Record<string, { x: number; y: number }> = {};
        for (const row of await store.boardPositions()) positions[row.name] = { x: row.x, y: row.y };
        return json(200, { positions });
      }
      if (name !== "positions" || action !== undefined) return error(404, "notFound", "その API は無い");
      if (method !== "PUT") return error(405, "methodNotAllowed", "PUT だけ");
      const text = await readTextLimited(request, MAX_BOARD_BYTES);
      if (text === null) return error(413, "tooLarge", `本文が ${MAX_BOARD_BYTES} バイトを超えている`);
      const parsed = parseBoardPositions(text);
      if (!parsed.ok) return error(400, "invalidPositions", parsed.message);
      const saved = await store.saveBoardPositions(parsed.positions, iso());
      return json(200, { saved });
    }
    if (head === "meta") {
      if (name !== undefined) return error(404, "notFound", "その API は無い");
      if (method === "GET") return json(200, { meta: metaView(await store.meta.all()) });
      if (method !== "PUT") return error(405, "methodNotAllowed", "GET か PUT だけ");
      const text = await readTextLimited(request, MAX_META_BYTES);
      if (text === null) return error(413, "tooLarge", `本文が ${MAX_META_BYTES} バイトを超えている`);
      const parsed = parseMetaPatches(text);
      if (!parsed.ok) return error(400, "invalidMeta", parsed.message);
      const saved = await store.meta.save(parsed.patches, actor, iso());
      if (!saved.ok) return error(409, "invalidPeriod", "公開期間の始まりが終わりより後になる（どちらかを一緒に直す）");
      return json(200, { saved: saved.saved });
    }
    if (head === "theme") {
      // テーマは 1 つだけ（/v1/admin/theme/<操作>）。消す操作は持たない（空のテーマ {} を公開すればよい）。
      if (action !== undefined) return error(404, "notFound", "その API は無い");
      if (name === undefined && method === "DELETE") return error(405, "methodNotAllowed", "GET だけ");
      return entryRoute(request, THEME_ENTRY, name, actor, { check: checkTheme, limit: MAX_THEME_BYTES, what: "テーマ", missing: "テーマはまだ無い", methods: "GET だけ", notPublished: "公開したことのないテーマの版" });
    }
    if (head === "apps") {
      if (name === undefined) {
        return method === "GET" ? json(200, { apps: await store.listApps() }) : error(405, "methodNotAllowed", "GET だけ");
      }
      if (!SCREEN_NAME.test(name)) return error(400, "invalidName", "アプリ名は英数字で始まり、英数字・- ・_ の 64 文字まで");
      return entryRoute(request, APP_ENTRY_PREFIX + name, action, actor, { check: checkApp, limit: MAX_APP_BYTES, what: "アプリの骨格", missing: "そのアプリは無い", methods: "GET か DELETE だけ", notPublished: "このアプリで公開したことのない版" });
    }
    if (head === "components") {
      if (name === undefined) {
        return method === "GET" ? json(200, { components: await store.listComponentLibraries() }) : error(405, "methodNotAllowed", "GET だけ");
      }
      if (!SCREEN_NAME.test(name)) return error(400, "invalidName", "部品の束の名前は英数字で始まり、英数字・- ・_ の 64 文字まで");
      return entryRoute(request, COMPONENTS_ENTRY_PREFIX + name, action, actor, { check: checkComponentLibrary, limit: MAX_COMPONENT_LIBRARY_BYTES, what: "部品の束", missing: "その部品の束は無い", methods: "GET か DELETE だけ", notPublished: "この部品の束で公開したことのない版" });
    }
    if (head === "themes") {
      if (name === undefined) {
        return method === "GET" ? json(200, { themes: await store.listThemes() }) : error(405, "methodNotAllowed", "GET だけ");
      }
      if (!SCREEN_NAME.test(name)) return error(400, "invalidName", "テーマの名前は英数字で始まり、英数字・- ・_ の 64 文字まで");
      return entryRoute(request, THEMES_ENTRY_PREFIX + name, action, actor, { check: checkTheme, limit: MAX_THEME_BYTES, what: "テーマ", missing: "そのテーマは無い", methods: "GET か DELETE だけ", notPublished: "このテーマで公開したことのない版" });
    }
    if (head === "tests") {
      // 画面のテスト（#1159）。アプリには配らないので、公開の API（/v1/…）には出さない。
      if (name === undefined) {
        return method === "GET" ? json(200, { tests: await store.listScreenTests() }) : error(405, "methodNotAllowed", "GET だけ");
      }
      if (!SCREEN_NAME.test(name)) return error(400, "invalidName", "画面名は英数字で始まり、英数字・- ・_ の 64 文字まで");
      return entryRoute(request, TESTS_ENTRY_PREFIX + name, action, actor, { check: (text) => checkScreenTests(text, name), limit: MAX_SCREEN_TESTS_BYTES, what: "画面のテスト", missing: "この画面のテストは無い", methods: "GET か DELETE だけ", notPublished: "この画面のテストで公開したことのない版" });
    }
    if (head === "locales") {
      // 言語の版（#1626）。名前は `<元の札>@<言語タグ>`（元の札は画面名・`_app.<アプリ名>`・`_components.<束の名前>`。
      // 言語タグは形をそろえたもの。src/locale-entry.ts）。
      if (name === undefined) {
        if (method !== "GET") return error(405, "methodNotAllowed", "GET だけ");
        const locales = (await store.listLocales()).flatMap((entry) => {
          const parsed = parseLocaleName(entry.name);
          return parsed === null || parsed.locale === null ? [] : [{ ...entry, screen: parsed.base, kind: parsed.kind, target: parsed.target, locale: parsed.locale }];
        });
        return json(200, { locales });
      }
      const parsed = parseLocaleName(name);
      if (parsed === null) return error(400, "invalidName", "名前は <元の札>@<言語タグ>（元の札は画面名・_app.<アプリ名>・_components.<束の名前>。名前は英数字で始まり、英数字・- ・_ の 64 文字まで）");
      if (parsed.locale === null) {
        if (parsed.normalized === null) return error(400, "invalidLocale", "言語タグが読めない（ja・en-US・zh-Hant など）");
        return error(400, "invalidLocale", `言語タグは形をそろえて書く（${parsed.normalized}）`, { locale: parsed.normalized });
      }
      // 元の札の無い言語の版は作らない（配信で選ばれない札を残さない）。
      if (action === "draft" && (await store.getScreen(parsed.base)) === null) return error(404, "notFound", parsed.kind === "screen" ? "元の画面が無い（先に画面を作る）" : parsed.kind === "app" ? "元のアプリの設定が無い" : "元の部品の束が無い");
      const how = parsed.kind === "app"
        ? { check: checkApp, limit: MAX_APP_BYTES, what: "アプリの骨格" }
        : parsed.kind === "components"
          ? { check: checkComponentLibrary, limit: MAX_COMPONENT_LIBRARY_BYTES, what: "部品の束" }
          : { check: checkDocument, limit: MAX_DOCUMENT_BYTES, what: "画面ドキュメント" };
      return entryRoute(request, localeEntryName(parsed.base, parsed.locale), action, actor, { ...how, missing: "その言語の版は無い", methods: "GET か DELETE だけ", notPublished: "この言語の版で公開したことのない版" });
    }
    if (head === "translations") {
      // 訳の表（#1626。エディタの翻訳の画面だけが使う）。名前は言語タグ。下書きだけを持ち、公開しない・配らない。
      if (name === undefined) {
        return method === "GET" ? json(200, { translations: await store.listTranslations() }) : error(405, "methodNotAllowed", "GET だけ");
      }
      const normalized = normalizeLocale(name);
      if (normalized === null) return error(400, "invalidLocale", "言語タグが読めない（ja・en-US・zh-Hant など）");
      if (normalized !== name) return error(400, "invalidLocale", `言語タグは形をそろえて書く（${normalized}）`, { locale: normalized });
      if (action !== undefined && action !== "draft") return error(404, "notFound", "訳の表は下書きだけ（公開しない）");
      return entryRoute(request, TRANSLATIONS_ENTRY_PREFIX + name, action, actor, { check: checkTranslations, limit: MAX_TRANSLATIONS_BYTES, what: "訳の表", missing: "この言語の訳の表は無い", methods: "GET か DELETE だけ", notPublished: "公開しない" });
    }
    if (head !== "screens") return error(404, "notFound", "その API は無い");
    if (name === undefined) {
      return method === "GET" ? json(200, { screens: await store.listScreens() }) : error(405, "methodNotAllowed", "GET だけ");
    }
    if (!SCREEN_NAME.test(name)) {
      return error(400, "invalidName", "画面名は英数字で始まり、英数字・- ・_ の 64 文字まで");
    }
    if (action === "rollout") return rolloutRoute(request, name, actor);
    return entryRoute(request, name, action, actor, { check: checkDocument, limit: MAX_DOCUMENT_BYTES, what: "画面ドキュメント", missing: "その画面は無い", methods: "GET か DELETE だけ", notPublished: "この画面で公開したことのない版", rollout: true });
  }

  /** 画面の試す版を置く（PUT）・止める（DELETE）。 */
  async function rolloutRoute(request: Request, name: string, actor: string): Promise<Response> {
    if (request.method === "DELETE") {
      const result = await store.deleteRollout(name);
      if (result !== "ok") return error(404, "notFound", "この画面に試す版は無い");
      console.info("試す版を止めた", JSON.stringify({ name, actor }));
      return json(200, { name, rollout: null });
    }
    if (request.method !== "PUT") return error(405, "methodNotAllowed", "PUT か DELETE だけ");
    const parsed = parseRolloutInput(await readJsonObject(request));
    if (!parsed.ok) return error(400, "invalidRollout", parsed.message);
    const hash = parsed.hash;
    if (typeof hash !== "string" || !HASH.test(hash)) return error(400, "invalidHash", "hash（sha256 の 16 進 64 文字）が要る");
    const result = await store.setRollout(name, hash, parsed.rule, actor, iso());
    if (result === "notFound") return error(404, "notFound", "その画面は無い");
    if (result === "conflict") return error(409, "conflict", "試せるのは、公開中の版がある画面の、公開中と違う今の下書きか今の試す版だけ（読み直してから置く）");
    return json(200, { name, rollout: await store.getRollout(name) });
  }

  interface EntryKind {
    check(text: string): Promise<CheckedDocument>;
    limit: number;
    what: string;
    missing: string;
    /** 札そのもの（操作なし）に使えるメソッドの説明（405 の文言）。 */
    methods: string;
    /** 戻す版が、公開したことのない版だったときの文言。 */
    notPublished: string;
    /** 札の読み出しに試す版（段階的な公開）を入れるか（画面だけ）。 */
    rollout?: boolean;
  }

  /** 画面とテーマの札の読み書き（下書き・公開・戻す・消す）。`name` は確かめた札の名前。 */
  /** ハッシュの中身を JSON で読む（無ければ null）。 */
  async function blobJson(hash: string): Promise<unknown> {
    const blob = await store.getBlob(hash);
    return blob === null ? null : JSON.parse(blob.body);
  }

  async function entryRoute(request: Request, name: string, action: string | undefined, actor: string, kind: EntryKind): Promise<Response> {
    const method = request.method;
    if (action === undefined && method === "DELETE") {
      const input = await readJsonObject(request);
      const hash = input?.hash;
      if (typeof hash !== "string" || !HASH.test(hash)) return error(400, "invalidHash", "hash（今の下書きの sha256 の 16 進 64 文字）が要る");
      const result = await store.deleteScreen(name, hash);
      if (result === "notFound") return error(404, "notFound", kind.missing);
      if (result === "conflict") return error(409, "conflict", "下書きが変わっている（読み直してから消す）");
      console.info("画面を消した", JSON.stringify({ name, hash, actor }));
      return json(200, { name, deleted: true });
    }
    if (action === undefined) {
      if (method !== "GET") return error(405, "methodNotAllowed", kind.methods);
      const screen = await store.getScreen(name);
      if (screen === null) return error(404, "notFound", kind.missing);
      const draft = screen.draftHash === null ? null : await store.getBlob(screen.draftHash);
      const rollout = kind.rollout === true ? { rollout: await store.getRollout(name) } : {};
      // ?published=1 で公開中の版の中身も返す（公開の窓で、前の公開から変わった所を見せる）。公開していなければ null。
      const withPublished = new URL(request.url).searchParams.get("published") === "1";
      const published = !withPublished ? {} : { published: screen.publishedHash === null ? null : await blobJson(screen.publishedHash) };
      return json(200, { ...screen, ...rollout, ...published, draft: draft === null ? null : JSON.parse(draft.body), history: await store.history(name) });
    }
    if (action === "draft") {
      if (method !== "PUT") return error(405, "methodNotAllowed", "PUT だけ");
      // 申告された長さで先に断る（本文を読む前に、大きすぎる要求を止める）。読んだ後も checkDocument が長さを確かめる。
      if (Number(request.headers.get("Content-Length") ?? "0") > kind.limit) {
        return error(413, "tooLarge", `${kind.what}が ${kind.limit} バイトを超えている`);
      }
      const ifMatch = request.headers.get("If-Match");
      const expected = ifMatch === null ? undefined : /^"([0-9a-f]{64})"$/.exec(ifMatch)?.[1];
      if (ifMatch !== null && expected === undefined) return error(400, "invalidIfMatch", 'If-Match は "<下書きのハッシュ>" の形');
      // まだ無い名前の最初の保存（編集の元にした版が無く If-Match を付けられない）は If-None-Match: * で頼む。
      // もうあれば 412 で、確かめてから保存するまでに作られた別の人の下書きを置き換えない（RFC 9110 13.1.2。#520）。
      const ifNoneMatch = request.headers.get("If-None-Match");
      if (ifNoneMatch !== null && (ifNoneMatch.trim() !== "*" || ifMatch !== null)) {
        return error(400, "invalidIfNoneMatch", "下書きの保存の If-None-Match は * だけ（If-Match とは一緒に付けない）");
      }
      const text = await readTextLimited(request, kind.limit);
      if (text === null) return error(413, "tooLarge", `${kind.what}が ${kind.limit} バイトを超えている`);
      const checked = await kind.check(text);
      if (!checked.ok) return error(checked.status, checked.code, checked.message, checked.problems ? { problems: checked.problems } : {});
      const result = ifNoneMatch !== null ? await store.createDraft(name, checked, actor, iso()) : await store.saveDraft(name, checked, actor, iso(), expected);
      if (result === "conflict" && ifNoneMatch !== null) return error(412, "preconditionFailed", `${kind.what}がもうある（読み込んでから保存する）`);
      if (result === "notFound") return error(412, "preconditionFailed", `${kind.missing}（If-Match を付けずに保存する）`);
      if (result === "conflict") return error(412, "preconditionFailed", "下書きが別の保存で変わっている（読み直してから保存する）");
      return json(200, { name, draftHash: checked.hash });
    }
    if (action === "publish" || action === "rollback") {
      if (method !== "POST") return error(405, "methodNotAllowed", "POST だけ");
      const input = await readJsonObject(request);
      const hash = input?.hash;
      if (typeof hash !== "string" || !HASH.test(hash)) return error(400, "invalidHash", "hash（sha256 の 16 進 64 文字）が要る");
      const result = action === "publish" ? await store.publish(name, hash, actor, iso()) : await store.rollback(name, hash, actor, iso());
      if (result === "notFound") return error(404, "notFound", kind.missing);
      if (result === "conflict") {
        const message = action === "publish" ? "下書きが変わっている（読み直してから公開する）" : kind.notPublished;
        return error(409, "conflict", message);
      }
      return json(200, { name, publishedHash: hash });
    }
    return error(404, "notFound", "その API は無い");
  }

  return async function handle(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const segments = url.pathname.split("/").slice(1);
    if (segments[0] !== "v1") return error(404, "notFound", "その API は無い");
    // 空の区切り（`//`・末尾の `/`）は別の経路として扱わない。
    if (segments.some((segment) => segment === "")) return error(404, "notFound", "その API は無い");
    const path = segments.slice(1).map((segment) => decodeURIComponentSafe(segment));
    if (path.some((segment) => segment === null)) return error(400, "invalidPath", "パスを読めない");
    const decoded = path as string[];
    if (decoded[0] !== "admin") return publicRoute(request, decoded);

    // ここから先は書き込みができる。認証より先に、別のサイトから送らせる要求（CSRF）を断る。
    if (request.method !== "GET" && request.method !== "HEAD") {
      const origin = request.headers.get("Origin");
      if (origin !== null && origin !== url.origin) return error(403, "forbiddenOrigin", "別のサイトからの書き込みは受けない");
      const type = request.headers.get("Content-Type") ?? "";
      if (!/^application\/json(\s*;|$)/i.test(type)) return error(415, "unsupportedMediaType", "Content-Type は application/json");
    }
    const auth = await deps.authenticate(request);
    if (!auth.ok) {
      // 断った理由はログにだけ残す（どの検査で落ちたかを外に教えない）。
      console.warn("管理 API の認証に失敗", auth.reason);
      return error(401, "unauthorized", "ログインが要る");
    }
    return adminRoute(request, decoded.slice(1), auth.email);
  };
}

/**
 * `{ "positions": { "<画面名>": { "x": 数, "y": 数 } } }` を読む。1 つでも読めなければ全部断る（一部だけ書かない）。
 */
export function parseBoardPositions(
  text: string,
): { ok: true; positions: Array<{ name: string; x: number; y: number }> } | { ok: false; message: string } {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { ok: false, message: "JSON として読めない" };
  }
  const positions = isObject(value) ? value.positions : undefined;
  if (!isObject(positions)) return { ok: false, message: "positions（画面名 → { x, y } のオブジェクト）が要る" };
  const names = Object.keys(positions);
  if (names.length > MAX_BOARD_POSITIONS) return { ok: false, message: `一度に書けるのは ${MAX_BOARD_POSITIONS} 画面まで` };
  const result: Array<{ name: string; x: number; y: number }> = [];
  for (const name of names) {
    if (!SCREEN_NAME.test(name)) return { ok: false, message: `画面名が読めない: ${JSON.stringify(name).slice(0, 80)}` };
    const point = positions[name];
    const x = isObject(point) ? point.x : undefined;
    const y = isObject(point) ? point.y : undefined;
    const valid = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && Math.abs(n) <= MAX_BOARD_COORDINATE;
    if (!valid(x) || !valid(y)) return { ok: false, message: `${name} の位置は絶対値 ${MAX_BOARD_COORDINATE} までの数の x・y` };
    result.push({ name, x, y });
  }
  return { ok: true, positions: result };
}

function decodeURIComponentSafe(segment: string): string | null {
  try {
    return decodeURIComponent(segment);
  } catch {
    return null;
  }
}
