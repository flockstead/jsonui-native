package io.github.flockstead.jsonui.core.expression

import io.github.flockstead.jsonui.core.JsonNumberFormat
import io.github.flockstead.jsonui.core.JsonUIIssue
import io.github.flockstead.jsonui.core.JsonUIIssueReporter
import io.github.flockstead.jsonui.core.JsonUIStore
import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.document.JsonUINowClock
import io.github.flockstead.jsonui.core.document.JsonUIStateReads

/**
 * 文字列の中の `${式}` を構文解析したもの。
 *
 * - 文字列全体が 1 つの `${}` なら、式の値の型をそのまま保つ（`"${state.quantity}"` は数値）。
 * - 文字や複数の `${}` と混ざっていれば文字列。`null` は空文字、数値は最短表現で埋め込む。
 * - `$${` は `${` という文字そのもの（エスケープ）。左から読む。
 */
public class JsonUITemplate private constructor(internal val parts: List<Part>) {
    /** 読む `state` のすぐ下のキー。1 回だけ求める（`${}` の多い文字列をノードごとにたどり直さない。#543。Swift と同じ）。 */
    internal val stateReads: JsonUIStateReads by lazy { JsonUIStateReads.of(parts) }

    /** 読む `data` のすぐ下のキー（[io.github.flockstead.jsonui.core.document.JsonUINode.dataReads]）。 */
    internal val dataReads: JsonUIStateReads by lazy { JsonUIStateReads.of(parts, JsonUIStore.DATA_SCOPE) }

    /** 読む `env` のすぐ下のキー（[io.github.flockstead.jsonui.core.document.JsonUINode.envReads]）。 */
    internal val envReads: JsonUIStateReads by lazy { JsonUIStateReads.of(parts, JsonUIStore.ENV_SCOPE) }

    /** `env.now` を読むか（[JsonUINowClock]）。同じく 1 回だけ求める。 */
    internal val readsNow: Boolean by lazy { JsonUINowClock.reads(parts) }

    internal sealed interface Part {
        data class Text(val text: String) : Part

        /** 構文エラーの式は `null`。 */
        data class Expression(val expression: JsonUIExpression?) : Part
    }

    internal fun evaluate(scope: JsonUIScope, report: JsonUIIssueReporter?, location: String): JsonValue {
        val single = parts.singleOrNull()
        if (single is Part.Expression) {
            return single.expression?.evaluate(scope, report, location) ?: JsonValue.Null
        }
        val out = StringBuilder()
        for (part in parts) {
            when (part) {
                is Part.Text -> out.append(part.text)
                is Part.Expression ->
                    out.append(embed(part.expression?.evaluate(scope, report, location) ?: JsonValue.Null))
            }
            if (out.length > MAX_LENGTH) return tooLong(report, location)
        }
        return JsonValue.Str(out.toString())
    }

    /**
     * 評価した値と、埋め込んだ値だけを [mark] で包んでつないだ文字（`text` の `format: markdown`。仕様 13.6 節）。
     * 式は 1 回だけ評価する（報告も 1 回）。全体が 1 つの `${}` で、値が配列・オブジェクトなら、どちらも同じ値（読む側が報告する）。
     * Swift の `evaluate(in:report:location:markingValues:)` と同じ。
     */
    internal fun evaluateMarkingValues(
        scope: JsonUIScope,
        report: JsonUIIssueReporter?,
        location: String,
        mark: (String) -> String,
    ): Pair<JsonValue, JsonValue> {
        val single = parts.singleOrNull()
        if (single is Part.Expression) {
            val v = single.expression?.evaluate(scope, report, location) ?: JsonValue.Null
            if (v is JsonValue.Array || v is JsonValue.Object) return v to v
            return v to JsonValue.Str(mark(embed(v)))
        }
        val plain = StringBuilder()
        val marked = StringBuilder()
        for (part in parts) {
            when (part) {
                is Part.Text -> {
                    plain.append(part.text)
                    marked.append(part.text)
                }
                is Part.Expression -> {
                    val v = embed(part.expression?.evaluate(scope, report, location) ?: JsonValue.Null)
                    plain.append(v)
                    marked.append(mark(v))
                }
            }
            if (plain.length > MAX_LENGTH) return tooLong(report, location).let { it to it }
        }
        return JsonValue.Str(plain.toString()) to JsonValue.Str(marked.toString())
    }

