/**
 * CSS の背景の画像（background-image: url(…)）を読む（#838）。純粋な関数だけ（DOM・Figma に触らない）。
 *
 * sdui-json-native の枠には背景の画像が無いので、取り込みは画像を枠の後ろに敷く層（image の部品）にする。写せるのは、
 * 枠を 1 枚の写真で覆う書き方だけ：いちばん下の層が url(…) の 1 枚で、上に重ねるのはグラデーション 1 つまで、
 * 大きさが cover・100% 100%（枠を埋める）か contain（全体を入れる）。大きさを px で決めた画像（アイコン・スプライト）や
 * 元の大きさで繰り返す画像は、写すと崩れるので error にして知らせる。
 */
import type { SnapshotBox } from "./html-snapshot-types.ts";
import { splitTopLevel } from "./html-style.ts";
import { fail, ok, type Result } from "./result.ts";

/** 背景の画像。`gradient` は画像の上に重ねたグラデーション（無ければ undefined）。 */
export type BackgroundPhoto = { url: string; contentMode: "fill" | "fit"; gradient?: string };

const URL_LAYER = /^url\(\s*(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|([^)\s]*))\s*\)$/i;

/**
 * background-image と background-size から、枠を覆う写真を読む。url(…) の層が無ければ null（グラデーションだけの背景）。
 * background-size は層ごとに , で区切り、足りなければ頭から繰り返す（CSS の決まり）。
 */
export function backgroundPhoto(image: string | undefined, size: string | undefined): Result<BackgroundPhoto> | null {
  const layers = splitTopLevel((image ?? "").trim(), ",").filter((layer) => layer !== "" && layer !== "none");
  const photos = layers.map((layer, index) => ({ match: URL_LAYER.exec(layer), index })).filter((p) => p.match !== null);
  if (photos.length === 0) return null;
  if (photos.length > 1) return fail("何枚も重ねた背景の画像");
  const photo = photos[0]!;
  // 上の層ほど先に書く。写真がいちばん下でなければ、写真の下にほかの層が描かれる。
  if (photo.index !== layers.length - 1) return fail("ほかの層の上に重ねた背景の画像");
  if (layers.length > 2) return fail("グラデーションを何枚も重ねた背景の画像");
  const sizes = splitTopLevel((size ?? "auto").trim(), ",");
  const own = (sizes[photo.index % sizes.length] ?? "auto").trim();
  const contentMode = /^(?:cover|100% 100%)$/.test(own) ? "fill" : own === "contain" ? "fit" : null;
  if (contentMode === null) {
    return fail(own === "auto" || own === "auto auto" ? "元の大きさで置く（繰り返す）背景の画像" : `大きさを決めた背景の画像（${own}。アイコン・スプライトなど）`);
  }
  const m = photo.match!;
  const url = (m[1] ?? m[2] ?? m[3] ?? "").replace(/\\(.)/g, "$1").trim();
  if (url === "") return fail("URL の無い背景の画像");
  const gradient = layers.length === 2 ? layers[0] : undefined;
  return ok(gradient === undefined ? { url, contentMode } : { url, contentMode, gradient });
}

/**
 * 枠の後ろに敷く写真の層の箱を作る（枠と同じ位置・大きさ・角丸の img）。重ねる層の決まり（z-index が負なら後ろ）で後ろに敷く。
 */
export function photoBox(box: SnapshotBox, url: string): SnapshotBox {
  const style: Record<string, string> = { position: "absolute", "z-index": "-1" };
  for (const [key, value] of Object.entries(box.style)) if (key.endsWith("-radius") && value !== undefined) style[key] = value;
  return { tag: "img", name: "背景の画像", kind: "element", x: box.x, y: box.y, width: box.width, height: box.height, style, children: [], src: url };
}

/** 枠の後ろに敷く単色の層の箱（写真の下に描く background-color。透ける写真・contain の余白で見える）。 */
export function colorBox(box: SnapshotBox, color: string): SnapshotBox {
  const style: Record<string, string> = { position: "absolute", "z-index": "-1", "background-color": color };
  for (const [key, value] of Object.entries(box.style)) if (key.endsWith("-radius") && value !== undefined) style[key] = value;
  return { tag: "div", name: "背景の色", kind: "element", x: box.x, y: box.y, width: box.width, height: box.height, style, children: [] };
}
