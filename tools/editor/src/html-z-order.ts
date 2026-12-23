// 重ねる層の前後（z-index）の判定。純粋な関数（DOM に触らない）。
// CSS では、z-index を持つ位置指定（relative・sticky）の流れの子は、それより小さい z-index の absolute の層より手前に描く。
// 写真のカードで、写真の上に薄い黒の層（absolute・z-index 2）を敷き、文字（relative・z-index 5）をさらにその上に置く形では、
// 取り込みが層をみな流れの子の手前に重ね、文字が黒の層の下に沈んでいた。
import type { SnapshotBox } from "./html-snapshot-types.ts";

/** 箱の z-index（auto・読めなければ 0）。 */
export function zIndexOf(box: SnapshotBox): number {
  const z = Number.parseInt(box.style["z-index"] ?? "", 10);
  return Number.isFinite(z) ? z : 0;
}

/**
 * 枠の流れの子がみな z-index を持つ位置指定の箱なら、その最小の z-index。そうでなければ null
 * （位置指定でない流れの子・z-index の無い子は、absolute の層より奥に描くので、層を後ろへ回せない）。
 */
export function flowLayerZ(area: SnapshotBox): number | null {
  const flow = area.children.filter((c) => c.style.position !== "absolute" && c.style.position !== "fixed" && c.style.display !== "none" && c.width > 0 && c.height > 0);
  if (flow.length === 0) return null;
  const zs: number[] = [];
  for (const child of flow) {
    const z = Number.parseInt(child.style["z-index"] ?? "", 10);
    if ((child.style.position !== "relative" && child.style.position !== "sticky") || !Number.isFinite(z)) return null;
    zs.push(z);
  }
  return Math.min(...zs);
}

/** 層を z-index の小さい順（同じなら入れた順）に並べて入れる。layers と zs は同じ長さで、zs は入れた層の z-index。 */
export function insertByZ<T>(layers: T[], zs: number[], layer: T, z: number): void {
  const at = zs.findIndex((other) => other > z);
  const index = at < 0 ? layers.length : at;
  layers.splice(index, 0, layer);
  zs.splice(index, 0, z);
}
