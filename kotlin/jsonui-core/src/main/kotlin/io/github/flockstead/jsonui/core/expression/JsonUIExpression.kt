package io.github.flockstead.jsonui.core.expression

import io.github.flockstead.jsonui.core.JsonPath
import io.github.flockstead.jsonui.core.JsonUIIssue
import io.github.flockstead.jsonui.core.JsonUIIssueReporter
import io.github.flockstead.jsonui.core.JsonValue

/** 構文解析済みの式（`${...}` の中身）。 */
public class JsonUIExpression private constructor(
    public val source: String,
    internal val node: ExpressionNode,
) {
    /** 式を評価します。例外は投げず、型の合わない演算・存在しない参照は `null` になります。 */
    public fun evaluate(scope: JsonUIScope, report: JsonUIIssueReporter? = null, location: String = ""): JsonValue {
        val evaluator = Evaluator(scope)
        val value = evaluator.evaluate(node)
        if (report != null) {
            for ((code, message) in evaluator.issues) report(JsonUIIssue(code, location, message))
        }
        scope.probe?.let { probe ->
            val wholePath = evaluator.pathOf(node) != null
            for (note in evaluator.notes.orEmpty()) probe.note(note.copy(location = location, source = source, wholePath = wholePath))
        }
        return value
    }

    override fun equals(other: Any?): Boolean = other is JsonUIExpression && other.node == node

    override fun hashCode(): Int = node.hashCode()

    override fun toString(): String = source

    public companion object {
        /**
         * 式を構文解析します。
         *
         * @throws JsonUIExpressionException 上限（[JsonUIExpressionLimits]）を超える・構文が不正な場合。
         */
        public fun parse(source: String): JsonUIExpression = JsonUIExpression(source, Parser.parse(source))
    }
}

/**
 * 式から参照できる名前と関数。
 *
 * `state` / `data` / `env` と、テンプレートの中の一時スコープ（`item`・`index`・`result`・`args`）を
 * 同じ表に入れます。同じ名前があれば、後から足した（内側の）ものが優先です。
 */
public class JsonUIScope(
    public val values: Map<String, JsonValue> = emptyMap(),
    public val functions: JsonUIFunctions = JsonUIFunctions(),
    /** 1 回の評価で訪れるノード数の上限。 */
    public val maxSteps: Int = JsonUIExpressionLimits.MAX_STEPS,
    /** `t(key, 値…)` が引く文言の表（16 節）。 */
    public val strings: JsonUIStrings = JsonUIStrings(),
) {
    /**
     * 評価の間に「黙って `null`・`false` にしたもの」（無いキーを読んだ・型の合わない演算）を受け取る先。画面の状態をたどる検査
     * （`JsonUIScreenExplorer`、#1085）だけが付ける。描画では付けない（報告にはしない。`??` で受けるのがふつうの書き方なので）。
     */
    internal var probe: JsonUIEvaluationProbe? = null
        private set

    internal constructor(
        values: Map<String, JsonValue>,
        functions: JsonUIFunctions,
        maxSteps: Int,
        strings: JsonUIStrings,
        probe: JsonUIEvaluationProbe?,
    ) : this(values, functions, maxSteps, strings) {
        this.probe = probe
    }

    /** [probe] を付けた同じスコープ。 */
    internal fun probing(probe: JsonUIEvaluationProbe?): JsonUIScope = JsonUIScope(values, functions, maxSteps, strings, probe)

    /** 内側のスコープ（`item` など）を足したスコープを返します。 */
    public fun adding(locals: Map<String, JsonValue>): JsonUIScope =
        JsonUIScope(values + locals, functions, maxSteps, strings, probe)
}

