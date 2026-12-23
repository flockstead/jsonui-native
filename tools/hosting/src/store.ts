// 画面ドキュメントの中身・札・履歴・プレビュー用トークンを D1 に読み書きする。
// 札の張り替えと履歴の追記は 1 つのトランザクション（batch）で行い、片方だけ残らないようにする。

import { MetaStore } from "./meta.ts";
import { ReleaseStore } from "./release-store.ts";
import type { RolloutPlatform, RolloutRule } from "./rollout.ts";
import type { SqlDatabase } from "./sql.ts";


/**
 * テーマを置く札の名前。画面名（英数字で始まる）とぶつからない `_` で始め、画面の一覧・manifest の画面には出さない。
 * 下書き・公開・履歴は画面と同じ仕組みで持つ。
 */
export const THEME_ENTRY = "_theme";

/**
 * アプリの骨格（仕様 18 節）を置く札の名前の頭。`_app.<アプリ名>`（アプリ名は画面名と同じ形）。`_` で始まるので、画面の一覧・
 * manifest の画面には出ない。
 */
export const APP_ENTRY_PREFIX = "_app.";

/**
 * 部品の束（仕様 1.6 節）を置く札の名前の頭。`_components.<束の名前>`（束の名前は画面名と同じ形）。骨格と同じく、画面の一覧・
 * manifest の画面には出ない。
 */
export const COMPONENTS_ENTRY_PREFIX = "_components.";

/**
 * 名前付きのテーマ（骨格の `theme` が指す。#758）を置く札の名前の頭。`_themes.<テーマの名前>`（名前は画面名と同じ形）。
 * 既定のテーマ `_theme`（`/v1/theme`）とは別の札で、骨格と同じく画面の一覧・manifest の画面には出ない。
 */
export const THEMES_ENTRY_PREFIX = "_themes.";

/**
 * 画面のユニットテスト（docs/spec/screen-tests.md。エディタの右の欄「テスト」で書く。#1159）を置く札の名前の頭。
 * `_tests.<画面名>`。本文は jsonui-test.jar が読むファイルと同じ `{"screen": <画面名>, "tests": [テスト…]}`。
 * アプリには配らない（配信の API・manifest に出さない。公開した版の本文は、ほかの札と同じくハッシュを知っていれば
 * `/v1/blobs/<ハッシュ>` で読めるが、ハッシュはどこにも出さない）。下書き・リリースでの公開・戻す・履歴は画面と同じ仕組みで持ち、
 * 画面を消すとテストの札も消える。
 * どの画面の版をどのテストで確かめて出したかをリリースに残す。
 */
export const TESTS_ENTRY_PREFIX = "_tests.";

/**
 * 言語の版（#1626。仕様 16 節）を置く札の名前の頭。`_locale.<元の札>@<言語タグ>`（元の札は画面名・`_app.<アプリ名>`・
 * `_components.<束の名前>`。言語タグは形をそろえたもの。src/locale.ts・src/locale-entry.ts）。元の札と同じ名前で配信し、
 * `?locale=`・`Accept-Language` で選ぶ。下書き・公開・戻す・リリース・履歴・古いライブラリ向けの版は元の札と同じ仕組みで持ち、
 * 元の札を消すと言語の版の札も消える。段階的な公開（試す版）は元の画面だけが持つ。
 */
export const LOCALE_ENTRY_PREFIX = "_locale.";

/** 言語の版の札の名前（`base` は元の札の名前）。 */
export function localeEntryName(base: string, locale: string): string {
  return `${LOCALE_ENTRY_PREFIX}${base}@${locale}`;
}

/**
 * 訳の表（#1626）を置く札の名前の頭。`_translations.<言語タグ>`。エディタの翻訳の画面が、訳した所ごとに訳したときの原文と訳を
 * 持ち、元の文が変わった訳（古い訳）を見分けるのに使う。アプリには配らず（配信の API・manifest に出さない）、公開もしない
 * （下書きだけ）。配る訳は言語の版の札が持つ。
 */
