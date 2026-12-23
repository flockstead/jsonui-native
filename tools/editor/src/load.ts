// 配信から読む所（読み込み中・失敗・取り消し）を 1 か所のフックにまとめる（#1730）。
// 画面の部品は useEffect に「let cancelled = false … return () => { cancelled = true }」を書かず、ここの useLoad を使う。
import { useEffect, type DependencyList } from "react";

/**
 * 鍵 keys が変わるたびに（と、最初に描いたときに）load を 1 回呼ぶ。読み込みは外の仕組み（配信）なので effect に置くが、
 * effect を書くのはここだけにする。
 *
 * - keys には、変わったら読み直すべき値（load が読む props・state）を全部入れる。呼ぶのは鍵を変えた描画の load。
 * - 鍵が変わる・部品が消えると signal を abort する。取り消しが効くのは load が signal を見たときだけ：await の後で
 *   signal.aborted を見て、古い読み込みの結果で今の状態を書き換えない。読み込みと一緒に止めたいもの（時計など）は
 *   signal の abort で片づける。自前の番号で古い結果を捨てる所（押して読み直すのと重なる所）は signal を使わなくてよい。
 * - 読み直しは、押したとき・公開の知らせで鍵（読み直しの番号など）を変える。
 */
export function useLoad(load: (signal: AbortSignal) => unknown, keys: DependencyList): void {
  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
    // 鍵は呼び出し側が決める（load は描くたびに新しく作られるので鍵に入れない）。
  }, keys);
}
