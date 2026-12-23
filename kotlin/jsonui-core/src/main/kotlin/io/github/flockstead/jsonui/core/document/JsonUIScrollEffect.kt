package io.github.flockstead.jsonui.core.document

import io.github.flockstead.jsonui.core.JsonUIIssue
import io.github.flockstead.jsonui.core.JsonValue

/**
 * スクロールの位置に合わせて、子の見た目を毎フレーム変える効果（ノードの `scrollEffect`。仕様 13.9 節）。
 *
 * 効くのは、自分でスクロールする縦の `scroll` のすぐ中の子だけで、ほかの所では書いても何もしない（`sticky` と同じ）。
 * 位置は `state` に書かず、レンダラの中で毎フレーム [transform] で見た目に変える（`state` を通さないので、画面は描き直さない）。
 */
@ConsistentCopyVisibility
public data class JsonUIScrollEffect internal constructor(
    /** 先頭より手前へ引っ張った分だけ、下の辺を保って大きくするか（引き伸ばし）。効くのは見えている子のうち最初の子だけ（`onRefresh` のある `scroll` では効かない）。 */
    val stretch: Boolean,
    /** 上へ送った量に掛けて、子を下へずらす割合（0〜1）。0.5 なら子は中身の半分の速さで動く（視差）。既定は 0。 */
    val parallax: Double,
    /** 上へ送った量に合わせて、子の高さの分で消えていくか。 */
    val fade: Boolean,
) {
    /** 子に掛ける見た目の変化。拡大は子の下の辺の中央を中心にし、ずらしは拡大の後に掛ける。 */
    @ConsistentCopyVisibility
    public data class Transform internal constructor(
        /** 縦横に同じだけ掛ける倍率（1 以上）。 */
        val scale: Double,
        /** 下へずらす長さ（pt / dp。0 以上）。 */
        val translateY: Double,
        /** 不透明度（0〜1）。 */
        val opacity: Double,
    ) {
        public companion object {
            /** 何も変えない。 */
            public val IDENTITY: Transform = Transform(1.0, 0.0, 1.0)
        }
    }

    /**
     * 子の見た目の変化を決めます。
     *
     * [scrolled] は中身が子の上端を越えて上へ送られた長さ（スクロールの量 − 中身の中での子の上端。負なら 0、子の高さで頭打ち）、
     * [pulled] は中身を先頭より手前へ引っ張った長さ（負なら 0。見えている最初の子でない・`onRefresh` のある `scroll` の子には 0 を渡す）、[height] は子の高さ
     * （0 以下・有限でなければ何も変えない）。[reduceMotion]（端末の「視差効果を減らす」・「アニメーションを削除」）なら何も変えない。
     */
    public fun transform(scrolled: Double, pulled: Double, height: Double, reduceMotion: Boolean): Transform {
        if (reduceMotion || !height.isFinite() || height <= 0) return Transform.IDENTITY
        // -0 は 0 にそろえる（Swift と同じ値を返す）。
        val s = if (scrolled.isNaN()) 0.0 else scrolled.coerceIn(0.0, height) + 0.0
        val d = if (stretch && pulled.isFinite()) pulled.coerceAtLeast(0.0) else 0.0
        return Transform(
            scale = (height + d) / height,
            translateY = s * parallax,
            opacity = if (fade) 1 - s / height else 1.0,
        )
    }

    public companion object {
        /**
         * `scroll` のすぐ中の子のうち、引き伸ばす子の添字（仕様 13.9 節）。見えている子（[shown] が真）のうち最初の子が、
         * `sticky` を書かず `stretch` の効果を持つときだけ、その添字。[refreshes]（`onRefresh` で引っ張れる）なら `null`。
         */
        public fun stretchIndex(children: List<JsonUINode>, shown: (Int) -> Boolean, refreshes: Boolean): Int? {
            if (refreshes) return null
            val first = children.indices.firstOrNull(shown) ?: return null
            val child = children[first]
            return first.takeIf { child.sticky == null && child.scrollEffect?.stretch == true }
        }

        /** `scroll` のすぐ中の子 [child] に効かせる効果。`sticky` を書いた子には効かせない（仕様 13.9 節）。 */
        public fun of(child: JsonUINode): JsonUIScrollEffect? = child.scrollEffect.takeIf { child.sticky == null }

        /**
         * ノードの `scrollEffect` を読みます。`null`・キーが無い・何も変えない（`stretch`・`fade` が偽で `parallax` が 0）ときは `null`。
         * オブジェクトでなければ [location] に、`stretch`・`fade` が bool でない・`parallax` が数でないときはその場所に
         * `invalidNode` を報告します（読めない値は既定値）。`parallax` が 0〜1 の外なら報告して 0〜1 に収めます。
         */
        internal fun parse(value: JsonValue?, location: String, issues: MutableList<JsonUIIssue>): JsonUIScrollEffect? {
            if (value == null || value == JsonValue.Null) return null
            val f = value.objectValue ?: run {
                issues += JsonUIIssue(JsonUIIssue.Code.INVALID_NODE, location, "scrollEffect must be an object")
                return null
            }

            fun flag(key: String): Boolean {
                val v = f[key]?.takeIf { it != JsonValue.Null } ?: return false
                if (v is JsonValue.Bool) return v.value
                issues += JsonUIIssue(JsonUIIssue.Code.INVALID_NODE, "$location.$key", "scrollEffect '$key' must be a bool")
                return false
            }
            val stretch = flag("stretch")
            val fade = flag("fade")
            var parallax = 0.0
            f["parallax"]?.takeIf { it != JsonValue.Null }?.let { v ->
                val n = (v as? JsonValue.Number)?.value?.takeIf { it.isFinite() }
                if (n != null) {
                    parallax = n.coerceIn(0.0, 1.0) + 0.0
                    if (parallax != n) {
                        issues += JsonUIIssue(JsonUIIssue.Code.INVALID_NODE, "$location.parallax", "scrollEffect 'parallax' must be between 0 and 1")
                    }
                } else {
                    issues += JsonUIIssue(JsonUIIssue.Code.INVALID_NODE, "$location.parallax", "scrollEffect 'parallax' must be a number")
                }
            }
            if (!stretch && !fade && parallax <= 0) return null
            return JsonUIScrollEffect(stretch, parallax, fade)
        }
    }
}
