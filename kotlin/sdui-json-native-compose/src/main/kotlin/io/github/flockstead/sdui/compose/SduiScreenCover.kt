package io.github.flockstead.sdui.compose

import androidx.compose.runtime.ProvidableCompositionLocal
import androidx.compose.runtime.staticCompositionLocalOf

/**
 * 履歴の 1 項目の画面が、上に開いたモーダルに覆われているだけか（まだ「出ている」か）を `SduiView` に伝える口（仕様 1.1 節）。
 *
 * Android の履歴（Navigation 3 など）は、モーダルを開くと下の画面をコンポジションから外す。iOS は下の画面を描いたままなので、
 * そのままだと Android だけ下の画面の `onDisappear` が走り、閉じて戻ると `onAppear` が走る。覆われて外れた画面は、消えたことにせず
 * （データソースも止めず）、戻ったらそのまま続ける。`SduiNavigationHost`・`SduiTabHost` は自分で渡す。画面の遷移を自前で描く
 * アプリは、項目ごとに 1 つ作り（`remember`）、[LocalSduiScreenCover] で渡す。覆われたまま履歴から消えたら [close] を、
 * 履歴の表示ごと外れたら [leave] を呼ぶ（呼ばないと、覆われた画面のデータソースが動き続ける）。
 *
 * @param outer 外側の画面のもの（外側が覆われていれば、中の画面も覆われている）。
 * @param isCovered この画面が、上に開いたモーダルのために外れる・外れているか。下の画面を描いたまま重ねる開き方（シートなど）では
 *   偽にする。ノードが外れるときにメインスレッドで読むので、値を返すだけにする。
 */
public class SduiScreenCover(private val outer: SduiScreenCover? = null, private val isCovered: () -> Boolean) {
    /** 覆われて外れている `SduiView`。 */
    internal class Held(val leave: () -> Unit, val discard: () -> Unit)

    private val covered = LinkedHashMap<String, Held>()

    /** 預かっている画面のある、内側のもの（この画面の中に置いたホストの画面）。 */
    private val inner = LinkedHashSet<SduiScreenCover>()

    internal val covers: Boolean get() = isCovered() || outer?.covers == true

    /** [key] の `SduiView` が覆われて外れた。 */
    internal fun hold(key: String, held: Held) {
        covered[key] = held
        link()
    }

    /** [key] の `SduiView` が出直した。 */
    internal fun resume(key: String) {
        covered.remove(key)
        unlink()
    }

    private fun link() {
        val outer = outer ?: return
        outer.inner += this
        outer.link()
    }

    private fun unlink() {
        val outer = outer ?: return
        if (covered.isNotEmpty() || inner.isNotEmpty()) return
        outer.inner -= this
        outer.unlink()
    }

    /** 画面が履歴から消えた。覆われて外れていた `SduiView` の `onDisappear` を走らせ、残りの列とデータソースを止める。 */
    public fun close() {
        val gone = covered.values.toList()
        covered.clear()
        inner.toList().forEach { it.close() }
        unlink()
        gone.forEach { it.discard() }
    }

    /**
     * 履歴の表示ごと外れた・見えなくなった（別のタブを選んだなど。戻ることもある）。先に [isCovered] を偽にしてから呼ぶ。覆われて外れていた `SduiView` の `onDisappear` を走らせ、データソースを止める。
     * `state` は残し、戻って出直したら `onAppear` から始める。外側の画面も覆われただけなら（[outer]）、何もしない。
     */
    public fun leave() {
        if (outer?.covers == true) return
        covered.values.toList().forEach { it.leave() }
        inner.toList().forEach { it.leave() }
    }
}

/** `SduiView` が覆われているかを見る口。既定は `null`（外れたら消えたとみなす）。 */
public val LocalSduiScreenCover: ProvidableCompositionLocal<SduiScreenCover?> = staticCompositionLocalOf { null }
