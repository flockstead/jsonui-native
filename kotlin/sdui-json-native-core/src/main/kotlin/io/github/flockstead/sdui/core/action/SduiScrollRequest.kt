package io.github.flockstead.sdui.core.action

import io.github.flockstead.sdui.core.JsonNumberFormat
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.component.SduiListEntry
import io.github.flockstead.sdui.core.document.SduiNode
import io.github.flockstead.sdui.core.document.SduiScrollAlign

/**
 * `scrollTo` アクション（仕様 9 節）を評価したもの。ランナーが画面に渡し、画面が [target] の並びを動かす。
 * Swift の `SduiScrollRequest` と同じ。
 *
 * @property target 動かす `scroll`・`list`・`grid` の `id`。
 * @property animated 動きを付けるか。
 */
public data class SduiScrollRequest(val target: String, val position: Position, val animated: Boolean) {
    /** 行き先。 */
    public sealed interface Position {
        /** 先頭（横の並びでは書く向きの始まりの側。左から右の言語では左端）。 */
        public data object Top : Position

        /** 末尾（横の並びでは書く向きの終わりの側。左から右の言語では右端）。 */
        public data object Bottom : Position

        /** キー。`key` を評価した文字列（数値は [JsonNumberFormat.canonical] の形）と、枠のどこに合わせるか。 */
        public data class Key(val key: String, val align: SduiScrollAlign = SduiScrollAlign.START) : Position
    }

    public companion object {
        /**
         * `animated` のときに動かす時間（ミリ秒）。両 OS で同じにする（遠い節へ飛ぶタブで速すぎないように。仕様 9 節）。
         * 曲線は各 OS の標準のもの（Android は `FastOutSlowInEasing`、iOS は `easeInOut`）。
         */
        public const val ANIMATION_MILLIS: Int = 500

        /** 評価した `key` の値をキーの文字列にする。文字列はそのまま、数値は正規の形（`list` の `key` と同じ）。それ以外は `null`。 */
        public fun key(value: JsonValue): String? = when (value) {
            is JsonValue.Str -> value.value
            is JsonValue.Number -> if (value.value.isFinite()) JsonNumberFormat.canonical(value.value) else null
            else -> null
        }

        /**
         * `scroll` のすぐ中の子のうち、`id` が [key] と同じ最初のものの添字。比べるのは文字の並び
         * （NFC と NFD は別の `id`。`list` のキーと同じ）。無ければ `null`。
         */
        public fun childIndex(key: String, children: List<SduiNode>): Int? =
            children.indexOfFirst { it.id == key }.takeIf { it >= 0 }

        /** `list`・`grid` の項目のうち、キーが [key] のものの添字。`key` で引けなかった・重なった項目（`i:` のキー）は指せない。 */
        public fun entryIndex(key: String, entries: List<SduiListEntry>): Int? {
            val wanted = "k:$key"
            return entries.indexOfFirst { it.key == wanted }.takeIf { it >= 0 }
        }
    }
}
