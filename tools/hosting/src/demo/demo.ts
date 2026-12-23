// 見本のアプリが読む、架空の API・画像・動画。読み取りだけで、中身はこのディレクトリのファイルをそのまま返す（D1 は使わない。
// 中身を変えるときはファイルを直して置き直す）。
//
//   GET /v1/demo/images/<名前>          見本の画像（動く画像 confetti.webp・confetti.gif（images.ts）、動画の最初のコマ ripple.jpg（media.ts）、SVG の mark.svg（vectors.ts））
//   GET /v1/demo/videos/<名前>          見本の動画（ripple.mp4。media.ts に埋め込んだもの。Range で一部だけも返す）
//
// 本物のアプリでは、ここはアプリ自身の API になる。画面の JSON は `request` の `endpoint` と `params` を書くだけで、
// どの URL を読むかはアプリの取得係（JsonUIDataFetcher）が決める。

import { DEMO_IMAGES } from "./images.ts";
import { DEMO_MEDIA } from "./media.ts";
import { DEMO_VECTORS } from "./vectors.ts";

/** 見本の API の応答。404 はその経路・商品が無い。 */
export type DemoResult = { status: 200; value: unknown } | { status: 404; message: string };

/** 見本のアプリの名前 → その API。 */
const ROUTES: ReadonlyMap<string, (path: readonly string[]) => DemoResult> = new Map<string, (path: readonly string[]) => DemoResult>([
]);

/** `/v1/demo/` より後ろのパス（URL の復号済み）に対する応答を決める。 */
export function demoRoute(path: readonly string[]): DemoResult {
  const [app = "", ...rest] = path;
  return ROUTES.get(app)?.(rest) ?? { status: 404, message: "その API は無い" };
}

/** 見本の画像。名前が無ければ `null`（名前は `images.ts`・`media.ts`・`vectors.ts` の画像のキーと完全に一致するものだけ。パスの区切りなどは通さない）。 */
export function demoImage(name: string): { type: string; bytes: Uint8Array<ArrayBuffer> } | null {
  const file = lookup(DEMO_IMAGES, name) ?? lookup(DEMO_MEDIA, name) ?? lookup(DEMO_VECTORS, name);
  return file !== null && file.type.startsWith("image/") ? decode(file) : null;
}

/** 見本の動画。名前が無ければ `null`（名前は `media.ts` の動画のキーと完全に一致するものだけ）。 */
export function demoVideo(name: string): { type: string; bytes: Uint8Array<ArrayBuffer> } | null {
  const file = lookup(DEMO_MEDIA, name);
  return file !== null && file.type.startsWith("video/") ? decode(file) : null;
}

/**
 * `Range` の見出し（`bytes=始め-終わり`・`bytes=始め-`・`bytes=-末尾の長さ`）から、返す範囲（両端を含む）を決める。
 * 見出しが無い・形が違う・範囲が 2 つ以上なら `null`（全体を 200 で返す）。始めが大きさ以上・末尾の長さが 0 なら `"unsatisfiable"`（416）。
 * 終わりが大きさを越えれば最後のバイトまでにする（動画のプレーヤー、特に iOS の AVPlayer は Range で読む）。
 */
export function byteRange(header: string | null, size: number): { start: number; end: number } | "unsatisfiable" | null {
  if (header === null) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (match === null) return null;
  const [, first = "", last = ""] = match;
  if (first === "" && last === "") return null;
  if (first === "") {
    const suffix = Number(last);
    if (suffix === 0 || size === 0) return "unsatisfiable";
    return { start: Math.max(0, size - suffix), end: size - 1 };
  }
  const start = Number(first);
  if (start >= size) return "unsatisfiable";
  const end = last === "" ? size - 1 : Math.min(Number(last), size - 1);
  return end < start ? null : { start, end };
}

function lookup(
  files: Readonly<Record<string, { readonly type: string; readonly base64: string }>>,
  name: string,
): { readonly type: string; readonly base64: string } | null {
  return Object.hasOwn(files, name) ? (files[name] ?? null) : null;
}

function decode(file: { readonly type: string; readonly base64: string }): { type: string; bytes: Uint8Array<ArrayBuffer> } {
  const binary = atob(file.base64);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return { type: file.type, bytes };
}