export const TRANSLATIONS_ENTRY_PREFIX = "_translations.";

export interface Screen {
  name: string;
  draftHash: string | null;
  publishedHash: string | null;
  updatedAt: string;
}

export interface ScreenEvent {
  kind: "draft" | "publish" | "rollback";
  hash: string;
  actor: string;
  at: string;
}

export interface Blob {
  body: string;
  version: number;
  /** 読めるライブラリの一番古い版。列を足す前に置いた中身は null（最初の版として扱う）。 */
  minLibrary: string | null;
}

/** 置く中身（document.ts の検査を通したもの）。 */
export interface NewBlob {
  hash: string;
  body: string;
  version: number;
  minLibrary?: string;
}

export type ChangeResult = "ok" | "notFound" | "conflict";

/** 画面の試す版（段階的な公開。#223）。 */
export interface Rollout extends RolloutRule {
  hash: string;
  actor: string;
  updatedAt: string;
}

interface RolloutRow {
  hash: string;
  percent: number;
  min_app_version: string | null;
  platforms: string | null;
  actor: string;
  updated_at: string;
}

interface ScreenRow {
  name: string;
  draft_hash: string | null;
  published_hash: string | null;
  updated_at: string;
}

function toRollout(row: RolloutRow): Rollout {
  return {
    hash: row.hash,
    percent: row.percent,
    minAppVersion: row.min_app_version,
    platforms: row.platforms === null ? null : (row.platforms.split(",") as RolloutPlatform[]),
    actor: row.actor,
    updatedAt: row.updated_at,
  };
}

function toScreen(row: ScreenRow): Screen {
  return { name: row.name, draftHash: row.draft_hash, publishedHash: row.published_hash, updatedAt: row.updated_at };
}

export class Store {
  private readonly db: SqlDatabase;
  /** リリース（いくつかの札をまとめて公開・戻す。#719）。 */
  readonly releases: ReleaseStore;
  /** エディタで札を整理する情報（タグ・公開期間・アーカイブ。#999）。 */
  readonly meta: MetaStore;

  /**
   * 札を分けるアプリの名前（表の app 列）。1 つの D1 で別々のアプリ（店ごとなど）の画面を持つとき、アプリごとに Store を作る。
   * 版の中身（blobs）は中身のハッシュで共有する。
   */
  readonly app: string;

  constructor(db: SqlDatabase, app = "default") {
    this.db = db;
    this.app = app;
    this.releases = new ReleaseStore(db, app);
    this.meta = new MetaStore(db, app);
  }

  async getBlob(hash: string): Promise<Blob | null> {
    return this.db.prepare("SELECT body, version, min_library AS minLibrary FROM blobs WHERE hash = ?").bind(hash).first<Blob>();
  }

  /** 公開されたことのある版か（配信の /v1/blobs は、これだけを返す）。 */
  async wasPublished(hash: string): Promise<boolean> {
    const row = await this.db
      .prepare("SELECT 1 AS found FROM events WHERE app = ? AND hash = ? AND kind IN ('publish', 'rollback') LIMIT 1")
      .bind(this.app, hash)
      .first();
    return row !== null;
  }

  async getScreen(name: string): Promise<Screen | null> {
    const row = await this.db
      .prepare("SELECT name, draft_hash, published_hash, updated_at FROM screens WHERE app = ? AND name = ?")
      .bind(this.app, name)
      .first<ScreenRow>();
    return row === null ? null : toScreen(row);
  }

  async listScreens(): Promise<Screen[]> {
    const { results } = await this.db
      .prepare("SELECT name, draft_hash, published_hash, updated_at FROM screens WHERE app = ? AND substr(name, 1, 1) <> '_' ORDER BY name")
      .bind(this.app)
      .all<ScreenRow>();
    return results.map(toScreen);
  }

