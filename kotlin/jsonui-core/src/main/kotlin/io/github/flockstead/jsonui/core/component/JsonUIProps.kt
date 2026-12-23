package io.github.flockstead.jsonui.core.component

import io.github.flockstead.jsonui.core.JsonUIIssueReporter
import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.expression.JsonUITemplate
import io.github.flockstead.jsonui.core.style.JsonUIColor
import io.github.flockstead.jsonui.core.style.JsonUITheme
import io.github.flockstead.jsonui.core.style.PropReader

/**
 * アプリが登録したカスタムコンポーネント（#7）の、評価済みの `props` を型ごとに読む（仕様 13.3 節。Swift の `JsonUIProps` と同じ）。
 *
 * どの読み方も、キーが無い・`null` なら `null` で報告しない。読めない値は `<location>.<key>` に `invalidProp` を報告して `null`。
 * キーは正規化せず、コードポイントの並びで比べる。文字列から数値・bool への読み替えはしない。
 *
 * 読むたびに報告するので、`props` の評価結果が変わったときだけ読む（再コンポーズのたびに読むと、同じ報告が出続ける）。
 */
public class JsonUIProps(
    /** 評価済みの `props`。 */
    public val values: Map<String, JsonValue>,
    /** `props` の場所（`body.children.0.props`）。報告はこの下（`<location>.<key>`）に出す。 */
    public val location: String,
    /** 長さ・色のトークンを値に置き換えるテーマ。 */
    private val theme: JsonUITheme? = null,
    /** 読めない値の報告先。 */
    private val reporter: JsonUIIssueReporter?,
) {
    private val reader = PropReader(values, location, reporter, theme)

    /** 値をそのまま。`null` は `null`。`-0` はそろえない（数として比べるなら [number] で読む）。 */
    public fun value(key: String): JsonValue? = reader.read(key, "any value") { it }

    /** 文字列だけ。 */
    public fun string(key: String): String? = reader.read(key, "a string") { it.stringValue }

    /** 文字。数値・bool は `${}` の埋め込みと同じ形にする。配列・オブジェクトは報告する。 */
    public fun text(key: String): String? =
        reader.read(key, "a string, number or bool") { v -> if (v is JsonValue.Array || v is JsonValue.Object) null else JsonUITemplate.embed(v) }

    /** 数値。[range]（両端を含む）を渡せば、その外は報告する。`-0` は `0` にそろえる。 */
    public fun number(key: String, range: ClosedFloatingPointRange<Double>? = null): Double? {
        val expected = range?.let { "a number from ${format(it.start)} to ${format(it.endInclusive)}" } ?: "a number"
        return reader.number(key, expected) { range == null || it in range }
    }

    /** 整数の値（`3.0` も整数）。[range]（両端を含む）の外は報告する。既定は 32 ビットの全体。 */
    public fun integer(key: String, range: IntRange = INT32_RANGE): Int? =
        reader.read(key, "an integer from ${range.first} to ${range.last}") { v ->
            v.numberValue?.takeIf { it == kotlin.math.truncate(it) && it >= range.first && it <= range.last }?.toInt()
        }

    /** `true` / `false`。 */
    public fun bool(key: String): Boolean? = reader.bool(key)

    /** 色（12 節）か、テーマの `@color/…`。 */
    public fun color(key: String): JsonUIColor? = reader.color(key)

    /** 長さ（0〜10000）か、テーマの `@space/…`・`@radius/…`。 */
    public fun length(key: String): Double? = reader.length(key)

    /** [names] のどれか。大文字小文字を区別し、正規化しない。[names] が空なら、どの値も読めない。 */
    public fun choice(key: String, names: List<String>): String? =
        reader.read(key, names.joinToString(", ")) { v -> v.stringValue?.takeIf { it in names } }

    /** 配列をそのまま。 */
    public fun array(key: String): List<JsonValue>? = reader.read(key, "an array") { it.arrayValue }

    /** オブジェクトをそのまま。中の値を同じ決まりで読むなら [props]。 */
    public fun fields(key: String): Map<String, JsonValue>? = reader.read(key, "an object") { it.objectValue }

    /** オブジェクトの中を、同じ決まりで読む読み手。報告の場所は `<location>.<key>.<中のキー>`、テーマと報告先は引き継ぐ。 */
    public fun props(key: String): JsonUIProps? = fields(key)?.let { JsonUIProps(it, "$location.$key", theme, reporter) }

    /** アプリ独自の確かめで読めなかったことを、`<location>.<key>` に `invalidProp` として報告する。 */
    public fun report(key: String, message: String) {
        reader.reportAt(key, message)
    }

    public companion object {
        /** 32 ビットの整数の範囲（[integer] の既定）。 */
        public val INT32_RANGE: IntRange = Int.MIN_VALUE..Int.MAX_VALUE

        /** 範囲の端を、4 節の数値の形で書く。 */
        private fun format(n: Double): String = JsonUITemplate.embed(JsonValue.Number(n))
    }
}
