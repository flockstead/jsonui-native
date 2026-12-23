package io.github.flockstead.jsonui.core.component

/**
 * 下から並べる縦の `list`（チャット・コメント欄）が、下端に付いたままにするかを決める型（仕様 14.1 節）。
 *
 * レンダラは、ユーザーが指で触り始めた・離したら [dragging]、ユーザーのスクロールで位置が変わったら [scrolled]
 * （プログラムで動かした分は渡さない）、項目・大きさ（中身の高さ・見える高さ）が変わったら [layout] を呼び、
 * [layout] が返す動きどおりに下端へ動かす。
 * - 初めて項目が並んだとき: 下端から見せる（[Action.JUMP]。アニメーションなし）。
 * - 下端にいた（変わる前に [TOLERANCE] 以内だった）とき:
 *   - 末尾に項目が足された: 下端へ動かす（[Action.FOLLOW_ANIMATED]）。
 *   - 同じ項目のまま中身が伸びた・見える高さが縮んだ（キーボード）: 下端に付けたままにする（[Action.FOLLOW]。アニメーションなし）。
 * - ユーザーが触っている間: 位置を変えない（[Action.STAY]。少しずつ上へ引いても、下端へ引き戻さない）。
 * - 上へ読み返しているとき: 位置を変えない（[Action.STAY]。先頭に古い項目を足したときに見ている項目を保つのは、
 *   プラットフォームの並びの仕事）。
 *
 * 表は `schema/samples/lists/bottom-anchor.json`。メインスレッドから呼んでください。
 */
public class JsonUIBottomAnchor {
    /** 下端に付いたままにする動き。 */
    public enum class Action(public val rawValue: String) {
        /** 動かさない。 */
        STAY("stay"),

        /** 下端へ、アニメーションなしで動かす（初めて並んだとき）。 */
        JUMP("jump"),

        /** 下端に付けたままにする（アニメーションなし）。 */
        FOLLOW("follow"),

        /** 下端へ、アニメーションで動かす（末尾に項目が足されたとき）。 */
        FOLLOW_ANIMATED("followAnimated"),
    }

    /** 下端にいる（最後に分かった位置で）。項目が並ぶ前は `true`。 */
    public var atBottom: Boolean = true
        private set

    /** 初めて項目が並んで、下端へ動かした。 */
    private var appeared = false

    /** 前の [layout] の末尾の項目のキー（UTF-16 の並び = Unicode スカラーの並びで比べる）。 */
    private var lastKey: String? = null

    /** ユーザーが触っている。 */
    private var touching = false

    /** ユーザーが指で触り始めた（`true`）・離した（`false`）。触っている間は [layout] が動かさない。 */
    public fun dragging(active: Boolean) {
        touching = active
    }

    /** ユーザーがスクロールした。下端にいるかを覚え直す（分からない大きさなら前のまま）。 */
    public fun scrolled(offset: Double, content: Double, viewport: Double) {
        isAtBottom(offset, content, viewport)?.let { atBottom = it }
    }

    /**
     * 項目・大きさが変わった。[last] は末尾の項目のキー（空なら `null`）、[count] は項目の数。
     * 動き（[Action]）を返し、そのあと下端にいるかを覚え直す（動かすなら下端にいる）。
     */
    public fun layout(last: String?, count: Int, offset: Double, content: Double, viewport: Double): Action {
        val previous = lastKey
        lastKey = last
        if (count <= 0 || last == null) {
            // 項目が無い間は、次に並んだときに下端から見せる。
            appeared = false
            atBottom = true
            return Action.STAY
        }
        val action = when {
            !appeared -> {
                appeared = true
                Action.JUMP
            }
            touching || !atBottom -> Action.STAY
            last != previous -> Action.FOLLOW_ANIMATED
            else -> Action.FOLLOW
        }
        if (action == Action.STAY) scrolled(offset, content, viewport) else atBottom = true
        return action
    }

    public companion object {
        /** 下端から、この長さ（pt / dp）以内なら下端にいるとみなす。 */
        public const val TOLERANCE: Double = 24.0

        /**
         * 上端からのスクロール量 [offset]・中身の長さ [content]・見える長さ [viewport] で、下端にいるか。
         * 中身が見える長さより短いときは下端にいる。どれかが数でない（NaN・無限）ときは `null`（分からない）。
         */
        public fun isAtBottom(offset: Double, content: Double, viewport: Double): Boolean? {
            if (!offset.isFinite() || !content.isFinite() || !viewport.isFinite()) return null
            return content - viewport - offset <= TOLERANCE
        }
    }
}
