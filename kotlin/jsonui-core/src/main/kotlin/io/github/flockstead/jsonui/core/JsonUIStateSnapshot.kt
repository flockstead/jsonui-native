package io.github.flockstead.jsonui.core

/**
 * 画面の回転・プロセスの作り直しで `state` を保存して戻すときの、保存する文字列と戻す値（仕様 2.1 節。設計の決定 5）。
 *
 * 保存する文字列は `{"initial": 文書の初めの state, "state": 今の state}` の正規化した JSON。戻すのは、読めて、
 * `initial` が今の文書の初めの `state` と同じ（[JsonValue.strictlyEquals]）ときの `state` だけ（サーバが画面を
 * 変えた後に、前の形の値を戻さない）。`data`・`env` は保存しない（取り直す・アプリが渡し直す）。
 */
public object JsonUIStateSnapshot {
    /** 保存する文字列の上限（UTF-8 のバイト数）。Android の保存先（`Bundle`）を大きくしすぎないため。 */
    public const val MAX_BYTES: Int = 65_536

    /** 報告の場所。 */
    private const val LOCATION = JsonUIStore.STATE_SCOPE

    /**
     * 保存する文字列を作ります。UTF-8 で [maxBytes] を超えるなら `invalidState` を報告して `null`（保存しない。戻すと初めの値）。
     * 包んだ文字列の入れ子が JSON の読み方の上限（512）を超えて読み戻せないときも、同じく報告して `null`
     * （`setState` は深さ 512 の `state` を通すが、包むと 1 段深くなる）。
     */
    public fun encode(initial: JsonValue, state: JsonValue, report: JsonUIIssueReporter?, maxBytes: Int = MAX_BYTES): String? {
        val text = JsonValue.Object(mapOf("initial" to initial, "state" to state)).canonicalJson
        if (text.toByteArray(Charsets.UTF_8).size > maxBytes) {
            report?.invoke(JsonUIIssue(JsonUIIssue.Code.INVALID_STATE, LOCATION, "the state is too large to save"))
            return null
        }
        if (nestingDepth(text) > JsonParser.MAX_DEPTH) {
            report?.invoke(JsonUIIssue(JsonUIIssue.Code.INVALID_STATE, LOCATION, "the state is nested too deeply to save"))
            return null
        }
        return text
    }

    /** JSON の文字列の、オブジェクト・配列の入れ子の深さ（文字列の中の括弧は数えない）。再帰しない。 */
    internal fun nestingDepth(text: String): Int {
        var depth = 0
        var deepest = 0
        var inString = false
        var escaped = false
        for (c in text) {
            if (inString) {
                when {
                    escaped -> escaped = false
                    c == '\\' -> escaped = true
                    c == '"' -> inString = false
                }
                continue
            }
            when (c) {
                '"' -> inString = true
                '{', '[' -> {
                    depth++
                    deepest = maxOf(deepest, depth)
                }
                '}', ']' -> depth--
            }
        }
        return deepest
    }

    /**
     * 保存した [text] から戻す `state` を返します。`initial` が今の文書の初めの `state`（[initial]）と違えば、報告せずに `null`。
     * 大きすぎる・読めない・形が違うときは `invalidState` を報告して `null`（どちらも初めの値で描く）。
     */
    public fun decode(text: String, initial: JsonValue, report: JsonUIIssueReporter?, maxBytes: Int = MAX_BYTES): JsonValue? {
        fun invalid(message: String): JsonValue? {
            report?.invoke(JsonUIIssue(JsonUIIssue.Code.INVALID_STATE, LOCATION, message))
            return null
        }
        if (text.toByteArray(Charsets.UTF_8).size > maxBytes) return invalid("the saved state is too large")
        val saved = try {
            JsonValue.parse(text)
        } catch (e: JsonValueParseException) {
            return invalid("the saved state is not JSON: ${e.message}")
        }
        if (saved !is JsonValue.Object) return invalid("the saved state is not an object")
        val savedInitial = saved["initial"] ?: return invalid("the saved state has no initial state")
        val state = saved["state"] ?: return invalid("the saved state has no state")
        if (state !is JsonValue.Object) return invalid("the saved state is not an object")
        return if (savedInitial.strictlyEquals(initial)) state else null
    }
}
