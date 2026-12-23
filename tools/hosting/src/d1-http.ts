// D1 を Cloudflare の API（POST /accounts/<id>/d1/database/<id>/query）越しに src/sql.ts の形で使う。
// Worker の外（Workers Builds のデプロイ）から見本を公開するときだけ使う。Worker の中では D1 をそのまま渡す。
// 複数の文は 1 回の要求の `batch` で送る（D1 は batch を順に、1 つのトランザクションとして実行する）。
// 数は文字列にして送る（API の params は文字列の配列。列の型（INTEGER・REAL）で数に戻る）。

import type { SqlDatabase, SqlResult, SqlStatement } from "./sql.ts";

type Value = string | number | null;

interface QueryResult {
  results?: unknown[];
  success?: boolean;
  meta?: { changes?: number };
}

/** 要求を送る関数。テストでは差し替える。 */
export type Fetch = (input: string, init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal }) => Promise<Response>;

export interface D1HttpOptions {
  accountId: string;
  databaseId: string;
  token: string;
  fetch?: Fetch;
}

class HttpStatement implements SqlStatement {
  readonly db: D1HttpDatabase;
  readonly query: string;
  readonly values: Value[];

  constructor(db: D1HttpDatabase, query: string, values: Value[] = []) {
    this.db = db;
    this.query = query;
    this.values = values;
  }

  bind(...values: Value[]): SqlStatement {
    return new HttpStatement(this.db, this.query, values);
  }

  async first<T>(): Promise<T | null> {
    const { results } = await this.all<T>();
    return results[0] ?? null;
  }

  async all<T>(): Promise<SqlResult<T>> {
    const [result] = await this.db.send([this]);
    return result as SqlResult<T>;
  }

  async run(): Promise<SqlResult<never>> {
    const [result] = await this.db.send([this]);
    return { results: [], meta: (result as SqlResult<unknown>).meta };
  }
}

export class D1HttpDatabase implements SqlDatabase {
  private readonly options: D1HttpOptions;

  constructor(options: D1HttpOptions) {
    this.options = options;
  }

  prepare(query: string): SqlStatement {
    return new HttpStatement(this, query);
  }

  async batch(statements: SqlStatement[]): Promise<Array<SqlResult<unknown>>> {
    const own = statements.map((statement) => {
      if (!(statement instanceof HttpStatement)) throw new Error("別のデータベースの文は送れない");
      return statement;
    });
    return this.send(own);
  }

  /** 文をまとめて 1 回で送り、文ごとの結果を順に返す。数が合わない・失敗した文があれば投げる。 */
  async send(statements: readonly HttpStatement[]): Promise<Array<SqlResult<unknown>>> {
    if (statements.length === 0) return [];
    const { accountId, databaseId, token } = this.options;
    const fetcher: Fetch = this.options.fetch ?? ((input, init) => fetch(input, init));
    const batch = statements.map((statement) => ({
      sql: statement.query,
      params: statement.values.map((value) => (typeof value === "number" ? String(value) : value)),
    }));
    const response = await fetcher(`https://api.cloudflare.com/client/v4/accounts/${accountId}/d1/database/${databaseId}/query`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ batch }),
      // API が応えないままデプロイを止めない（D1 の API は 30 秒で打ち切る）。
      signal: AbortSignal.timeout(60_000),
    });
    const value = (await response.json().catch(() => ({}))) as { success?: boolean; result?: QueryResult[]; errors?: unknown };
    if (!response.ok || value.success === false || !Array.isArray(value.result)) {
      // アカウント ID は出さない（エラーの中身は D1 のメッセージだけ）。
      const errors = JSON.stringify(value.errors ?? null).replaceAll(accountId, "<account>");
      throw new Error(`D1 の問い合わせが失敗した（HTTP ${response.status}）: ${errors}`);
    }
    if (value.result.length !== statements.length) {
      throw new Error(`D1 の結果の数が合わない（送った文 ${statements.length}・結果 ${value.result.length}）`);
    }
    const failed = value.result.findIndex((result) => result.success === false);
    if (failed >= 0) {
      const errors = JSON.stringify(value.result[failed]).replaceAll(accountId, "<account>");
      throw new Error(`D1 の ${failed + 1} 番目の文が失敗した: ${errors}`);
    }
    return value.result.map((result) => ({ results: result.results ?? [], meta: { changes: result.meta?.changes ?? 0 } }));
  }
}
