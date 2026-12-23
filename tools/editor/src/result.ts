// 成功か失敗かを返す関数の結果の形。ok を見て分ける（"error" in で分けない。中身の JSON に error のキーがあっても取り違えない）。

/** 成功なら ok: true と中身 value、失敗なら ok: false と理由 error。 */
export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

/** 成功の結果。 */
export function ok<T>(value: T): Result<T> {
  return { ok: true, value };
}

/** 失敗の結果。 */
export function fail(error: string): { ok: false; error: string } {
  return { ok: false, error };
}
