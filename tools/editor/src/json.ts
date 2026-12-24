// JSON の値の型と、キーを安全に書く小さな道具。React に触れない。

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
export type JsonObject = { [key: string]: Json };

/**
 * キーを自分のプロパティとして書く。`obj[key] = v` は `__proto__` のときにプロトタイプを差し替えてしまい、
 * そのキーが消える（JSON はどの名前のキーも持てる）。
 */
export function put(object: JsonObject, key: string, value: Json): void {
  Object.defineProperty(object, key, { value, enumerable: true, writable: true, configurable: true });
}

/**
 * 配列でないオブジェクトか。JsonObject に絞るが、中の値が Json かは見ない（浅い判定）。
 * もとから JSON と分かっている値（JSON.parse の結果・Json の中の値）に使う。外から来た unknown を 1 段ずつ読むときは isRecord。
 */
export function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** 配列でないオブジェクトか。中の値は unknown のまま（外から来た値を 1 段ずつ読むとき）。 */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * [make] の結果を JSON のオブジェクトごとに覚えて、同じオブジェクトなら作り直さない。画面のドキュメントのように、直すときは必ず
 * 新しいオブジェクトを作る（中を書き換えない）値にだけ使う。画面が多いと、1 文字打つたびに全部の画面で作り直すのが重い。
 */
export function perDocument<T>(make: (document: Json) => T): (document: Json) => T {
  const made = new WeakMap<object, { value: T }>();
  return (document) => {
    if (typeof document !== "object" || document === null) return make(document);
    let found = made.get(document);
    if (found === undefined) made.set(document, (found = { value: make(document) }));
    return found.value;
  };
}

/** 書き換えない JSON の文字列（JSON.stringify と同じ）。 */
export const jsonText: (document: Json) => string = perDocument((document) => JSON.stringify(document));

/** キーの順を保ったまま、オブジェクトを写す（`__proto__` の名前のキーも、ほかのキーと同じに自分のプロパティとして写す）。 */
export function copyObject(object: JsonObject): JsonObject {
  const result: JsonObject = {};
  for (const key of Object.keys(object)) put(result, key, object[key] as Json);
  return result;
}

/** JSON Pointer（RFC 6901）の 1 区切りの書き方にする。 */
export function escapeToken(key: string): string {
  return key.replace(/~/g, "~0").replace(/\//g, "~1");
}
