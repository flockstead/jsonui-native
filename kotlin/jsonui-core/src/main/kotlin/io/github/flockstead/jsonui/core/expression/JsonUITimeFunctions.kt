package io.github.flockstead.jsonui.core.expression

import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.component.JsonUIDateFormat
import kotlin.math.abs
import kotlin.math.floor

/**
 * 時刻の差を扱う組み込み関数（仕様 5.4 節の「時刻の差」）: `timestamp`・`durationParts`・`formatDuration`・`relativeTime`。
 *
 * 時刻はエポック（1970-01-01T00:00:00Z）からのミリ秒の数値。今の時刻は関数の中で読まず、引数で渡す（`env.now` など）。
 * 同じ引数なら iOS と Android で同じ結果になる。引数の数・型が合わない・読めない値は、報告なしで `null`。
 * Swift の `JsonUITimeFunctions` と同じ。
 */
internal object JsonUITimeFunctions {
    val TABLE: Map<String, (List<JsonValue>) -> JsonValue> = mapOf(
        "timestamp" to ::timestamp,
        "durationParts" to ::durationParts,
        "formatDuration" to ::formatDuration,
        "relativeTime" to ::relativeTime,
    )

    /** 扱う時刻の絶対値の上限（ミリ秒）。0001 年〜9999 年がこの中に収まる。これより大きい数は読めない。 */
    const val MAX_MILLIS: Double = 1e15

    /** `timestamp(値)`: 時差の付いた日時の文字列（`formatDate` と同じ形。`Z` か `±HH:MM` が要る）をミリ秒に。数値はそのまま。 */
    fun timestamp(args: List<JsonValue>): JsonValue {
        if (args.size != 1) return JsonValue.Null
        return millis(args[0])?.let { JsonValue.Number(it) } ?: JsonValue.Null
    }

    /** 数値（有限で絶対値が [MAX_MILLIS] 以下）か、時差の付いた日時の文字列。日付だけ・時差の無い日時は、いつか決まらないので `null`。 */
    fun millis(v: JsonValue): Double? = when (v) {
        is JsonValue.Number -> v.value.takeIf { it.isFinite() && abs(it) <= MAX_MILLIS }
        is JsonValue.Str -> JsonUIDateFunctions.Moment.parse(v.value)?.let { m ->
            val offset = m.offset ?: return null
            val minutes = JsonUIDateFunctions.days(m.date).toLong() * 1440 + m.minutes - offset
            minutes.toDouble() * 60_000 + (m.second * 1000 + m.millisecond)
        }
        else -> null
    }

    /** 差（ミリ秒）を秒に。負は 0、小数の秒は切り捨てる。 */
    private fun seconds(v: JsonValue): Long? {
        val n = (v as? JsonValue.Number)?.value ?: return null
        if (!n.isFinite() || abs(n) > MAX_MILLIS * 2) return null
        return if (n <= 0) 0 else floor(n / 1000).toLong()
    }

    /** `durationParts(差)` → `{days, hours, minutes, seconds}`（時は 0〜23、分・秒は 0〜59）。 */
    fun durationParts(args: List<JsonValue>): JsonValue {
        if (args.size != 1) return JsonValue.Null
        val t = seconds(args[0]) ?: return JsonValue.Null
        return JsonValue.Object(
            mapOf(
                "days" to JsonValue.Number((t / 86400).toDouble()),
                "hours" to JsonValue.Number((t / 3600 % 24).toDouble()),
                "minutes" to JsonValue.Number((t / 60 % 60).toDouble()),
                "seconds" to JsonValue.Number((t % 60).toDouble()),
            ),
        )
    }

    /** 書式の字・その単位の秒の数・続けて書ける数の上限。大きい順。 */
    private val UNITS: List<Triple<Char, Long, Int>> = listOf(Triple('d', 86400L, 1), Triple('H', 3600L, 2), Triple('m', 60L, 2), Triple('s', 1L, 2))

    private sealed interface Piece {
        data class Literal(val text: String) : Piece

        data class Unit(val index: Int, val count: Int) : Piece
    }

