// 管理 API（/v1/admin）を呼ぶ fetch。ふつうはそのまま（配信の Worker は Access のログインの cookie で確かめる）。
// 埋め込みで親が管理 API を持つとき（`?hosting=1`。#1640）は、親から受けたトークンを Authorization: Bearer に付ける。

import type { Fetch } from "./hosting-client.ts";

/** トークンを付けて送る fetch。断られた（401）ら、新しいトークンで 1 回だけ送り直す。トークンが無ければ付けずに送る。 */
export function bearerFetch(base: Fetch, token: (fresh: boolean) => Promise<string | null>): Fetch {
  return async (input, init = {}) => {
    const send = async (fresh: boolean) => {
      const value = await token(fresh);
      const headers = new Headers(init.headers);
      if (value !== null) headers.set("Authorization", `Bearer ${value}`);
      return base(input, { ...init, headers });
    };
    const first = await send(false);
    return first.status === 401 ? send(true) : first;
  };
}

/** 親から受けたトークンを ttlMs の間覚える（重なった頼みは 1 つにまとめる）。fresh なら覚えたものを捨てて頼み直す。 */
export function cachedToken(ask: () => Promise<string | null>, ttlMs: number, now: () => number = Date.now): (fresh: boolean) => Promise<string | null> {
  let held: { value: Promise<string | null>; at: number } | null = null;
  return (fresh) => {
    if (fresh || held === null || now() - held.at >= ttlMs) {
      const value = ask();
      const entry = { value, at: now() };
      held = entry;
      // 出せなかったら覚えない（次の頼みでもう一度聞く）。
      void value.then((token) => {
        if (token === null && held === entry) held = null;
      });
    }
    return held.value;
  };
}