    override fun equals(other: Any?): Boolean = other is JsonUITemplate && other.parts == parts

    override fun hashCode(): Int = parts.hashCode()

    internal companion object {
        /**
         * 文字や複数の `${}` をつないで作る文字列の長さの上限（UTF-16 の単位。仕様 5.5 節）。
         * `setState` が書ける `state` の文字列の合計と同じ。`${state.s}` を何度も並べる JSON で、メモリを使い切らないように。
         */
        const val MAX_LENGTH: Int = 1_000_000

        private fun tooLong(report: JsonUIIssueReporter?, location: String): JsonValue {
            report?.invoke(JsonUIIssue(JsonUIIssue.Code.EVALUATION_STEP_LIMIT, location, "the string is longer than $MAX_LENGTH"))
            return JsonValue.Null
        }

        /** `${` を含むか（UTF-16 で探す。Swift の `JsonUITemplate.hasMarker` と同じ判定）。 */
        fun hasMarker(string: String): Boolean = string.contains("\${")

        /** `${` を含まない文字列なら `null`。構文エラーの式は、報告したうえで `null` として扱う。 */
        fun parse(string: String, report: (JsonUIIssue.Code, String) -> Unit): JsonUITemplate? {
            if (!hasMarker(string)) return null
            // 長い文字列は、構文解析の結果（と報告）を覚えて使い回す（部品を何度も使うと同じ文字列を何度も読む。#543）。
            if (string.length < JsonUITemplateMemo.MIN_LENGTH) return parseUncached(string, report)
            JsonUITemplateMemo.entry(string)?.let { hit ->
                for ((code, message) in hit.reports) report(code, message)
                return hit.template
            }
            val reports = mutableListOf<Pair<JsonUIIssue.Code, String>>()
            val template = parseUncached(string) { code, message ->
                reports += code to message
                report(code, message)
            }
            JsonUITemplateMemo.store(string, JsonUITemplateMemo.Entry(template, reports))
            return template
        }

        private fun parseUncached(string: String, report: (JsonUIIssue.Code, String) -> Unit): JsonUITemplate {
            val parts = mutableListOf<Part>()
            val text = StringBuilder()
            fun flushText() {
                if (text.isNotEmpty()) {
                    parts += Part.Text(text.toString())
                    text.setLength(0)
                }
            }
            var i = 0
            while (i < string.length) {
                val c = string[i]
                if (c == '$' && string.startsWith("\$\${", i)) {
                    text.append("\${")
                    i += 3
                    continue
                }
                if (c == '$' && string.startsWith("\${", i)) {
                    val end = closingBrace(string, i + 2)
                    if (end == null) {
                        report(JsonUIIssue.Code.EXPRESSION_SYNTAX, "unterminated '\${'")
                        text.append(string, i, string.length)
                        break
                    }
                    flushText()
                    val source = string.substring(i + 2, end)
                    parts += try {
                        Part.Expression(JsonUIExpression.parse(source))
                    } catch (e: JsonUIExpressionException) {
                        report(e.code, e.message ?: "invalid expression")
                        Part.Expression(null)
                    }
                    i = end + 1
                    continue
                }
                text.append(c)
                i++
            }
            flushText()
            return JsonUITemplate(parts)
        }

        /** `${` の後ろから、文字列リテラルの外にある最初の `}` を探す。 */
        private fun closingBrace(s: String, start: Int): Int? {
            var i = start
            var inString = false
            while (i < s.length) {
                val c = s[i]
                if (inString) {
                    if (c == '\\') {
                        i += 2
                        continue
                    }
                    if (c == '\'') inString = false
                } else {
                    if (c == '\'') inString = true
                    if (c == '}') return i
                }
                i++
            }
            return null
        }

        /** 文字列への埋め込み。`null` は空文字、数値は最短表現、配列・オブジェクトは正規化した JSON。 */
        fun embed(v: JsonValue): String = when (v) {
            JsonValue.Null -> ""
            is JsonValue.Bool -> if (v.value) "true" else "false"
            is JsonValue.Number -> JsonNumberFormat.canonical(v.value)
            is JsonValue.Str -> v.value
            is JsonValue.Array, is JsonValue.Object -> v.canonicalJson
        }
    }
}

