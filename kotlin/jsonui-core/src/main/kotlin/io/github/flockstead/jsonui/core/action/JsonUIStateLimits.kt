package io.github.flockstead.jsonui.core.action

import io.github.flockstead.jsonui.core.JsonValue

/**
 * `setState` が書いた後の `state` の大きさの上限（仕様 9 節）。
 *
 * `${state.x}` で前の値を包み直す・複製する・つなぐ JSON は、上限が無いと 1 回の実行で値を指数的に膨らませ、
 * 比較の再帰でスタックがあふれたり、比較が終わらなかったり、メモリを使い切ったりする。
 * サーバの JSON は信用できない入力なので、書く前に `state` 全体を数え、超えるなら書かない。
 */
internal object JsonUIStateLimits {
    /** 入れ子の深さ（`state` のオブジェクトが 1 段目）。JSON のパースの上限と同じ。 */
    const val MAX_DEPTH: Int = 512

    /** 値の数（オブジェクト・配列・スカラーをそれぞれ 1 つ。同じ値を何度も持つときは出てくる回数だけ数える）。 */
    const val MAX_VALUES: Int = 100_000

    /** 文字列の長さの合計（UTF-16 の単位。キーは数えない。出てくる回数だけ数える）。 */
    const val MAX_STRING_LENGTH: Int = 1_000_000

    /** 上限の内に収まった値の大きさ。 */
    data class Size(val depth: Int, val values: Int, val stringLength: Int) {
        /** どの数も [other] 以下か。 */
        fun fitsIn(other: Size): Boolean = depth <= other.depth && values <= other.values && stringLength <= other.stringLength
    }

    /** 上限を超えていれば、どれを超えたかの説明。収まっていれば `null`。 */
    fun violation(value: JsonValue): String? = measure(value).second

    /**
     * 値の大きさと、上限を超えていればどれを超えたかの説明（超えていれば大きさは `null`）。
     *
     * 数えるのは上限に届くまでで、値がどれだけ大きくても [MAX_VALUES] 個より多くはたどらない。
     * 再帰は [MAX_DEPTH] 段で止まる。
     */
    fun measure(value: JsonValue): Pair<Size?, String?> {
        var depth = 0
        var values = 0
        var length = 0

        fun walk(value: JsonValue, enclosing: Int): String? {
            values += 1
            if (values > MAX_VALUES) return "more than $MAX_VALUES values"
            when (value) {
                is JsonValue.Str -> {
                    length += value.value.length
                    if (length > MAX_STRING_LENGTH) return "strings longer than $MAX_STRING_LENGTH in total"
                }
                is JsonValue.Array -> {
                    if (enclosing + 1 > MAX_DEPTH) return "nested more than $MAX_DEPTH deep"
                    depth = maxOf(depth, enclosing + 1)
                    for (item in value.items) walk(item, enclosing + 1)?.let { return it }
                }
                is JsonValue.Object -> {
                    if (enclosing + 1 > MAX_DEPTH) return "nested more than $MAX_DEPTH deep"
                    depth = maxOf(depth, enclosing + 1)
                    for (field in value.fields.values) walk(field, enclosing + 1)?.let { return it }
                }
                JsonValue.Null, is JsonValue.Bool, is JsonValue.Number -> Unit
            }
            return null
        }
        val exceeded = walk(value, 0)
        return if (exceeded != null) null to exceeded else Size(depth, values, length) to null
    }

    /**
     * 書く前の `state` がすでに上限を超えているときに、その書き込みを通してよいか。
     *
     * 上限を超えた `state`（初めの `state`・入力欄が書いた長い文字など、`setState` を通らずに入った値）でも、
     * 片付ける書き込みはできるように、書く値が上限の内に収まり、すでにある値を、それより大きくない値で置き換えるときだけ通す。
     * 書く値が上限を超えていれば通さないので、値を積み上げる書き込みはここでも止まる。
     */
    fun allowsShrinking(newValue: JsonValue, oldValue: JsonValue?): Boolean {
        // 書く先がまだ無いときは通さない（途中のオブジェクトを作って値が増えるので）。
        if (oldValue == null) return false
        val new = measure(newValue).first ?: return false
        val old = measure(oldValue).first ?: return true
        return new.fitsIn(old)
    }
}