  /** 全部の札（画面・テーマ `_theme`・アプリの骨格 `_app.<名前>`・部品の束 `_components.<名前>`・画面のテスト `_tests.<画面名>` など）。名前の順。書き出し（src/export.ts）が使う。 */
  async listEntries(): Promise<Screen[]> {
    const { results } = await this.db
      .prepare("SELECT name, draft_hash, published_hash, updated_at FROM screens WHERE app = ? ORDER BY name")
      .bind(this.app)
      .all<ScreenRow>();
    return results.map(toScreen);
  }

  /** アプリの骨格の札（名前は頭の `_app.` を除いたもの）。 */
  listApps(): Promise<Screen[]> {
    return this.listPrefixed(APP_ENTRY_PREFIX);
  }

  /** 部品の束の札（名前は頭の `_components.` を除いたもの）。 */
  listComponentLibraries(): Promise<Screen[]> {
    return this.listPrefixed(COMPONENTS_ENTRY_PREFIX);
  }

  /**
   * 公開中の部品の束の名前・ハッシュ・要るライブラリの版（本文は読まない）。古いライブラリのアプリに配る画面と束の
   * 組み合わせを決めるのに使う（#1083）。
   */
  async publishedComponentLibraries(): Promise<Array<{ name: string; hash: string; minLibrary: string | null }>> {
    const { results } = await this.db
      .prepare(
        `SELECT s.name AS name, s.published_hash AS hash, b.min_library AS minLibrary FROM screens s JOIN blobs b ON b.hash = s.published_hash
         WHERE s.app = ? AND substr(s.name, 1, ?) = ? ORDER BY s.name`,
      )
      .bind(this.app, COMPONENTS_ENTRY_PREFIX.length, COMPONENTS_ENTRY_PREFIX)
      .all<{ name: string; hash: string; minLibrary: string | null }>();
    return results;
  }

  /** 画面のテストの札（名前は頭の `_tests.` を除いた画面名）。 */
  listScreenTests(): Promise<Screen[]> {
    return this.listPrefixed(TESTS_ENTRY_PREFIX);
  }

  /** 言語の版の札（名前は頭の `_locale.` を除いた `<画面名>@<言語タグ>`）。 */
  listLocales(): Promise<Screen[]> {
    return this.listPrefixed(LOCALE_ENTRY_PREFIX);
  }

  /**
   * 1 つの札（画面・骨格・部品の束）の言語の版のうち、下書き（`draft`）か公開中の版（`published`）のあるものの言語タグ（ASCII の順）。
   * 配信が版を選ぶのに使う（src/locale.ts の matchLocale）。
   */
  async localesOf(base: string, channel: "draft" | "published"): Promise<string[]> {
    const prefix = `${LOCALE_ENTRY_PREFIX}${base}@`;
    const column = channel === "draft" ? "draft_hash" : "published_hash";
    const { results } = await this.db
      .prepare(`SELECT name FROM screens WHERE app = ? AND substr(name, 1, ?) = ? AND ${column} IS NOT NULL ORDER BY name`)
      .bind(this.app, prefix.length, prefix)
      .all<{ name: string }>();
    return results.map((row) => row.name.slice(prefix.length));
  }

  /** 訳の表の札（名前は言語タグ）。 */
  listTranslations(): Promise<Screen[]> {
    return this.listPrefixed(TRANSLATIONS_ENTRY_PREFIX);
  }

  /** 名前付きのテーマの札（名前は頭の `_themes.` を除いたもの。既定のテーマ `_theme` は入らない）。 */
  listThemes(): Promise<Screen[]> {
    return this.listPrefixed(THEMES_ENTRY_PREFIX);
  }

  private async listPrefixed(prefix: string): Promise<Screen[]> {
    const { results } = await this.db
      .prepare("SELECT name, draft_hash, published_hash, updated_at FROM screens WHERE app = ? AND substr(name, 1, ?) = ? ORDER BY name")
      .bind(this.app, prefix.length, prefix)
      .all<ScreenRow>();
    return results.map(toScreen).map((screen) => ({ ...screen, name: screen.name.slice(prefix.length) }));
  }

