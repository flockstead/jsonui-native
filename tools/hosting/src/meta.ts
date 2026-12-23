// エディタで画面・部品の束を整理するための情報（#999）：タグ・公開期間・アーカイブ。
// エディタだけが使う。配信する画面ドキュメントにも manifest にも入れない（ライブラリ・スキーマは変えない）。
// 公開期間は一覧で「公開中・予定・終了」に分けて見せるためだけのもので、配信は見ない（期間で自動で配信から外すのは別の段）。
//
// 読み書きの判定（本文の検査）はここに置き、D1 には `MetaStore` が書く。

import { isObject } from "./document.ts";
import type { SqlDatabase } from "./sql.ts";


/** 1 つの札に付けられるタグの数。 */
export const MAX_TAGS_PER_ENTRY = 20;
/** タグ 1 つの長さ（コードポイントの数）。 */
export const MAX_TAG_LENGTH = 40;
/** 一度に書ける札の数（タグの名前の変更・まとめての付け外しで、全部の札を 1 回で書けるように多めに取る）。 */
export const MAX_META_ENTRIES = 500;
/** 本文の大きさの上限。 */
export const MAX_META_BYTES = 512 * 1024;

/**
 * 整理の情報を付けられる札の名前：画面（英数字で始まる名前）と部品の束（`_components.<名前>`）。
 * テーマ・骨格・テストの札は数が増えないので対象にしない。
 */
export const META_ENTRY_NAME = /^(_components\.)?[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

/** 札 1 つの整理の情報。 */
export interface EntryMeta {
  tags: string[];
  /** 公開期間の始まり（UTC の ISO 8601。決めていなければ null）。 */
  startsAt: string | null;
  /** 公開期間の終わり。 */
  endsAt: string | null;
  /** アーカイブした時刻（していなければ null）。 */
  archivedAt: string | null;
  actor: string;
  updatedAt: string;
}

/**
 * 札 1 つへの書き込み。書いた項目だけを変え、書かなかった項目は今のまま（2 人が別の項目を同時に直しても互いに消さない）。
 * `tags` は付けるタグ全部で置き換える。`archived` は true でアーカイブ（もうしていれば時刻はそのまま）、false で戻す。
 */
export interface MetaPatch {
  name: string;
  tags?: string[];
  startsAt?: string | null;
  endsAt?: string | null;
  archived?: boolean;
}

type Parsed = { ok: true; patches: MetaPatch[] } | { ok: false; message: string };

/**
 * タグを整える：前後の空白を外し、NFC にそろえる。空・長すぎる・制御文字を含むものは null。
 * 大文字小文字は区別する（「AB」と「ab」は別のタグ。ロケールに依存する比べ方をしない）。
 */
export function normalizeTag(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const tag = value.normalize("NFC").trim();
  if (tag.length === 0 || [...tag].length > MAX_TAG_LENGTH) return null;
  // 制御文字（改行・タブを含む）は一覧の表示と書き出しを崩すので入れない。
  if (/[\p{Cc}\p{Cf}\u2028\u2029]/u.test(tag.replace(/\u200d/g, ""))) return null;
  return tag;
}

/** 日時を UTC の ISO 8601（toISOString の形）にそろえる。時差の無い文字列（どの時刻か決まらない）は読まない。 */
export function normalizeInstant(value: unknown): string | null | undefined {
  if (value === null) return null;
  if (typeof value !== "string") return undefined;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/.test(value)) return undefined;
  const time = Date.parse(value);
  if (!Number.isFinite(time)) return undefined;
  const iso = new Date(time).toISOString();
  // 2026-02-30 のような無い日付は Date.parse が繰り上げるので、日付の部分が変わらないことを確かめる（時差を戻して比べる）。
  const offset = /(Z|([+-])(\d{2}):(\d{2}))$/.exec(value);
  const minutes = offset === null || offset[1] === "Z" ? 0 : (offset[2] === "-" ? -1 : 1) * (Number(offset[3]) * 60 + Number(offset[4]));
  if (new Date(time + minutes * 60_000).toISOString().slice(0, 10) !== value.slice(0, 10)) return undefined;
  return iso;
}

