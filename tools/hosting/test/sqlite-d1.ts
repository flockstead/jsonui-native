// テスト用に、Node の SQLite（node:sqlite）を D1 と同じ形（src/sql.ts）で包む。
// マイグレーション（migrations/*.sql）を順に流した空のデータベースを作る。

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { SqlDatabase, SqlResult, SqlStatement } from "../src/sql.ts";

type Value = string | number | null;

class Statement implements SqlStatement {
  readonly db: DatabaseSync;
  readonly query: string;
  readonly values: Value[];

  constructor(db: DatabaseSync, query: string, values: Value[] = []) {
    this.db = db;
    this.query = query;
    this.values = values;
  }

  bind(...values: Value[]): SqlStatement {
    // D1 は 1 つの問い合わせに渡せる値を 100 までにしている（超えると実行で失敗する）。
    if (values.length > 100) throw new Error(`D1 に渡せる値は 100 まで（${values.length}）`);
    return new Statement(this.db, this.query, values);
  }

  async first<T>(): Promise<T | null> {
    return (this.db.prepare(this.query).get(...this.values) as T | undefined) ?? null;
  }

  async all<T>(): Promise<SqlResult<T>> {
    return { results: this.db.prepare(this.query).all(...this.values) as T[], meta: { changes: 0 } };
  }

  async run(): Promise<SqlResult<never>> {
    return this.runSync();
  }

  runSync(): SqlResult<never> {
    // D1 の batch は、読む文の行も返す（書く文は空）。
    if (/^\s*(SELECT|WITH)\b/i.test(this.query)) {
      return { results: this.db.prepare(this.query).all(...this.values) as never[], meta: { changes: 0 } };
    }
    const result = this.db.prepare(this.query).run(...this.values);
    return { results: [], meta: { changes: Number(result.changes) } };
  }
}

export function createTestDatabase(): SqlDatabase & { raw: DatabaseSync } {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  const dir = join(import.meta.dirname, "../migrations");
  for (const file of readdirSync(dir).filter((name) => name.endsWith(".sql")).sort()) {
    db.exec(readFileSync(join(dir, file), "utf8"));
  }
  return {
    raw: db,
    prepare: (query) => new Statement(db, query),
    async batch(statements) {
      db.exec("BEGIN");
      try {
        const results = statements.map((statement) => (statement as Statement).runSync());
        db.exec("COMMIT");
        return results;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
  };
}
