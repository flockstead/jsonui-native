// この窓の中だけの好み（キャンバスの見た目・ライト・ダーク・開いていたページ・アーカイブした画面を出すか）を覚える。
// 保存できない・読めない（プライベートな窓など）ときは、次に開いたとき既定に戻るだけなので知らせない。

/** 覚えた値。無い・読めないときは null。 */
export function recall(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** 値を覚える。 */
export function remember(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // 上のとおり、既定に戻るだけなので知らせない。
  }
}
