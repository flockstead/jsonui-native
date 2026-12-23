// 配信用の Worker（ROLE=public。誰でも読める）を大量アクセスから守る判定。
//
// 1. 公開中の応答は、Worker の前のキャッシュ（Workers Cache。scripts/public-config.mjs で有効にする）が返す。Worker も D1 も動かない。
//    `cacheable` が、D1 を読めない間も最後に配れた中身を返してよい、という印を付ける。
// 2. キャッシュを避けるための、使わないクエリ（`?x=1` など）の付いた要求は 400 で断る（`unknownQuery`）。
// 3. それでも Worker まで来た要求は、相手ごとに数えて、多すぎれば 429 で断る（`limited`）。
//
// 守れるもの: D1 の読み取りと CPU。
// 守れないもの: Worker への要求の数。キャッシュが返した分も断った分も 1 回と数えられるので、要求の数の上限（無料は 1 日 10 万回）は
// 使い切られうる。止めるには、Worker の手前で断る（自分のドメインに載せて WAF の決まりを置く）。

/** D1 が読めない・Worker が失敗したときに、キャッシュの古い中身を返してよい秒数（1 日）。 */
export const STALE_IF_ERROR_SECONDS = 24 * 60 * 60;

/** 受けるクエリの名前（src/api.ts の publicRoute が読むもの）。D1 を読まない見本の API（demo）は見ない。 */
const QUERIES: Record<string, readonly string[]> = {
  manifest: [],
  blobs: [],
  theme: ["channel"],
  themes: ["channel"],
  screens: ["channel", "locale"],
  apps: ["channel", "locale"],
  components: ["channel", "locale"],
};

const json = (status: number, error: string, message: string, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify({ error, message }), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*", ...headers },
  });

/** 配信が使わないクエリが付いていれば 400 の応答、無ければ null。 */
export function unknownQuery(url: URL): Response | null {
  const known = QUERIES[url.pathname.split("/")[2] ?? ""];
  if (known === undefined) return null;
  const extra = [...url.searchParams.keys()].find((name) => !known.includes(name));
  // 名前は送る側が決める文字なので、長いままでは返さない。
  return extra === undefined ? null : json(400, "unknownQuery", `使わないクエリ: ${extra.slice(0, 64)}`);
}

/**
 * 共有のキャッシュに置いてよい成功の応答に、Cloudflare のキャッシュだけが読む見出しを足す（端末には届かない）。
 * 新しさの秒数は Cache-Control と同じにし、失敗のときだけ古い中身を返せるようにする。
 */
export function cacheable(response: Response): Response {
  const age = /^public, max-age=(\d+)/.exec(response.headers.get("Cache-Control") ?? "")?.[1];
  if (response.status !== 200 || age === undefined) return response;
  const headers = new Headers(response.headers);
  headers.set("Cloudflare-CDN-Cache-Control", `public, max-age=${age}, stale-if-error=${STALE_IF_ERROR_SECONDS}`);
  return new Response(response.body, { status: response.status, headers });
}

/** Cloudflare の Rate Limiting の束縛（使う所だけ）。 */
export interface RateLimiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

/** 超えたときに待ってもらう秒数（数える窓と同じ）。 */
export const RETRY_AFTER_SECONDS = 60;

/**
 * 数える鍵。IPv4 はそのまま、IPv6 は前半の /64（1 台の端末が後ろの 64 ビットを自由に変えられるので、全体で数えると素通りになる）。
 * IP が無い・読めないときは、まとめて 1 つに数える（素通しにしない）。
 */
export function clientKey(ip: string | null): string {
  const text = (ip ?? "").trim().toLowerCase();
  if (text === "") return "unknown";
  if (!text.includes(":")) return text;
  // IPv4 を包んだ形（::ffff:192.0.2.1）は、中の IPv4 で数える。
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(text);
  if (mapped !== null) return mapped[1] as string;
  const halves = text.split("::");
  if (halves.length > 2) return "unknown";
  const head = (halves[0] as string) === "" ? [] : (halves[0] as string).split(":");
  const tail = halves.length === 1 || halves[1] === "" ? [] : (halves[1] as string).split(":");
  const missing = 8 - head.length - tail.length;
  if (halves.length === 1 ? missing !== 0 : missing < 1) return "unknown";
  const groups = [...head, ...Array<string>(halves.length === 1 ? 0 : missing).fill("0"), ...tail];
  if (!groups.every((group) => /^[0-9a-f]{1,4}$/.test(group))) return "unknown";
  return `${groups.slice(0, 4).map((group) => Number.parseInt(group, 16).toString(16)).join(":")}::/64`;
}

/**
 * 上限を超えた要求なら 429 の応答、そうでなければ null。束縛が無い（手元・自分で置いた人が付けていない）ときと、
 * 数える仕組みが失敗したときは通す（守りの故障で配信を止めない）。
 */
export async function limited(request: Request, limiter: RateLimiter | undefined): Promise<Response | null> {
  if (limiter === undefined) return null;
  try {
    const { success } = await limiter.limit({ key: clientKey(request.headers.get("CF-Connecting-IP")) });
    if (success) return null;
  } catch (error) {
    console.error("連打を数える仕組みが失敗した（通す）", error);
    return null;
  }
  return json(429, "tooManyRequests", "要求が多すぎる。少し待ってからやり直す", { "Retry-After": String(RETRY_AFTER_SECONDS) });
}