    /**
     * `formatDuration(差, 書式)`: `d`（日）・`H`/`HH`（時）・`m`/`mm`（分）・`s`/`ss`（秒）と `'…'`。
     * 各単位は、書式にあるそれより大きい単位で割った余り（大きい単位が無ければ全部。`'mm:ss'` で 90 分は `90:00`）。
     */
    fun formatDuration(args: List<JsonValue>): JsonValue {
        if (args.size != 2) return JsonValue.Null
        val t = seconds(args[0]) ?: return JsonValue.Null
        val pattern = (args[1] as? JsonValue.Str)?.value ?: return JsonValue.Null
        val pieces = parse(pattern) ?: return JsonValue.Null
        val present = pieces.filterIsInstance<Piece.Unit>().map { it.index }.toSet()
        val out = StringBuilder()
        for (piece in pieces) {
            when (piece) {
                is Piece.Literal -> out.append(piece.text)
                is Piece.Unit -> {
                    val size = UNITS[piece.index].second
                    var value = t / size
                    // 書式にある、すぐ上の単位で割った余りにする。
                    val larger = (0 until piece.index).reversed().firstOrNull { it in present }
                    if (larger != null) value %= UNITS[larger].second / size
                    out.append(value.toString().padStart(piece.count, '0'))
                }
            }
        }
        return JsonValue.Str(out.toString())
    }

    /** 書式を読む。使えない英字・数、閉じていない `'`、空の文字列は `null`（`formatDate` と同じ引用の規則）。 */
    private fun parse(pattern: String): List<Piece>? {
        if (pattern.isEmpty()) return null
        val pieces = mutableListOf<Piece>()
        var i = 0
        while (i < pattern.length) {
            val c = pattern[i]
            if (c == '\'') {
                if (i + 1 < pattern.length && pattern[i + 1] == '\'') {
                    pieces += Piece.Literal("'")
                    i += 2
                    continue
                }
                i += 1
                val text = StringBuilder()
                var closed = false
                while (i < pattern.length) {
                    if (pattern[i] == '\'') {
                        if (i + 1 < pattern.length && pattern[i + 1] == '\'') {
                            text.append('\'')
                            i += 2
                            continue
                        }
                        closed = true
                        i += 1
                        break
                    }
                    text.append(pattern[i])
                    i += 1
                }
                if (!closed) return null
                pieces += Piece.Literal(text.toString())
                continue
            }
            if (c !in 'A'..'Z' && c !in 'a'..'z') {
                // サロゲートの組もそのまま 1 文字ずつ写す（並びは変わらない）。
                pieces += Piece.Literal(c.toString())
                i += 1
                continue
            }
            var count = 1
            while (i + count < pattern.length && pattern[i + count] == c) count += 1
            val index = UNITS.indexOfFirst { it.first == c }
            if (index < 0 || count > UNITS[index].third) return null
            pieces += Piece.Unit(index, count)
            i += count
        }
        return pieces
    }

    /** `relativeTime(時刻, 今, 言語?)`: `時刻` が `今` からどれだけ前・後か（「3分前」「in 2 hours」）。 */
    fun relativeTime(args: List<JsonValue>): JsonValue {
        if (args.size !in 2..3) return JsonValue.Null
        val time = millis(args[0]) ?: return JsonValue.Null
        val now = millis(args[1]) ?: return JsonValue.Null
        var language = JsonUIDateFormat.Language.EN
        if (args.size == 3) {
            when (val tag = args[2]) {
                JsonValue.Null -> {}
                is JsonValue.Str -> language = JsonUIDateFormat.Language.of(tag.value) ?: JsonUIDateFormat.Language.EN
                else -> return JsonValue.Null
            }
        }
        val diff = time - now
        val future = diff > 0
        val t = floor(abs(diff) / 1000).toLong()
        if (t < 60) {
            return JsonValue.Str(
                when (language) {
                    JsonUIDateFormat.Language.JA -> if (future) "まもなく" else "たった今"
                    JsonUIDateFormat.Language.EN -> if (future) "in a moment" else "just now"
                },
            )
        }
        val days = t / 86400
        val (n, ja, en) = when {
            t < 3600 -> Triple(t / 60, "分", "minute")
            t < 86400 -> Triple(t / 3600, "時間", "hour")
            days < 30 -> Triple(days, "日", "day")
            days < 365 -> Triple(days / 30, "か月", "month")
            else -> Triple(days / 365, "年", "year")
        }
        return JsonValue.Str(
            when (language) {
                JsonUIDateFormat.Language.JA -> "$n$ja${if (future) "後" else "前"}"
                JsonUIDateFormat.Language.EN -> {
                    val unit = if (n == 1L) en else en + "s"
                    if (future) "in $n $unit" else "$n $unit ago"
                }
            },
        )
    }
}
