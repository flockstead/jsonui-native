// D1 の Cloudflare の API（POST …/query）の代わり。数を文字列で受け、Node の SQLite で batch を 1 つのトランザクションで回す。
import assert from "node:assert/strict";
import type { Fetch } from "../src/d1-http.ts";
import { createTestDatabase } from "./sqlite-d1.ts";

export function fakeD1Api(seen: Array<{ url: string; body: unknown }> = []): Fetch {
  const db = createTestDatabase();
  return async (url, init) => {
    const body = JSON.parse(init.body) as { batch: Array<{ sql: string; params: Array<string | null> }> };
    seen.push({ url, body });
    assert.equal(init.headers.Authorization, "Bearer secret-token");
    try {
      db.raw.exec("BEGIN");
      const result = body.batch.map(({ sql, params }) => {
        const statement = db.raw.prepare(sql);
        if (/^\s*select/i.test(sql)) return { success: true, results: statement.all(...params), meta: { changes: 0 } };
        const run = statement.run(...params);
        return { success: true, results: [], meta: { changes: Number(run.changes) } };
      });
      db.raw.exec("COMMIT");
      return Response.json({ success: true, errors: [], result });
    } catch (error) {
      db.raw.exec("ROLLBACK");
      return Response.json({ success: false, errors: [{ code: 7500, message: String(error) }] }, { status: 400 });
    }
  };
}
