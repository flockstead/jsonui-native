// リリース（#719）を D1 に読み書きする。いくつかの札の公開をまとめて 1 つのトランザクションで行い、まとめて戻す。
//
// 札の張り替えと履歴（events）の追記は、画面ごとの publish・rollback（store.ts）と同じ形で書く。どれか 1 つの札でも条件に
// 合わなければ、release_guard の NOT NULL の違反でトランザクションごと取り消す（D1 の batch は途中で失敗すると全部戻る）。
// 取り消したときは、条件をもう一度読んで、合わなかった札を返す。

import type { SqlDatabase, SqlStatement } from "./sql.ts";


/** リリースで動かした札 1 つ。`hash`・`previousHash` が null なのは「公開していない」。 */
export interface ReleaseEntry {
  name: string;
  hash: string | null;
  previousHash: string | null;
}

export interface Release {
  id: string;
  kind: "publish" | "rollback";
  note: string;
  /** 戻したリリース（kind が rollback のとき）。 */
  reverts: string | null;
  /** このリリースを戻したリリース。 */
  revertedBy: string | null;
  actor: string;
  at: string;
  entries: ReleaseEntry[];
}

export type ReleaseResult = { ok: true; release: Release } | { ok: false; reason: "conflict"; names: string[] } | { ok: false; reason: "notFound" } | { ok: false; reason: "reverted" };

interface ReleaseRow {
  id: string;
  kind: "publish" | "rollback";
  note: string;
  reverts: string | null;
  reverted_by: string | null;
  actor: string;
  at: string;
}

interface EntryRow {
  release_id: string;
  name: string;
  hash: string | null;
  previous_hash: string | null;
}

export class ReleaseStore {
  private readonly db: SqlDatabase;
  /** 札を分けるアプリの名前（Store と同じ）。 */
  private readonly app: string;

  constructor(db: SqlDatabase, app = "default") {
    this.db = db;
    this.app = app;
  }

  /** 新しい順のリリース（`limit` 件まで）。 */
  async list(limit = 50): Promise<Release[]> {
    const recent = "SELECT id FROM releases WHERE app = ? ORDER BY at DESC, rowid DESC LIMIT ?";
    // id を ? で並べると、D1 の 1 つの問い合わせに渡せる値の数（100）を超える（書き出しは 1000 件読む）。同じ並びの副問い合わせで引き、
    // 2 つを 1 つのトランザクションで読む（間に増えたリリースで、並びと札がずれないように）。
    const [rows, entryRows] = await this.db.batch([
      this.db.prepare(`SELECT id, kind, note, reverts, reverted_by, actor, at FROM releases WHERE id IN (${recent}) ORDER BY at DESC, rowid DESC`).bind(this.app, limit),
      this.db.prepare(`SELECT release_id, name, hash, previous_hash FROM release_entries WHERE release_id IN (${recent}) ORDER BY name`).bind(this.app, limit),
    ]);
    const results = (rows?.results ?? []) as ReleaseRow[];
    const entries = (entryRows?.results ?? []) as EntryRow[];
    return results.map((row) => toRelease(row, entries.filter((entry) => entry.release_id === row.id)));
  }


  async get(id: string): Promise<Release | null> {
    const row = await this.db
      .prepare("SELECT id, kind, note, reverts, reverted_by, actor, at FROM releases WHERE app = ? AND id = ?")
      .bind(this.app, id)
      .first<ReleaseRow>();
    if (row === null) return null;
    const { results } = await this.db
      .prepare("SELECT release_id, name, hash, previous_hash FROM release_entries WHERE release_id = ? ORDER BY name")
      .bind(id)
      .all<EntryRow>();
    return toRelease(row, results);
  }

  /**
   * 札をまとめて公開する。どの札も、`hash` が今の下書き・今の試す版・今の公開中の版のどれかであること（公開中と同じ札は
   * 何も変えずにリリースに入る）。1 つでも違えば何も変えずに `conflict` と合わなかった札の名前。
   * 張り替えた札には画面ごとの公開と同じく履歴（publish）を足し、試す版を止める。
   */
  async publish(id: string, entries: ReadonlyArray<{ name: string; hash: string }>, note: string, actor: string, now: string): Promise<ReleaseResult> {
    const statements: SqlStatement[] = [
      this.db.prepare("INSERT INTO releases (id, app, kind, note, actor, at) VALUES (?, ?, 'publish', ?, ?, ?)").bind(id, this.app, note, actor, now),
    ];
    for (const { name, hash } of entries) {
      statements.push(
        this.db
          .prepare(
            `INSERT INTO release_entries (release_id, name, hash, previous_hash)
             SELECT ?, name, ?, published_hash FROM screens
             WHERE app = ? AND name = ? AND (draft_hash = ? OR published_hash = ? OR EXISTS (
               SELECT 1 FROM rollouts r WHERE r.app = screens.app AND r.name = screens.name AND r.hash = ?))`,
          )
          .bind(id, hash, this.app, name, hash, hash, hash),
      );
    }
    statements.push(...this.guard(id, entries.length));
    for (const { name, hash } of entries) {
      statements.push(...this.repoint(name, hash, "publish", now, actor, "published_hash IS NOT ?", hash));
    }
    try {
      await this.db.batch(statements);
    } catch (error) {
      const names = await this.unpublishable(entries);
      if (names.length === 0) throw error;
      return { ok: false, reason: "conflict", names };
    }
    return { ok: true, release: (await this.get(id)) as Release };
  }