/** 式の評価が黙って `null`・`false` にしたもの 1 つ（[JsonUIScope.probe]）。 */
internal data class JsonUIEvaluationNote(
    val kind: Kind,
    /** [Kind.UNDEFINED_READ] は読んだパス（`state.a.b`。式の添字なら `…`）、[Kind.TYPE_MISMATCH] は演算子（`+`・`==` など）。 */
    val detail: String,
    val message: String,
    /** 式の場所（評価を頼んだ側が付ける）。 */
    val location: String = "",
    /** 式の文字。 */
    val source: String = "",
    /** 式の全体がパス 1 つ（`state.a.b`・`state['a']`）だけか。 */
    val wholePath: Boolean = false,
) {
    enum class Kind {
        /** オブジェクトに無いキーを読んだ。 */
        UNDEFINED_READ,

        /** 型の合わない演算。 */
        TYPE_MISMATCH,

        /** 文字の定数と比べた（探索が、入力に入れる値の候補にする）。 */
        COMPARED_TEXT,
    }
}

/** [JsonUIEvaluationNote] を受け取る先。 */
internal fun interface JsonUIEvaluationProbe {
    fun note(note: JsonUIEvaluationNote)
}

internal class Evaluator(private val scope: JsonUIScope) {
    private var steps = 0
    private var exhausted = false

    /** 1 回の評価で `matches` に使える照合の仕事量の残り（5.6 節）。 */
    private val matchBudget = longArrayOf(JsonUIPattern.MAX_WORK)
    val issues = mutableListOf<Pair<JsonUIIssue.Code, String>>()

    /** 黙って `null`・`false` にしたもの（[JsonUIScope.probe] があるときだけ集める。描画では作らない）。 */
    var notes: MutableList<JsonUIEvaluationNote>? = null
        private set
    private val noting = scope.probe != null

    /**
     * 無いキーを読んでも知らせない深さ。`??` の左・`? :` の条件・`&&`・`||`・`!` の中・`null` と比べる側は、無いことを
     * 確かめる書き方なので数えない。
     */
    private var guarded = 0

    private inline fun <T> guarding(block: () -> T): T {
        if (!noting) return block()
        guarded++
        try {
            return block()
        } finally {
            guarded--
        }
    }

    /**
     * 無いキーを読んだ所を知らせる。オブジェクトに無いキーと、文字・数・真偽（中を持たない値）のメンバを読んだ所
     * （`state.err.text` の err が文字。どちらも黙って `null`。5.3 節）。`null` のメンバは知らせない（まだ無い値を読む守りの書き方と区別できない）。
     */
    private fun noteMissing(node: ExpressionNode, base: JsonValue, key: String) {
        if (!noting || guarded > 0) return
        val path = pathText(node) ?: "…"
        when (base) {
            is JsonValue.Object -> if (!base.fields.containsKey(key)) {
                note(JsonUIEvaluationNote(JsonUIEvaluationNote.Kind.UNDEFINED_READ, path, "reads $path, but the object has no key '$key'"))
            }
            is JsonValue.Str, is JsonValue.Number, is JsonValue.Bool ->
                note(JsonUIEvaluationNote(JsonUIEvaluationNote.Kind.UNDEFINED_READ, path, "reads $path, but the value is a ${kind(base)} (no members)"))
            else -> Unit
        }
    }

    private fun note(note: JsonUIEvaluationNote) {
        (notes ?: mutableListOf<JsonUIEvaluationNote>().also { notes = it }) += note
    }

    private fun noteMismatch(op: String, l: JsonValue, r: JsonValue?) {
        if (!noting) return
        val types = if (r == null) kind(l) else "${kind(l)} $op ${kind(r)}"
        note(JsonUIEvaluationNote(JsonUIEvaluationNote.Kind.TYPE_MISMATCH, op, "'$op' on $types"))
    }

    /** 文字の定数と `==`・`!=` で比べた（画面の状態をたどる検査が、文字の入力の候補に足す。`comparedText`）。 */
    private fun noteCompared(node: ExpressionNode.Binary) {
        val text = ((node.left as? ExpressionNode.Literal)?.value ?: (node.right as? ExpressionNode.Literal)?.value)?.stringValue ?: return
        note(JsonUIEvaluationNote(JsonUIEvaluationNote.Kind.COMPARED_TEXT, text, "compared with '$text'"))
    }

