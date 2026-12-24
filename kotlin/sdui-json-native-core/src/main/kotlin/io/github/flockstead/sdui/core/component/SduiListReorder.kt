package io.github.flockstead.sdui.core.component

import io.github.flockstead.sdui.core.JsonPath
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.style.PropReader
import kotlin.math.min

/**
 * 縦の `list` の行を、長押しして指で動かして並べ替える（`reorder`。仕様 14.1 節）。どこに置くか・端での流れる速さ・何を書くかは
 * ここで決め、レンダラは指の動きと行の枠だけを渡す。Swift の `SduiListReorder` と同じ。表は `schema/samples/lists/reorder.json`。
 */
public data class SduiListReorder(
    /** 並べ替えた後の配列を書く Store のパス（`state.` から始まる）。 */
    val bind: JsonPath,
    /** 読み上げの操作の言葉の言語。 */
    val language: SduiDateFormat.Language = SduiDateFormat.Language.EN,
) {
    /** 描いている行の枠（並びの向きの始まりと終わり。どの値も同じ座標）。[index] は今の並びの中の番号。 */
    public data class Row(val index: Int, val start: Double, val end: Double)

    /** 読み上げの操作「上へ」「下へ」の名前。 */
    public val moveUpLabel: String get() = SduiDateWords.of(language).moveUp
    public val moveDownLabel: String get() = SduiDateWords.of(language).moveDown

    public companion object {
        /** 指がこの長さより端に近いと、並びが流れる（pt / dp）。見える高さの 4 分の 1 を超えない。 */
        internal const val EDGE: Double = 60.0

        /** 端での流れる速さの上限（pt / dp 毎秒）。 */
        internal const val MAX_SPEED: Double = 900.0

        /**
         * 番号 [index] の行を [start]〜[end] まで動かしたとき、置く番号。下へは、動かしている行の下の端が次の行の真ん中に届いたら、
         * 上へは、上の端が前の行の真ん中を過ぎたら入れ替わる（高さの違う行でも、ちょうど真ん中でも、入れ替わった直後に戻らない）。
         * [rows] は描いている行だけでよい（順番は問わない）。数でない枠の行は見ない。
         */
        public fun target(index: Int, start: Double, end: Double, rows: List<Row>): Int {
            var down = index
            var up = index
            for (row in rows) {
                val center = (row.start + row.end) / 2
                if (row.index > index && end >= center) down = maxOf(down, row.index)
                if (row.index < index && start < center) up = minOf(up, row.index)
            }
            return if (down != index) down else up
        }

        /**
         * 指が [position]（見える範囲は [start]〜[end]）にあるときに、並びが流れる速さ（pt / dp 毎秒。下へ流れるほうが正）。
         * つかんだ所 [picked] からその向きへ動かすまでは流さない（端に近い行をつかんだだけで流れ出さない）。
         */
        public fun edgeSpeed(position: Double, picked: Double, start: Double, end: Double): Double {
            val length = end - start
            if (!position.isFinite() || !length.isFinite() || length <= 0) return 0.0
            val edge = min(EDGE, length / 4)
            val before = start + edge - position
            val after = position - (end - edge)
            return when {
                before > 0 && position < picked -> -MAX_SPEED * min(1.0, before / edge)
                after > 0 && position > picked -> MAX_SPEED * min(1.0, after / edge)
                else -> 0.0
            }
        }

        /**
         * `bind` の今の値 [current] の [from] 番を [to] 番へ動かした配列。書かないときは `null`：同じ場所に戻した・番号が範囲の外・
         * [current] が、描いている項目の値 [items] と同じ配列でない（動かしている間に替わった、`items` が `bind` と別の並び）。
         */
        public fun moved(current: JsonValue, items: List<JsonValue>, from: Int, to: Int): JsonValue? {
            val values = current.arrayValue ?: return null
            if (from == to || from !in values.indices || to !in values.indices || values != items) return null
            val result = values.toMutableList()
            result.add(to, result.removeAt(from))
            return JsonValue.Array(result)
        }

        /** `moved` が `null` のとき、`items` と `bind` が別の並びだったので書けなかったのか（同じ場所に戻しただけなら偽）。 */
        public fun mismatched(current: JsonValue, items: List<JsonValue>): Boolean = current.arrayValue != items
    }
}

/** `list` の `reorder`（`{"bind": パス, "locale": 言語}`）。無い・`null` は `null`。`bind` が無い・読めないときは報告して `null`。 */
internal fun PropReader.reorder(): SduiListReorder? {
    val fields = read("reorder", "{bind, locale}") { it.objectValue } ?: return null
    val at = "$propsLocation.reorder"
    reportUnknownKeysAt(fields, at, setOf("bind", "locale"), "unknown reorder key")
    val reader = nested(fields, at)
    val language = reader.read("locale", "a language tag such as \"ja\" or \"en\"") { v -> v.stringValue?.let(SduiDateFormat.Language::of) }
    val bind = reader.optionalBind()
    if (bind == null) {
        if (fields["bind"]?.isNull != false) reader.reportAt("bind", "'reorder' needs 'bind'")
        return null
    }
    return SduiListReorder(bind, language ?: SduiDateFormat.Language.EN)
}