  /**
   * リリース `target` をまとめて戻す（新しいリリース `id` として記録する）。戻せるのは、どの札も今の公開中の版がそのリリースで
   * 公開した版のままのときだけ（後の公開・削除で動いた札が 1 つでもあれば何も変えずに `conflict`）。前に公開していなかった札は
   * 公開をやめる。戻した札は試す版も止める（画面ごとの rollback と同じ）。1 つのリリースを戻せるのは 1 回だけ（`reverted`）。
   */
  async rollback(id: string, target: string, note: string, actor: string, now: string): Promise<ReleaseResult> {
    const original = await this.get(target);
    if (original === null) return { ok: false, reason: "notFound" };
    if (original.revertedBy !== null) return { ok: false, reason: "reverted" };
    const statements: SqlStatement[] = [
      this.db
        .prepare("INSERT INTO releases (id, app, kind, note, reverts, actor, at) VALUES (?, ?, 'rollback', ?, ?, ?, ?)")
        .bind(id, this.app, note, target, actor, now),
      this.db.prepare("UPDATE releases SET reverted_by = ? WHERE app = ? AND id = ? AND reverted_by IS NULL").bind(id, this.app, target),
      this.db
        .prepare(
          `INSERT INTO release_entries (release_id, name, hash, previous_hash)
           SELECT ?, e.name, e.previous_hash, s.published_hash FROM release_entries e
           JOIN screens s ON s.app = ? AND s.name = e.name AND s.published_hash IS e.hash
           WHERE e.release_id = ?`,
        )
        .bind(id, this.app, target),
      // 戻したのが自分だけ（同時に 2 回戻されていない）ことも確かめる。
      this.db
        .prepare("INSERT INTO release_guard (ok) SELECT CASE WHEN (SELECT reverted_by FROM releases WHERE id = ?) = ? THEN 1 END")
        .bind(target, id),
      ...this.guard(id, original.entries.length),
    ];
    for (const entry of original.entries) {
      statements.push(...this.repoint(entry.name, entry.previousHash, "rollback", now, actor, "published_hash IS ?", entry.hash));
    }
    try {
      await this.db.batch(statements);
    } catch (error) {
      const latest = await this.get(target);
      if (latest?.revertedBy != null) return { ok: false, reason: "reverted" };
      const names = await this.moved(original.entries);
      if (names.length === 0) throw error;
      return { ok: false, reason: "conflict", names };
    }
    return { ok: true, release: (await this.get(id)) as Release };
  }

  /** リリース `id` の札が `count` 個そろっていなければ、NOT NULL の違反でトランザクションを取り消す（行はすぐ消す）。 */
  private guard(id: string, count: number): SqlStatement[] {
    return [
      this.db
        // 数は CAST で比べる。D1 の Cloudflare の API（src/d1-http.ts。デプロイが使う）は数を文字列で送り、count(*) と文字列の '1' は等しくない。
        .prepare("INSERT INTO release_guard (ok) SELECT CASE WHEN count(*) = CAST(? AS INTEGER) THEN 1 END FROM release_entries WHERE release_id = ?")
        .bind(count, id),
      this.db.prepare("DELETE FROM release_guard"),
    ];
  }

  /**
   * 札 `name` の公開中を `hash`（null なら公開をやめる）に向け、張り替えたときだけ履歴を足して試す版を止める。
   * `condition` は張り替える条件（`?` に `conditionValue`）。`changes()` は同じトランザクションの直前の文の件数。
   */
  private repoint(name: string, hash: string | null, kind: "publish" | "rollback", now: string, actor: string, condition: string, conditionValue: string | null): SqlStatement[] {
    const update = this.db
      .prepare(`UPDATE screens SET published_hash = ?, updated_at = ? WHERE app = ? AND name = ? AND ${condition}`)
      .bind(hash, now, this.app, name, conditionValue);
    const stop = this.db.prepare("DELETE FROM rollouts WHERE app = ? AND name = ? AND changes() > 0").bind(this.app, name);
    if (hash === null) return [update, stop];
    // 履歴は版のある張り替えだけ（公開をやめたことはリリースに残る）。
    return [
      update,
      this.db.prepare(`INSERT INTO events (app, name, kind, hash, actor, at) SELECT ?, ?, ?, ?, ?, ? WHERE changes() > 0`).bind(this.app, name, kind, hash, actor, now),
      stop,
    ];
  }

  /** まとめて公開できない札（無い・`hash` が下書きでも試す版でも公開中でもない）。 */
  private async unpublishable(entries: ReadonlyArray<{ name: string; hash: string }>): Promise<string[]> {
    const names: string[] = [];
    for (const { name, hash } of entries) {
      const row = await this.db
        .prepare(
          `SELECT 1 AS found FROM screens WHERE app = ? AND name = ? AND (draft_hash = ? OR published_hash = ? OR EXISTS (
             SELECT 1 FROM rollouts r WHERE r.app = screens.app AND r.name = screens.name AND r.hash = ?))`,
        )
        .bind(this.app, name, hash, hash, hash)
        .first();
      if (row === null) names.push(name);
    }
    return names;
  }

  /** リリースの後に公開中の版が動いた札（消した札も入る）。 */
  private async moved(entries: readonly ReleaseEntry[]): Promise<string[]> {
    const names: string[] = [];
    for (const entry of entries) {
      const row = await this.db.prepare("SELECT 1 AS found FROM screens WHERE app = ? AND name = ? AND published_hash IS ?").bind(this.app, entry.name, entry.hash).first();
      if (row === null) names.push(entry.name);
    }
    return names;
  }
}

function toRelease(row: ReleaseRow, entries: readonly EntryRow[]): Release {
  return {
    id: row.id,
    kind: row.kind,
    note: row.note,
    reverts: row.reverts,
    revertedBy: row.reverted_by,
    actor: row.actor,
    at: row.at,
    entries: entries.map((entry) => ({ name: entry.name, hash: entry.hash, previousHash: entry.previous_hash })),
  };
}
