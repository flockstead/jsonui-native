package io.github.flockstead.jsonui.core

/**
 * ドット区切りのパス（`form.email`、`items.0.done`）。
 *
 * 数字だけの区切りは、配列に対しては添字、オブジェクトに対してはキーとして扱います。
 */
public data class JsonPath(val segments: List<String>) {
    public val isRoot: Boolean get() = segments.isEmpty()

    public fun appending(segment: String): JsonPath = JsonPath(segments + segment)

    public fun appending(other: JsonPath): JsonPath = JsonPath(segments + other.segments)

    /** [prefix] で始まるか（同じパスも含む）。 */
    public fun hasPrefix(prefix: JsonPath): Boolean =
        segments.size >= prefix.segments.size && segments.subList(0, prefix.segments.size) == prefix.segments

    override fun toString(): String = segments.joinToString(".")

    public companion object {
        /** 空のパス（ルートそのもの）。 */
        public val ROOT: JsonPath = JsonPath(emptyList())

        public fun of(vararg segments: String): JsonPath = JsonPath(segments.toList())

        /** `"a.b.0"` の形からパスを作ります。空・空の区切り（`a..b`、末尾の `.`）を含む場合は `null`。 */
        public fun parse(string: String): JsonPath? {
            val parts = string.split(".")
            if (parts.isEmpty() || parts.any { it.isEmpty() }) return null
            return JsonPath(parts)
        }

        /** 配列の添字として読めるか。`0` か、先頭が 0 でない ASCII の数字だけの並び（9 桁まで）。 */
        internal fun index(segment: String): Int? {
            if (segment.isEmpty() || segment.length > 9) return null
            if (!segment.all { it in '0'..'9' }) return null
            if (segment[0] == '0' && segment.length > 1) return null
            return segment.toInt()
        }
    }
}

/** パスへの書き込みに失敗した理由。 */
public sealed class JsonPathException(message: String) : Exception(message) {
    /** 途中の値がオブジェクトでも配列でもない（`a.b` で `a` が数値など）。 */
    public data class NotAContainer(val at: JsonPath) : JsonPathException("not a container at '$at'")

    /** 配列の添字が範囲外、または添字として読めない。 */
    public data class IndexOutOfRange(val at: JsonPath) : JsonPathException("index out of range at '$at'")
}

/** パスの値を返します。途中で見つからなければ `null`。 */
public fun JsonValue.valueAt(path: JsonPath): JsonValue? {
    var current: JsonValue = this
    for (segment in path.segments) {
        current = when (current) {
            is JsonValue.Object -> current.fields[segment] ?: return null
            is JsonValue.Array -> {
                val i = JsonPath.index(segment) ?: return null
                current.items.getOrNull(i) ?: return null
            }
            else -> return null
        }
    }
    return current
}

/**
 * パスに値を書いた新しい値を返します。
 *
 * - 途中のキーが無い・値が `null` のときは、オブジェクトを作って進みます。
 * - 配列は、範囲内の添字の置き換えだけができます（末尾への追加はしません）。
 *
 * @throws JsonPathException 書けないとき。
 */
public fun JsonValue.setting(newValue: JsonValue, path: JsonPath): JsonValue =
    settingAt(newValue, path.segments, 0)

private fun JsonValue.settingAt(newValue: JsonValue, segments: List<String>, at: Int): JsonValue {
    if (at == segments.size) return newValue
    val segment = segments[at]
    val here = JsonPath(segments.subList(0, at + 1))
    return when (this) {
        is JsonValue.Object -> {
            // 正規等価なキーがあれば、その綴りのままその値に書く（Swift の `Dictionary` と同じ）。
            val key = JsonKeys.existing(fields, segment) ?: segment
            val child = fields[key] ?: JsonValue.Null
            JsonValue.Object(fields + (key to child.settingAt(newValue, segments, at + 1)))
        }
        JsonValue.Null -> JsonValue.Object(mapOf(segment to JsonValue.Null.settingAt(newValue, segments, at + 1)))
        is JsonValue.Array -> {
            val i = JsonPath.index(segment)
            if (i == null || i >= items.size) throw JsonPathException.IndexOutOfRange(here)
            JsonValue.Array(items.toMutableList().also { it[i] = items[i].settingAt(newValue, segments, at + 1) })
        }
        else -> throw JsonPathException.NotAContainer(JsonPath(segments.subList(0, at)))
    }
}