    fun evaluate(node: ExpressionNode): JsonValue {
        if (exhausted) return JsonValue.Null
        steps++
        if (steps > scope.maxSteps) {
            exhausted = true
            issues += JsonUIIssue.Code.EVALUATION_STEP_LIMIT to "evaluation exceeded ${scope.maxSteps} steps"
            return JsonValue.Null
        }
        val value = evaluateNode(node)
        return if (exhausted) JsonValue.Null else value
    }

    /** 配列を作る組み込み関数。足した結果が上限（[JsonUIArrayFunctions.MAX_COUNT]）を超えたら `null` にして報告する。 */
    private fun arrayFunction(name: String, args: List<JsonValue>): JsonValue {
        val result = JsonUIArrayFunctions.TABLE[name]?.invoke(args) ?: return JsonValue.Null
        if (result is JsonValue.Array && JsonUIArrayFunctions.exceedsLimit(result.items.size, args)) {
            issues += JsonUIIssue.Code.EVALUATION_STEP_LIMIT to
                "'$name' made ${result.items.size} items (limit ${JsonUIArrayFunctions.MAX_COUNT})"
            return JsonValue.Null
        }
        return result
    }

    private fun evaluateNode(node: ExpressionNode): JsonValue = when (node) {
        is ExpressionNode.Literal -> node.value
        is ExpressionNode.Identifier -> scope.values[node.name] ?: JsonValue.Null
        is ExpressionNode.Member -> evaluate(node.base).let { base ->
            noteMissing(node, base, node.name)
            member(base, node.name)
        }
        is ExpressionNode.Index -> {
            val base = evaluate(node.base)
            val key = evaluate(node.index)
            if (key is JsonValue.Str) noteMissing(node, base, key.value)
            index(base, key)
        }
        is ExpressionNode.Call -> call(node.name, node.args.map { evaluate(it) })
        is ExpressionNode.Unary -> if (node.op == UnaryOperator.NOT) {
            unary(node.op, guarding { evaluate(node.operand) })
        } else {
            evaluate(node.operand).also { if (noting && it != JsonValue.Null && it !is JsonValue.Number) noteMismatch("-", it, null) }
                .let { unary(node.op, it) }
        }
        is ExpressionNode.Binary -> evaluateBinary(node)
        is ExpressionNode.Conditional ->
            if (guarding { evaluate(node.condition) }.isTruthy) evaluate(node.then) else evaluate(node.otherwise)
    }

    /** `state.a.b`・`data['x'].value` のような、名前から始まるパスの文字（定数でない添字・パスでない式なら `null`）。 */
    fun pathOf(node: ExpressionNode): String? = when (node) {
        is ExpressionNode.Identifier -> node.name
        is ExpressionNode.Member -> pathOf(node.base)?.let { "$it.${node.name}" }
        is ExpressionNode.Index -> (node.index as? ExpressionNode.Literal)?.value?.let { key ->
            pathOf(node.base)?.let { base -> if (key is JsonValue.Str) "$base.${key.value}" else "$base[${key.canonicalJson}]" }
        }
        else -> null
    }

    /** 無いキーの読みの場所のパス。定数でない添字は `[…]` にして、手前のパスを残す（`state.m[…]`）。 */
    private fun pathText(node: ExpressionNode): String? = when (node) {
        is ExpressionNode.Identifier -> node.name
        is ExpressionNode.Member -> pathText(node.base)?.let { "$it.${node.name}" }
        is ExpressionNode.Index -> pathText(node.base)?.let { base ->
            when (val key = (node.index as? ExpressionNode.Literal)?.value) {
                is JsonValue.Str -> "$base.${key.value}"
                null -> "$base[…]"
                else -> "$base[${key.canonicalJson}]"
            }
        }
        else -> null
    }

