// 疑似要素・mask で見せるアイコン（ヘッダーのメニュー・検索・カートなど）を画像の箱にする。
// 読み取り（html-snapshot.ts の pseudoIcon）が、文字も子も無い要素に icon（絵の URL と mask を塗る色）を付ける。
import type { SnapshotBox } from "./html-snapshot-types.ts";
import { svgDataUrl } from "./html-tables.ts";

/** data: の SVG を読む（base64・URL エンコードのどちらも）。SVG でなければ無い。 */
function svgOf(src: string): string | undefined {
  const m = /^data:image\/svg\+xml(;[^,]*)?,(.*)$/is.exec(src);
  if (m === null) return undefined;
  try {
    return /;base64/i.test(m[1] ?? "") ? atob(m[2] ?? "") : decodeURIComponent(m[2] ?? "");
  } catch {
    return undefined;
  }
}

/**
 * mask の絵は形（透けない所）だけが使われ、色は塗る色になる。data: の SVG なら、none でない塗り・線を塗る色に書き換え、
 * 塗りを書いていない根にも塗る色を付ける。外の URL の絵は書き換えられないので、そのまま（絵の色で描く）。
 */
export function tintedSrc(src: string, tint: string | undefined): string {
  if (tint === undefined || /^rgba\(0, 0, 0, 0\)$|^transparent$/.test(tint)) return src;
  const svg = svgOf(src);
  if (svg === undefined) return src;
  const painted = svg
    .replace(/\b(fill|stroke)\s*=\s*(["'])(?!none\2)[^"']*\2/gi, (_, name: string, quote: string) => `${name}=${quote}${tint}${quote}`)
    .replace(/\b(fill|stroke)\s*:\s*(?!none\b)[^;"'}]+/gi, (_, name: string) => `${name}:${tint}`)
    .replace(/<svg\b(?![^>]*\sfill\s*=)/i, `<svg fill="${tint}"`);
  return svgDataUrl(painted);
}

/**
 * icon を持つ、文字も子も無い箱を、同じ大きさの img の箱にする。icon が無ければ無い。
 * 絵が箱より小さく描かれていれば、箱を真ん中寄せの枠にし、その中に絵の大きさの img の箱を置く（大きなボタンの中の小さなアイコン）。
 */
export function iconBox(box: SnapshotBox): SnapshotBox | undefined {
  const icon = box.icon;
  if (icon === undefined || box.children.length > 0 || (box.text ?? "").trim() !== "") return undefined;
  const src = tintedSrc(icon.src, icon.tint);
  const { width, height } = icon;
  if (width === undefined || height === undefined) return { ...box, tag: "img", kind: "element", src, icon: undefined, children: [] };
  const image: SnapshotBox = {
    tag: "img",
    name: box.name,
    kind: "element",
    x: box.x + (box.width - width) / 2,
    y: box.y + (box.height - height) / 2,
    width,
    height,
    style: {},
    src,
    children: [],
  };
  const { "padding-top": _t, "padding-right": _r, "padding-bottom": _b, "padding-left": _l, ...rest } = box.style;
  const style = { ...rest, display: "flex", "flex-direction": "row", "justify-content": "center", "align-items": "center" };
  return { ...box, icon: undefined, style, children: [image] };
}