  /** 公開中の画面の名前・ハッシュ・版（テーマなど `_` で始まる札は入れない）。 */
  async listPublished(): Promise<Array<{ name: string; hash: string; version: number }>> {
    const { results } = await this.db
      .prepare(
        `SELECT s.name AS name, s.published_hash AS hash, b.version AS version
         FROM screens s JOIN blobs b ON b.hash = s.published_hash
         WHERE s.app = ? AND substr(s.name, 1, 1) <> '_' ORDER BY s.name`,
      )
      .bind(this.app)
      .all<{ name: string; hash: string; version: number }>();
    return results;
  }

  /**
   * 公開・巻き戻しで配信したことのある版を、新しい順に（同じ版は一番新しい 1 回だけ）。古いライブラリのアプリに読める版を
   * 探すのに使う（#1068）。`limit` は探す版の数の上限。画面を消して作り直したなら、消した後の履歴だけを見る。
   */
  async publishedVersions(name: string, limit = 50): Promise<Array<{ hash: string; minLibrary: string | null }>> {
    const { results } = await this.db
      .prepare(
        `SELECT e.hash AS hash, b.min_library AS minLibrary, MAX(e.id) AS last FROM events e JOIN blobs b ON b.hash = e.hash
         WHERE e.app = ? AND e.name = ? AND e.kind IN ('publish', 'rollback')
           AND e.id > COALESCE((SELECT last_event FROM screen_deletions d WHERE d.app = e.app AND d.name = e.name), 0)
         GROUP BY e.hash ORDER BY last DESC LIMIT ?`,
      )
      .bind(this.app, name, limit)
      .all<{ hash: string; minLibrary: string | null }>();
    return results.map((row) => ({ hash: row.hash, minLibrary: row.minLibrary }));
  }

  /**
   * 新しい順の履歴。新しい `limit` 件に、それより前の公開・巻き戻しの新しい `limit` 件を足す（下書きの保存が続いても、
   * 巻き戻しの行き先を知る道である公開・巻き戻しの行を押し出さない。#515）。
   */
  async history(name: string, limit = 50): Promise<ScreenEvent[]> {
    const { results } = await this.db
      .prepare(
        `SELECT kind, hash, actor, at FROM (
           SELECT * FROM (SELECT id, kind, hash, actor, at FROM events WHERE app = ? AND name = ? ORDER BY id DESC LIMIT ?)
           UNION
           SELECT * FROM (
             SELECT id, kind, hash, actor, at FROM events
             WHERE app = ? AND name = ? AND kind IN ('publish', 'rollback') ORDER BY id DESC LIMIT ?
           )
         ) ORDER BY id DESC`,
      )
      .bind(this.app, name, limit, this.app, name, limit)
      .all<ScreenEvent>();
    return results;
  }

  /**
   * 中身を置き（同じハッシュがあれば置かない）、下書きの札をそれに向ける。
   * `expectedHash` を渡したら、今の下書きがそれと同じときだけ札を張り替える（別の人の保存を黙って上書きしない）。
   * 違えば `conflict`（置いた中身は札が指さないまま残るが、害は無い）。
   */
  async saveDraft(
    name: string,
    blob: NewBlob,
    actor: string,
    now: string,
    expectedHash?: string,
  ): Promise<ChangeResult> {
    const insertBlob = this.db
      .prepare(`INSERT INTO blobs (hash, body, version, size, created_at, min_library) VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT (hash) DO UPDATE SET min_library = excluded.min_library`)
      .bind(blob.hash, blob.body, blob.version, new TextEncoder().encode(blob.body).byteLength, now, blob.minLibrary ?? null);
    if (expectedHash !== undefined) {
      const [, update] = await this.db.batch([
        insertBlob,
        this.db
          .prepare("UPDATE screens SET draft_hash = ?, updated_at = ? WHERE app = ? AND name = ? AND draft_hash = ?")
          .bind(blob.hash, now, this.app, name, expectedHash),
        this.db
          .prepare("INSERT INTO events (app, name, kind, hash, actor, at) SELECT ?, ?, 'draft', ?, ?, ? WHERE changes() > 0")
          .bind(this.app, name, blob.hash, actor, now),
      ]);
      if ((update?.meta.changes ?? 0) > 0) return "ok";
      return (await this.getScreen(name)) === null ? "notFound" : "conflict";
    }
    await this.db.batch([
      insertBlob,
      this.db
        .prepare(
          `INSERT INTO screens (app, name, draft_hash, published_hash, updated_at) VALUES (?, ?, ?, NULL, ?)
           ON CONFLICT (app, name) DO UPDATE SET draft_hash = excluded.draft_hash, updated_at = excluded.updated_at`,
        )
        .bind(this.app, name, blob.hash, now),
      this.db
        .prepare("INSERT INTO events (app, name, kind, hash, actor, at) VALUES (?, ?, 'draft', ?, ?, ?)")
        .bind(this.app, name, blob.hash, actor, now),
    ]);
    return "ok";
  }