    /**
     * 関数の呼び出し。`matches`・`t`・`replace` は報告が要るので先に見て、次に組み込みの表・配列の関数・アプリの関数の順に引く。
     * アプリの関数が投げたら `functionFailed`、どれにも無ければ `unknownFunction` を報告して `null`。
     */
    private fun call(name: String, args: List<JsonValue>): JsonValue {
        val builtin = JsonUIBuiltinFunctions.TABLE[name] ?: JsonUINumberFormat.TABLE[name] ?: JsonUIDateFunctions.TABLE[name] ?: JsonUITimeFunctions.TABLE[name]
        val app = scope.functions[name]
        return when {
            name == JsonUIBuiltinFunctions.MATCHES -> matches(args)
            name == JsonUIBuiltinFunctions.TRANSLATE -> translate(args)
            name == JsonUIBuiltinFunctions.REPLACE -> JsonUIBuiltinFunctions.replace(args) ?: run {
                issues += JsonUIIssue.Code.EVALUATION_STEP_LIMIT to "the string is longer than ${JsonUITemplate.MAX_LENGTH}"
                JsonValue.Null
            }
            builtin != null -> builtin(args)
            name in JsonUIArrayFunctions.TABLE -> arrayFunction(name, args)
            app != null -> try {
                app.call(args)
            } catch (e: kotlin.coroutines.cancellation.CancellationException) {
                throw e
            } catch (e: Exception) {
                // アプリの関数の不具合で描画を止めない。
                issues += JsonUIIssue.Code.FUNCTION_FAILED to "function '$name' failed: ${e.message}"
                JsonValue.Null
            }
            else -> {
                issues += JsonUIIssue.Code.UNKNOWN_FUNCTION to "unknown function '$name'"
                JsonValue.Null
            }
        }
    }

    /** 二項演算。`&&`・`||`・`??` は右辺を要るときだけ評価する（短絡評価）。ほかは両辺を評価して `binary` に渡す。 */
    private fun evaluateBinary(node: ExpressionNode.Binary): JsonValue = when (node.op) {
        BinaryOperator.AND -> guarding { JsonValue.Bool(evaluate(node.left).isTruthy && evaluate(node.right).isTruthy) }
        BinaryOperator.OR -> guarding { JsonValue.Bool(evaluate(node.left).isTruthy || evaluate(node.right).isTruthy) }
        BinaryOperator.COALESCE -> {
            val l = guarding { evaluate(node.left) }
            if (l == JsonValue.Null) evaluate(node.right) else l
        }
        else -> {
            // `x == null`・`x != null` は無いことを確かめる書き方、`x == true`・`x != true` は無ければ偽とみなす書き方
            // （`state.liked[item.id] == true`）なので、x の側の無いキーは知らせない。
            val nullCheck = (node.op == BinaryOperator.EQUAL || node.op == BinaryOperator.NOT_EQUAL) &&
                (node.left.isNullOrBoolLiteral || node.right.isNullOrBoolLiteral)
            val l = if (nullCheck) guarding { evaluate(node.left) } else evaluate(node.left)
            val r = if (nullCheck) guarding { evaluate(node.right) } else evaluate(node.right)
            if (noting && mismatched(node.op, l, r)) noteMismatch(node.op.symbol, l, r)
            if (noting && (node.op == BinaryOperator.EQUAL || node.op == BinaryOperator.NOT_EQUAL)) noteCompared(node)
            // `+` でつなぐ文字列も、テンプレートでつなぐのと同じ長さまで（`state.s + state.s + …` でメモリを使い切らないように）。
            if (node.op == BinaryOperator.ADD && l is JsonValue.Str && r is JsonValue.Str &&
                l.value.length + r.value.length > JsonUITemplate.MAX_LENGTH
            ) {
                issues += JsonUIIssue.Code.EVALUATION_STEP_LIMIT to "the string is longer than ${JsonUITemplate.MAX_LENGTH}"
                JsonValue.Null
            } else {
                binary(node.op, l, r)
            }
        }
    }