/**
 * `{ "meta": { "<札の名前>": { "tags"?: [...], "startsAt"?: 日時|null, "endsAt"?: 日時|null, "archived"?: bool } } }` を読む。
 * 1 つでも読めなければ全部断る（一部だけ書かない）。
 */
export function parseMetaPatches(text: string): Parsed {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { ok: false, message: "JSON として読めない" };
  }
  const meta = isObject(value) ? value.meta : undefined;
  if (!isObject(meta)) return { ok: false, message: "meta（札の名前 → 書く項目のオブジェクト）が要る" };
  const names = Object.keys(meta);
  if (names.length > MAX_META_ENTRIES) return { ok: false, message: `一度に書けるのは ${MAX_META_ENTRIES} 個まで` };
  const patches: MetaPatch[] = [];
  for (const name of names) {
    const label = JSON.stringify(name).slice(0, 80);
    if (!META_ENTRY_NAME.test(name)) return { ok: false, message: `札の名前が読めない: ${label}` };
    const fields = meta[name];
    if (!isObject(fields)) return { ok: false, message: `${label} の値はオブジェクト` };
    const unknown = Object.keys(fields).filter((key) => !["tags", "startsAt", "endsAt", "archived"].includes(key));
    if (unknown.length > 0) return { ok: false, message: `${label} に知らない項目: ${unknown.join(", ").slice(0, 80)}` };
    const patch: MetaPatch = { name };
    if ("tags" in fields) {
      if (!Array.isArray(fields.tags)) return { ok: false, message: `${label} の tags は文字列の配列` };
      const tags: string[] = [];
      for (const raw of fields.tags) {
        const tag = normalizeTag(raw);
        if (tag === null) return { ok: false, message: `${label} のタグは 1〜${MAX_TAG_LENGTH} 文字で、改行などの制御文字を含まない` };
        if (!tags.includes(tag)) tags.push(tag);
      }
      if (tags.length > MAX_TAGS_PER_ENTRY) return { ok: false, message: `${label} のタグは ${MAX_TAGS_PER_ENTRY} 個まで` };
      patch.tags = tags;
    }
    for (const key of ["startsAt", "endsAt"] as const) {
      if (!(key in fields)) continue;
      const instant = normalizeInstant(fields[key]);
      if (instant === undefined) return { ok: false, message: `${label} の ${key} は時差付きの ISO 8601 の日時か null` };
      patch[key] = instant;
    }
    if (patch.startsAt != null && patch.endsAt != null && patch.startsAt > patch.endsAt) {
      return { ok: false, message: `${label} の公開期間の始まりが終わりより後` };
    }
    if ("archived" in fields) {
      if (typeof fields.archived !== "boolean") return { ok: false, message: `${label} の archived は true か false` };
      patch.archived = fields.archived;
    }
    patches.push(patch);
  }
  return { ok: true, patches };
}

interface MetaRow {
  name: string;
  tags: string;
  starts_at: string | null;
  ends_at: string | null;
  archived_at: string | null;
  actor: string;
  updated_at: string;
}

function parseTags(text: string): string[] {
  try {
    const value: unknown = JSON.parse(text);
    return Array.isArray(value) ? value.filter((tag): tag is string => typeof tag === "string") : [];
  } catch {
    // 書くのはこのファイルだけなので読めないはずはない。読めなければタグ無しとして見せる（一覧を止めない）。
    console.warn("entry_meta.tags が読めない", text.slice(0, 80));
    return [];
  }
}

/** 書いた結果。`period` は書いた後の公開期間の始まりが終わりより後になった（何も書かない）。 */
export type MetaSaveResult = { ok: true; saved: number } | { ok: false; reason: "period" };

/** 整理の情報を D1 に読み書きする。 */
export class MetaStore {
  private readonly db: SqlDatabase;
  /** 札を分けるアプリの名前（Store と同じ）。 */
  private readonly app: string;

  constructor(db: SqlDatabase, app = "default") {
    this.db = db;
    this.app = app;
  }