  /**
   * まだ無い名前にだけ、中身を置いて下書きの札を作る。同じ名前がもうあれば（読んだ後に別の保存で作られていれば）
   * 何も変えずに `conflict`（`saveDraft` の上書きと違い、別の人の下書きを黙って置き換えない）。
   */
  async createDraft(name: string, blob: NewBlob, actor: string, now: string): Promise<ChangeResult> {
    const [, insert] = await this.db.batch([
      this.db
        .prepare(`INSERT INTO blobs (hash, body, version, size, created_at, min_library) VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT (hash) DO UPDATE SET min_library = excluded.min_library`)
        .bind(blob.hash, blob.body, blob.version, new TextEncoder().encode(blob.body).byteLength, now, blob.minLibrary ?? null),
      this.db
        .prepare("INSERT INTO screens (app, name, draft_hash, published_hash, updated_at) VALUES (?, ?, ?, NULL, ?) ON CONFLICT (app, name) DO NOTHING")
        .bind(this.app, name, blob.hash, now),
      this.db
        .prepare("INSERT INTO events (app, name, kind, hash, actor, at) SELECT ?, ?, 'draft', ?, ?, ? WHERE changes() > 0")
        .bind(this.app, name, blob.hash, actor, now),
    ]);
    return (insert?.meta.changes ?? 0) > 0 ? "ok" : "conflict";
  }

  /**
   * 公開の札を下書きと同じ版、または今の試す版（段階的な公開を全員に広げる）に向ける。`expectedHash` がどちらとも違えば
   * （別の人が保存した後なら）`conflict`。札の張り替えが起きたときだけ履歴を足し、試す版を止める
   * （`changes()` は同じトランザクションの直前の文の件数。止める文の直前は履歴の追記で、張り替えたときだけ 1 件）。
   */
  async publish(name: string, expectedHash: string, actor: string, now: string): Promise<ChangeResult> {
    const [update] = await this.db.batch([
      this.db
        .prepare(
          `UPDATE screens SET published_hash = ?, updated_at = ?
           WHERE app = ? AND name = ? AND (draft_hash = ? OR EXISTS (
             SELECT 1 FROM rollouts r WHERE r.app = screens.app AND r.name = screens.name AND r.hash = ?))`,
        )
        .bind(expectedHash, now, this.app, name, expectedHash, expectedHash),
      this.db
        .prepare("INSERT INTO events (app, name, kind, hash, actor, at) SELECT ?, ?, 'publish', ?, ?, ? WHERE changes() > 0")
        .bind(this.app, name, expectedHash, actor, now),
      this.db
        .prepare("DELETE FROM rollouts WHERE app = ? AND name = ? AND changes() > 0")
        .bind(this.app, name),
    ]);
    if ((update?.meta.changes ?? 0) > 0) return "ok";
    return (await this.getScreen(name)) === null ? "notFound" : "conflict";
  }

