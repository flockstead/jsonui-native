// 重ねて切り替えるスライド（フェードのカルーセル）の前処理。純粋な関数（DOM に触らない）。
// フェードで切り替えるスライドの部品は、札を横に並べたまま札ごとの transform で同じ位置へ重ね、見せない札を opacity: 0 にする。
// 取り込みは札を描いた順に横へ並べるので、そのままだと見えない札と見えている札が窓の幅を分け合い、どちらも半分の幅に縮む。
// 見えている兄弟の札と左上・幅が重なる opacity: 0 の札は、ブラウザでも見えないので落とす。
import type { SnapshotBox } from "./html-snapshot-types.ts";

/** 描いた位置の比べの許し（px）。 */
const SLACK = 1.5;
/** 木をたどる深さの上限（深すぎる木で止まらないように）。 */
const MAX_DEPTH = 512;

const transparent = (box: SnapshotBox): boolean => Number.parseFloat(box.style.opacity ?? "1") === 0;
const shown = (box: SnapshotBox): boolean => box.style.display !== "none" && box.style.visibility !== "hidden" && box.width > 0 && box.height > 0;
// 札の高さを中身なりにする部品では、見えない札の中身が長いと札が見えている札より高い（左上と幅は同じ）。高さの違う組は、同じ名前（タグとクラス）の
// 札どうしのときだけ重なりとみなす（カードを覆う透明なリンクは、上の文字と左上・幅が同じでも札ではない）。
const same = (a: SnapshotBox, b: SnapshotBox): boolean =>
  Math.abs(a.x - b.x) <= SLACK && Math.abs(a.y - b.y) <= SLACK && Math.abs(a.width - b.width) <= SLACK && (Math.abs(a.height - b.height) <= SLACK || a.name === b.name);

/** 見えている兄弟とぴったり重なる透明な子を落とした木（変わらなければ同じオブジェクト）。 */
export function dropFadedSlides(root: SnapshotBox): SnapshotBox {
  const visit = (box: SnapshotBox, depth: number): SnapshotBox => {
    if (depth > MAX_DEPTH || box.children.length === 0) return box;
    const visible = box.children.filter((c) => shown(c) && !transparent(c));
    const kept = box.children.filter((c) => !(transparent(c) && shown(c) && visible.some((v) => same(v, c))));
    let changed = kept.length !== box.children.length;
    const children = kept.map((c) => {
      const next = visit(c, depth + 1);
      if (next !== c) changed = true;
      return next;
    });
    return changed ? { ...box, children } : box;
  };
  return visit(root, 0);
}