  /** 今ある札の分だけ（消えた札の行は返さない）。名前の順。 */
  async all(): Promise<Map<string, EntryMeta>> {
    const { results } = await this.db
      .prepare(
        `SELECT m.name AS name, m.tags AS tags, m.starts_at AS starts_at, m.ends_at AS ends_at, m.archived_at AS archived_at,
                m.actor AS actor, m.updated_at AS updated_at
         FROM entry_meta m JOIN screens s ON s.app = m.app AND s.name = m.name
         WHERE m.app = ? ORDER BY m.name`,
      )
      .bind(this.app)
      .all<MetaRow>();
    return new Map(
      results.map((row) => [
        row.name,
        { tags: parseTags(row.tags), startsAt: row.starts_at, endsAt: row.ends_at, archivedAt: row.archived_at, actor: row.actor, updatedAt: row.updated_at },
      ]),
    );
  }

  /**
   * まとめて書く（1 つのトランザクション）。無い札の分は飛ばす。書いた後の公開期間が逆になる札が 1 つでもあれば、何も書かない。
   */
  async save(patches: readonly MetaPatch[], actor: string, now: string): Promise<MetaSaveResult> {
    if (patches.length === 0) return { ok: true, saved: 0 };
    const statements = patches.map((patch) => {
      const archivedAt = patch.archived === undefined ? null : patch.archived ? now : null;
      // 書いた項目だけを変える。has_* が 0 の項目は今の値のまま（新しい行では既定値）。
      return this.db
        .prepare(
          `INSERT INTO entry_meta (app, name, tags, starts_at, ends_at, archived_at, actor, updated_at)
           SELECT ?, ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM screens WHERE app = ? AND name = ?)
           ON CONFLICT (app, name) DO UPDATE SET
             tags = CASE WHEN CAST(? AS INTEGER) = 1 THEN excluded.tags ELSE entry_meta.tags END,
             starts_at = CASE WHEN CAST(? AS INTEGER) = 1 THEN excluded.starts_at ELSE entry_meta.starts_at END,
             ends_at = CASE WHEN CAST(? AS INTEGER) = 1 THEN excluded.ends_at ELSE entry_meta.ends_at END,
             archived_at = CASE WHEN CAST(? AS INTEGER) = 0 THEN entry_meta.archived_at
                                WHEN excluded.archived_at IS NULL THEN NULL
                                ELSE COALESCE(entry_meta.archived_at, excluded.archived_at) END,
             actor = excluded.actor, updated_at = excluded.updated_at`,
        )
        .bind(
          this.app,
          patch.name,
          JSON.stringify(patch.tags ?? []),
          patch.startsAt ?? null,
          patch.endsAt ?? null,
          archivedAt,
          actor,
          now,
          this.app,
          patch.name,
          patch.tags === undefined ? 0 : 1,
          patch.startsAt === undefined ? 0 : 1,
          patch.endsAt === undefined ? 0 : 1,
          patch.archived === undefined ? 0 : 1,
        );
    });
    try {
      const results = await this.db.batch(statements);
      return { ok: true, saved: results.reduce((sum, result) => sum + result.meta.changes, 0) };
    } catch (cause) {
      // 表の CHECK（始まり <= 終わり）だけを「期間が逆」として返す。ほかの失敗はそのまま投げる。
      if (String(cause).includes("CHECK constraint failed")) return { ok: false, reason: "period" };
      throw cause;
    }
  }

  /** 札を消したときに、その札の行を消す文（画面を消す batch に入れる）。 */
  deleteStatement(name: string) {
    return this.db
      .prepare("DELETE FROM entry_meta WHERE app = ? AND name = ? AND NOT EXISTS (SELECT 1 FROM screens WHERE app = ? AND name = ?)")
      .bind(this.app, name, this.app, name);
  }
}

/** API・書き出しで返す形（actor・updatedAt も返す。誰が最後に整理したかを一覧で見せられるように）。 */
export function metaView(meta: Map<string, EntryMeta>): Record<string, EntryMeta> {
  return Object.fromEntries(meta);
}