  /** 公開の札を、この画面で公開されたことのある過去の版に向ける。そうでない版なら `conflict`。 */
  async rollback(name: string, hash: string, actor: string, now: string): Promise<ChangeResult> {
    const [update] = await this.db.batch([
      this.db
        .prepare(
          `UPDATE screens SET published_hash = ?, updated_at = ?
           WHERE app = ? AND name = ? AND EXISTS (
             SELECT 1 FROM events e WHERE e.app = screens.app AND e.name = screens.name AND e.hash = ? AND e.kind IN ('publish', 'rollback'))`,
        )
        .bind(hash, now, this.app, name, hash),
      this.db
        .prepare("INSERT INTO events (app, name, kind, hash, actor, at) SELECT ?, ?, 'rollback', ?, ?, ? WHERE changes() > 0")
        .bind(this.app, name, hash, actor, now),
      // 巻き戻したら試す版も止める（問題が出て戻すときに、試す側の端末にも前の版を返す）。
      this.db
        .prepare("DELETE FROM rollouts WHERE app = ? AND name = ? AND changes() > 0")
        .bind(this.app, name),
    ]);
    if ((update?.meta.changes ?? 0) > 0) return "ok";
    return (await this.getScreen(name)) === null ? "notFound" : "conflict";
  }

  /**
   * 画面を消す（下書き・公開の札と、キャンバスの枠の位置・整理の情報）。`expectedHash` が今の下書きと違えば `conflict`（別の保存を知らずに消さない）。
   * 中身（blobs）と履歴（events）は残す。公開したことのある版は /v1/blobs で読めるままにする（端末が版のハッシュで持っていてよい）。
   * 同じ名前で作り直すと、前の履歴が続けて見え、前に公開した版へも巻き戻せる。
   */
  async deleteScreen(name: string, expectedHash: string): Promise<ChangeResult> {
    // 画面を消したら、その画面のテスト（#1159）と言語の版の札も消す（残すと、同じ名前で作り直した画面が前の画面のテストを引き継ぐ）。
    // テストの中身と履歴は画面と同じく残る。
    const localePrefix = `${LOCALE_ENTRY_PREFIX}${name}@`;
    // 言語の版を持てる札（画面・骨格・部品の束）。
    const hasLocales = !name.startsWith("_") || name.startsWith(APP_ENTRY_PREFIX) || name.startsWith(COMPONENTS_ENTRY_PREFIX);
    const cascade = [
      ...(name.startsWith("_")
        ? []
        : [
            this.db
              .prepare("DELETE FROM screens WHERE app = ? AND name = ? AND NOT EXISTS (SELECT 1 FROM screens WHERE app = ? AND name = ?)")
              .bind(this.app, TESTS_ENTRY_PREFIX + name, this.app, name),
          ]),
      ...(!hasLocales
        ? []
        : [
            // 言語の版（#1626）も消す（同じ名前で作り直した札に、前の札の訳を出さない）。中身と履歴は残る。
            // 画面と同じく消した所までの履歴の最後を覚え、作り直した言語の版の古いライブラリ向けの版に前の版を選ばない。
            this.db
              .prepare(
                `INSERT INTO screen_deletions (app, name, last_event)
               SELECT s.app, s.name, COALESCE((SELECT MAX(e.id) FROM events e WHERE e.app = s.app AND e.name = s.name), 0) FROM screens s
               WHERE s.app = ? AND substr(s.name, 1, ?) = ? AND NOT EXISTS (SELECT 1 FROM screens WHERE app = ? AND name = ?)
               ON CONFLICT (app, name) DO UPDATE SET last_event = excluded.last_event`,
              )
              .bind(this.app, localePrefix.length, localePrefix, this.app, name),
            this.db
              .prepare("DELETE FROM screens WHERE app = ? AND substr(name, 1, ?) = ? AND NOT EXISTS (SELECT 1 FROM screens WHERE app = ? AND name = ?)")
              .bind(this.app, localePrefix.length, localePrefix, this.app, name),
          ]),
    ];
    const [removed] = await this.db.batch([
      this.db.prepare("DELETE FROM screens WHERE app = ? AND name = ? AND draft_hash = ?").bind(this.app, name, expectedHash),
      this.db
        .prepare("DELETE FROM rollouts WHERE app = ? AND name = ? AND NOT EXISTS (SELECT 1 FROM screens WHERE app = ? AND name = ?)")
        .bind(this.app, name, this.app, name),
      this.db
        .prepare("DELETE FROM board_positions WHERE app = ? AND name = ? AND NOT EXISTS (SELECT 1 FROM screens WHERE app = ? AND name = ?)")
        .bind(this.app, name, this.app, name),
      // 整理の情報（タグ・期間・アーカイブ）も消す。同じ名前で作り直した画面に前のタグを引き継がない。
      this.meta.deleteStatement(name),
      // 消した所までの履歴の最後を覚える（作り直した画面の古いライブラリ向けの版に、消した画面の版を選ばない）。
      this.db
        .prepare(
          `INSERT INTO screen_deletions (app, name, last_event)
           SELECT ?, ?, last FROM (SELECT COALESCE(MAX(id), 0) AS last FROM events WHERE app = ? AND name = ?)
           WHERE NOT EXISTS (SELECT 1 FROM screens WHERE app = ? AND name = ?)
           ON CONFLICT (app, name) DO UPDATE SET last_event = excluded.last_event`,
        )
        .bind(this.app, name, this.app, name, this.app, name),
      ...cascade,
    ]);
    if ((removed?.meta.changes ?? 0) > 0) return "ok";
    return (await this.getScreen(name)) === null ? "notFound" : "conflict";
  }

