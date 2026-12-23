// D1 のうち、このパッケージが使う部分だけのインタフェース。
// Worker では D1 をそのまま渡し、テストでは Node の SQLite を包んだもの（test/sqlite-d1.ts）を渡す。

export interface SqlResult<T> {
  results: T[];
  meta: { changes: number };
}

export interface SqlStatement {
  bind(...values: Array<string | number | null>): SqlStatement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<SqlResult<T>>;
  run(): Promise<SqlResult<never>>;
}

export interface SqlDatabase {
  prepare(query: string): SqlStatement;
  /** 文をまとめて 1 つのトランザクションで順に実行する（途中で失敗したら全部取り消す）。 */
  batch(statements: SqlStatement[]): Promise<Array<SqlResult<unknown>>>;
}