    /** `t(key, 値…)`。キーが表に無い・文言の `{番号}` に当たる引数が無いときは `missingString` を報告する（16 節）。 */
    private fun translate(args: List<JsonValue>): JsonValue {
        val key = (args.firstOrNull() as? JsonValue.Str)?.value ?: return JsonValue.Null
        val template = try {
            scope.strings.string(key)
        } catch (e: kotlin.coroutines.cancellation.CancellationException) {
            throw e
        } catch (e: Exception) {
            // アプリの文言の引き方の不具合（Resources.NotFoundException など）で描画を止めない。
            issues += JsonUIIssue.Code.FUNCTION_FAILED to "string lookup for '$key' failed: ${e.message}"
            return JsonValue.Null
        }
        if (template == null) {
            issues += JsonUIIssue.Code.MISSING_STRING to "no string for key '$key'"
            return JsonValue.Null
        }
        val missing = mutableListOf<Int>()
        val text = JsonUIStrings.format(template, args.drop(1), missing)
        if (text == null) {
            issues += JsonUIIssue.Code.EVALUATION_STEP_LIMIT to "the string is longer than ${JsonUITemplate.MAX_LENGTH}"
            return JsonValue.Null
        }
        for (index in missing) issues += JsonUIIssue.Code.MISSING_STRING to "string '$key' needs argument {$index}"
        return JsonValue.Str(text)
    }

    /** `matches(text, pattern)`。パターンの誤り・上限は報告して `null`（5.6 節）。 */
    private fun matches(args: List<JsonValue>): JsonValue {
        if (args.size != 2) return JsonValue.Null
        val text = (args[0] as? JsonValue.Str)?.value ?: return JsonValue.Null
        val source = (args[1] as? JsonValue.Str)?.value ?: return JsonValue.Null
        val pattern = try {
            JsonUIPattern.compile(source)
        } catch (e: JsonUIPattern.SyntaxError) {
            issues += JsonUIIssue.Code.INVALID_PATTERN to "invalid pattern: ${e.message}"
            return JsonValue.Null
        }
        val result = pattern.matches(text, matchBudget)
        if (result == null) {
            issues += JsonUIIssue.Code.EVALUATION_STEP_LIMIT to "matching exceeded ${JsonUIPattern.MAX_WORK} steps"
            return JsonValue.Null
        }
        return JsonValue.Bool(result)
    }

    private val ExpressionNode.isNullOrBoolLiteral: Boolean
        get() = this is ExpressionNode.Literal && (value == JsonValue.Null || value is JsonValue.Bool)