  /** 画面の試す版（無ければ `null`）。 */
  async getRollout(name: string): Promise<Rollout | null> {
    const row = await this.db
      .prepare("SELECT hash, percent, min_app_version, platforms, actor, updated_at FROM rollouts WHERE app = ? AND name = ?")
      .bind(this.app, name)
      .first<RolloutRow>();
    return row === null ? null : toRollout(row);
  }

  /** 試す版を画面の名前ごとに全部（書き出し用。問い合わせは 1 回）。 */
  async allRollouts(): Promise<Map<string, Rollout>> {
    const { results } = await this.db
      .prepare("SELECT name, hash, percent, min_app_version, platforms, actor, updated_at FROM rollouts WHERE app = ? ORDER BY name")
      .bind(this.app)
      .all<RolloutRow & { name: string }>();
    return new Map(results.map((row) => [row.name, toRollout(row)]));
  }

  /**
   * 札が下書き・公開中として指している中身のうち、`hashes` のもの（書き出し用。札が指していないハッシュは返さない）。
   * D1 の 1 つの問い合わせに渡せる値は 100 までなので、呼ぶ側が数を絞る（`EXPORT_BODIES_PER_REQUEST`）。
   */
  async entryBodies(hashes: readonly string[]): Promise<Map<string, string>> {
    if (hashes.length === 0) return new Map();
    const { results } = await this.db
      .prepare(
        `SELECT hash, body FROM blobs WHERE hash IN (${hashes.map(() => "?").join(", ")}) AND hash IN (
           SELECT draft_hash FROM screens WHERE app = ? AND draft_hash IS NOT NULL
           UNION SELECT published_hash FROM screens WHERE app = ? AND published_hash IS NOT NULL)`,
      )
      .bind(...hashes, this.app, this.app)
      .all<{ hash: string; body: string }>();
    return new Map(results.map((row) => [row.hash, row.body]));
  }


  /** 試す版のある画面の名前（manifest で、公開中のハッシュだけでは中身が決まらない画面を知らせる）。 */
  async rolloutNames(): Promise<Set<string>> {
    const { results } = await this.db.prepare("SELECT name FROM rollouts WHERE app = ?").bind(this.app).all<{ name: string }>();
    return new Set(results.map((row) => row.name));
  }