/** `${}` を含みうる JSON の値を、あらかじめ構文解析しておいたもの。描画のたびに文字列を解析し直さないために使います。 */
public sealed interface JsonUIBinding {
    public data class Constant(val value: JsonValue) : JsonUIBinding

    public data class Template(val template: JsonUITemplate, val location: String) : JsonUIBinding

    public data class Array(val items: List<JsonUIBinding>) : JsonUIBinding

    public data class Object(val fields: Map<String, JsonUIBinding>) : JsonUIBinding

    public val isConstant: Boolean get() = this is Constant

    /** スコープに対して評価した値を返します。 */
    public fun evaluate(scope: JsonUIScope, report: JsonUIIssueReporter? = null): JsonValue = when (this) {
        is Constant -> value
        is Template -> template.evaluate(scope, report, location)
        is Array -> JsonValue.Array(items.map { it.evaluate(scope, report) })
        is Object -> JsonValue.Object(fields.mapValues { it.value.evaluate(scope, report) })
    }

    public companion object {
        /** 値の中の文字列をすべて構文解析します。[location] は報告に使う場所（`body.props`）。 */
        public fun compile(value: JsonValue, location: String, report: JsonUIIssueReporter? = null): JsonUIBinding =
            when (value) {
                is JsonValue.Str -> {
                    val template = JsonUITemplate.parse(value.value) { code, message ->
                        report?.invoke(JsonUIIssue(code, location, message))
                    }
                    if (template == null) Constant(value) else Template(template, location)
                }
                is JsonValue.Array -> {
                    val compiled = value.items.mapIndexed { i, item -> compile(item, "$location.$i", report) }
                    if (compiled.all { it.isConstant }) Constant(value) else Array(compiled)
                }
                is JsonValue.Object -> {
                    val compiled = value.fields.mapValues { (k, v) -> compile(v, "$location.$k", report) }
                    if (compiled.values.all { it.isConstant }) Constant(value) else Object(compiled)
                }
                else -> Constant(value)
            }
    }
}

/**
 * 長い文字列の [JsonUITemplate] の構文解析の結果を覚えておく表（#543。Swift の `JsonUITemplateMemo` と同じ）。
 *
 * 構文解析は文字列だけで決まる（場所は呼ぶ側が報告に付ける）ので、同じ文字列なら結果と報告を使い回せる。部品の中身の
 * `props` が大きいと、部品を使うたびに同じ文字列を読み直し、パースの時間とメモリ（式の木）が使う回数だけ増えるため。
 * 鍵は文字列（正規化しない）。覚える量に上限を置き、超えたら全部捨てて覚え直す（どの画面を読んでも結果は同じ）。
 */
internal object JsonUITemplateMemo {
    /** 覚える文字列の長さの下限（UTF-16 の単位）。短い文字列は読み直しても安い。 */
    const val MIN_LENGTH: Int = 256

    /** 覚える文字列の長さの合計の上限（UTF-16 の単位）。 */
    const val MAX_TOTAL_LENGTH: Int = 4_000_000

    class Entry(val template: JsonUITemplate, val reports: List<Pair<JsonUIIssue.Code, String>>)

    private val entries = HashMap<String, Entry>()
    private var total = 0

    @Synchronized
    fun entry(string: String): Entry? = entries[string]

    @Synchronized
    fun store(string: String, entry: Entry) {
        if (string.length > MAX_TOTAL_LENGTH) return
        if (total + string.length > MAX_TOTAL_LENGTH) {
            entries.clear()
            total = 0
        }
        if (entries.put(string, entry) == null) total += string.length
    }
}