    private companion object {
        /** 値の種類の名前（`typeMismatch` の文言）。 */
        fun kind(v: JsonValue): String = when (v) {
            JsonValue.Null -> "null"
            is JsonValue.Bool -> "boolean"
            is JsonValue.Number -> "number"
            is JsonValue.Str -> "string"
            is JsonValue.Array -> "array"
            is JsonValue.Object -> "object"
        }

        /**
         * どちらも `null` でないのに、演算が値の種類のせいで `null`・`false` になる（`==` は種類の違う値どうしで必ず偽）。
         * `null` はふつうに来る値（読み込み前・未入力）なので数えない。
         */
        fun mismatched(op: BinaryOperator, l: JsonValue, r: JsonValue): Boolean {
            if (l == JsonValue.Null || r == JsonValue.Null) return false
            val same = kind(l) == kind(r)
            return when (op) {
                BinaryOperator.EQUAL, BinaryOperator.NOT_EQUAL -> !same
                BinaryOperator.ADD -> !(same && (l is JsonValue.Number || l is JsonValue.Str))
                BinaryOperator.SUBTRACT, BinaryOperator.MULTIPLY, BinaryOperator.DIVIDE, BinaryOperator.REMAINDER ->
                    l !is JsonValue.Number || r !is JsonValue.Number
                BinaryOperator.LESS, BinaryOperator.LESS_OR_EQUAL, BinaryOperator.GREATER, BinaryOperator.GREATER_OR_EQUAL ->
                    !(same && (l is JsonValue.Number || l is JsonValue.Str))
                BinaryOperator.AND, BinaryOperator.OR, BinaryOperator.COALESCE -> false
            }
        }

        fun member(base: JsonValue, name: String): JsonValue = when (base) {
            is JsonValue.Object -> base.fields[name] ?: JsonValue.Null
            is JsonValue.Array -> JsonPath.index(name)?.let { base.items.getOrNull(it) } ?: JsonValue.Null
            else -> JsonValue.Null
        }

        fun index(base: JsonValue, index: JsonValue): JsonValue = when {
            base is JsonValue.Object && index is JsonValue.Str -> base.fields[index.value] ?: JsonValue.Null
            base is JsonValue.Array && index is JsonValue.Number -> {
                val n = index.value
                if (n % 1.0 == 0.0 && n >= 0 && n < base.items.size) base.items[n.toInt()] else JsonValue.Null
            }
            else -> JsonValue.Null
        }

        fun finite(n: Double): JsonValue = if (n.isFinite()) JsonValue.Number(n) else JsonValue.Null

        fun unary(op: UnaryOperator, v: JsonValue): JsonValue = when (op) {
            UnaryOperator.NOT -> JsonValue.Bool(!v.isTruthy)
            UnaryOperator.NEGATE -> if (v is JsonValue.Number) finite(-v.value) else JsonValue.Null
        }

        fun binary(op: BinaryOperator, l: JsonValue, r: JsonValue): JsonValue = when (op) {
            BinaryOperator.EQUAL -> JsonValue.Bool(l.strictlyEquals(r))
            BinaryOperator.NOT_EQUAL -> JsonValue.Bool(!l.strictlyEquals(r))
            BinaryOperator.ADD -> when {
                l is JsonValue.Number && r is JsonValue.Number -> finite(l.value + r.value)
                l is JsonValue.Str && r is JsonValue.Str -> JsonValue.Str(l.value + r.value)
                else -> JsonValue.Null
            }
            BinaryOperator.SUBTRACT, BinaryOperator.MULTIPLY, BinaryOperator.DIVIDE, BinaryOperator.REMAINDER -> arithmetic(op, l, r)
            BinaryOperator.LESS, BinaryOperator.LESS_OR_EQUAL, BinaryOperator.GREATER, BinaryOperator.GREATER_OR_EQUAL -> compare(op, l, r)
            // 短絡評価のため evaluateBinary で扱う。
            BinaryOperator.AND, BinaryOperator.OR, BinaryOperator.COALESCE -> JsonValue.Null
        }

        /** `-`・`*`・`/`・`%`。数どうしでなければ `null`、0 で割れば `null`、結果が有限でなければ `null`。 */
        fun arithmetic(op: BinaryOperator, l: JsonValue, r: JsonValue): JsonValue {
            if (l !is JsonValue.Number || r !is JsonValue.Number) return JsonValue.Null
            val a = l.value
            val b = r.value
            return when (op) {
                BinaryOperator.SUBTRACT -> finite(a - b)
                BinaryOperator.MULTIPLY -> finite(a * b)
                BinaryOperator.DIVIDE -> if (b == 0.0) JsonValue.Null else finite(a / b)
                // Kotlin の % は Swift の truncatingRemainder と同じく、割られる数の符号になる。
                else -> if (b == 0.0) JsonValue.Null else finite(a % b)
            }
        }

        /** `<`・`<=`・`>`・`>=`。数どうし・文字列どうし（UTF-16 のコード単位の順）だけを比べ、ほかは `false`。 */
        fun compare(op: BinaryOperator, l: JsonValue, r: JsonValue): JsonValue {
            // NaN（アプリの値から入りうる）と比べると、4 つの演算子はどれも false（IEEE 754 と同じ。compareTo は NaN を
            // いちばん大きいとするので先に分ける。Swift と同じ）。#445
            if (l is JsonValue.Number && r is JsonValue.Number && (l.value.isNaN() || r.value.isNaN())) return JsonValue.Bool(false)
            val order = when {
                l is JsonValue.Number && r is JsonValue.Number -> l.value.compareTo(r.value).let {
                    // compareTo は -0.0 < 0.0 とするので、== のときは 0 にそろえる。
                    if (l.value == r.value) 0 else it
                }
                // String.compareTo は UTF-16 のコード単位で比べる（Swift 側も UTF-16 で比べる）。
                l is JsonValue.Str && r is JsonValue.Str -> l.value.compareTo(r.value)
                else -> return JsonValue.Bool(false)
            }
            return JsonValue.Bool(
                when (op) {
                    BinaryOperator.LESS -> order < 0
                    BinaryOperator.LESS_OR_EQUAL -> order <= 0
                    BinaryOperator.GREATER -> order > 0
                    else -> order >= 0
                },
            )
        }
    }
}