  /**
   * 試す版を置く・条件を変える。`hash` は今の下書きか今の試す版で、公開中の版とは違うものだけ（違えば `conflict`。
   * 公開中と同じ版を試しても意味が無い）。
   */
  async setRollout(name: string, hash: string, rule: RolloutRule, actor: string, now: string): Promise<ChangeResult> {
    const result = await this.db
      .prepare(
        `INSERT INTO rollouts (app, name, hash, percent, min_app_version, platforms, actor, updated_at)
         SELECT s.app, s.name, ?, ?, ?, ?, ?, ? FROM screens s
         WHERE s.app = ? AND s.name = ? AND s.published_hash IS NOT NULL AND s.published_hash <> ? AND (s.draft_hash = ? OR EXISTS (
           SELECT 1 FROM rollouts r WHERE r.app = s.app AND r.name = s.name AND r.hash = ?))
         ON CONFLICT (app, name) DO UPDATE SET hash = excluded.hash, percent = excluded.percent,
           min_app_version = excluded.min_app_version, platforms = excluded.platforms, actor = excluded.actor, updated_at = excluded.updated_at`,
      )
      .bind(hash, rule.percent, rule.minAppVersion, rule.platforms?.join(",") ?? null, actor, now, this.app, name, hash, hash, hash)
      .run();
    if (result.meta.changes > 0) return "ok";
    return (await this.getScreen(name)) === null ? "notFound" : "conflict";
  }

  /** 試す版を止める（全員に公開中の版を返す）。無ければ `notFound`。 */
  async deleteRollout(name: string): Promise<ChangeResult> {
    const result = await this.db.prepare("DELETE FROM rollouts WHERE app = ? AND name = ?").bind(this.app, name).run();
    return result.meta.changes > 0 ? "ok" : "notFound";
  }

  /** キャンバスの枠の位置（今ある画面の分だけ。消えた画面の行は返さない）。 */
  async boardPositions(): Promise<Array<{ name: string; x: number; y: number }>> {
    const { results } = await this.db
      .prepare(
        `SELECT p.name AS name, p.x AS x, p.y AS y FROM board_positions p
         JOIN screens s ON s.app = p.app AND s.name = p.name
         WHERE p.app = ? ORDER BY p.name`,
      )
      .bind(this.app)
      .all<{ name: string; x: number; y: number }>();
    return results;
  }

  /**
   * キャンバスの枠の位置をまとめて書く（画面ごとに上書き。書かなかった画面の位置はそのまま）。
   * 無い画面の分は飛ばす。書いた数を返す。
   */
  async saveBoardPositions(positions: ReadonlyArray<{ name: string; x: number; y: number }>, now: string): Promise<number> {
    if (positions.length === 0) return 0;
    const results = await this.db.batch(
      positions.map((p) =>
        this.db
          // 今ある画面の分だけ書く（無い画面の行を溜めない）。INSERT … SELECT の upsert は WHERE が要る（SQLite の決まり）。
          .prepare(
            `INSERT INTO board_positions (app, name, x, y, updated_at)
             SELECT ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM screens WHERE app = ? AND name = ?)
             ON CONFLICT (app, name) DO UPDATE SET x = excluded.x, y = excluded.y, updated_at = excluded.updated_at`,
          )
          .bind(this.app, p.name, p.x, p.y, now, this.app, p.name),
      ),
    );
    return results.reduce((sum, result) => sum + result.meta.changes, 0);
  }

  /** プレビュー用トークンを足す。ついでに期限切れのものを消す。 */
  async addPreviewToken(tokenHash: string, expiresAt: string, actor: string, now: string): Promise<void> {
    await this.db.batch([
      this.db.prepare("DELETE FROM preview_tokens WHERE expires_at <= ?").bind(now),
      this.db
        .prepare("INSERT INTO preview_tokens (app, token_hash, expires_at, created_by) VALUES (?, ?, ?, ?)")
        .bind(this.app, tokenHash, expiresAt, actor),
    ]);
  }

  async isPreviewTokenValid(tokenHash: string, now: string): Promise<boolean> {
    const row = await this.db
      .prepare("SELECT 1 AS found FROM preview_tokens WHERE app = ? AND token_hash = ? AND expires_at > ?")
      .bind(this.app, tokenHash, now)
      .first();
    return row !== null;
  }
}
