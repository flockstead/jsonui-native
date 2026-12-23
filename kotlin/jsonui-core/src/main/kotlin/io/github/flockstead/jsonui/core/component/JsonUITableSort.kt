package io.github.flockstead.jsonui.core.component

import io.github.flockstead.jsonui.core.JsonValue

/**
 * 表の並べ替えの状態（`bind` の先に書く `{column, descending}`。仕様 13 節「表」の並べ替え）。決め方は共有の表
 * `schema/samples/table/sort.json`（Swift の `JsonUITableSort` と同じ）。[column] は並べ替える列の番号（0 から。`sortable` の列）、
 * [descending] は大きい順（降順）か。
 */
public data class JsonUITableSort(val column: Int, val descending: Boolean = false) {
    /** 読んだ結果。[sort] が `null` で [problem] があれば報告する。 */
    public data class Read(val sort: JsonUITableSort?, val problem: String?)

    public companion object {
        private const val EXPECTED = "expected {column, descending} where column is the index of a sortable column"

        /**
         * `bind` の先の値を読む。`null`（まだ並べ替えていない）は `null` で報告しない。`{column, descending}` で、`column` が
         * `sortable` の列の番号（整数）、`descending` が bool（無ければ `false`）なら並べ替える。ほかは `null` と報告の文。
         */
        public fun read(value: JsonValue, columns: List<JsonUITableColumn>): Read {
            val fields = when (value) {
                JsonValue.Null -> return Read(null, null)
                is JsonValue.Object -> value.fields
                else -> return Read(null, EXPECTED)
            }
            val n = (fields["column"] as? JsonValue.Number)?.value
            if (n == null || !n.isFinite() || n != Math.rint(n) || n < 0 || n >= columns.size || !columns[n.toInt()].sortable) {
                return Read(null, EXPECTED)
            }
            return when (val descending = fields["descending"]) {
                null, JsonValue.Null -> Read(JsonUITableSort(n.toInt()), null)
                is JsonValue.Bool -> Read(JsonUITableSort(n.toInt(), descending.value), null)
                else -> Read(null, EXPECTED)
            }
        }

        /** 見出しの [column] を押したあとに `bind` に書く値。同じ列なら向きを裏返し、ほかの列（並べ替えていないときを含む）なら小さい順。 */
        public fun next(current: JsonUITableSort?, column: Int): JsonValue {
            val descending = if (current?.column == column) !current.descending else false
            return JsonValue.Object(mapOf("column" to JsonValue.Number(column.toDouble()), "descending" to JsonValue.Bool(descending)))
        }

        /**
         * 並べ替えた行の順（元の位置の並び）。[values] は行ごとの並べ替える列の値（JSON に書いたまま）。
         *
         * 比べ方: 数は数として、文字と bool は文字（bool は `"true"`・`"false"`）として、Unicode のコードポイントの並びで比べる
         * （正規化・大文字小文字・言語の並びは使わない。両 OS で同じ）。数は文字より前。セルのオブジェクトは `text` で比べる。
         * 空（`null`・無い・空の文字・配列）は向きによらず最後。同じ値は元の順のまま（安定）。降順は空でない値の順を逆にする。
         */
        public fun order(values: List<JsonValue?>, descending: Boolean): List<Int> {
            val keys = values.map(::sortKey)
            return values.indices.sortedWith { a, b ->
                val x = keys[a]
                val y = keys[b]
                when {
                    x == null && y == null -> 0
                    x == null -> 1
                    y == null -> -1
                    else -> if (descending) compareKeys(y, x) else compareKeys(x, y)
                }
            }
        }

        /** 並べ替えのキー。数は [Double]、文字はコードポイントの配列。空は `null`。 */
        private fun sortKey(value: JsonValue?): Any? = when (value) {
            is JsonValue.Number -> value.value
            is JsonValue.Str -> if (value.value.isEmpty()) null else value.value.codePoints().toArray()
            is JsonValue.Bool -> (if (value.value) "true" else "false").codePoints().toArray()
            is JsonValue.Object -> sortKey(value.fields["text"])
            else -> null
        }

        private fun compareKeys(x: Any, y: Any): Int = when {
            // -0 と 0 は同じ（compareTo は分ける。Swift の < と合わせる）。
            x is Double && y is Double -> when {
                x < y -> -1
                x > y -> 1
                else -> 0
            }
            x is Double -> -1
            y is Double -> 1
            else -> {
                val a = x as IntArray
                val b = y as IntArray
                var i = 0
                var result = a.size.compareTo(b.size)
                while (i < minOf(a.size, b.size)) {
                    if (a[i] != b[i]) {
                        result = a[i].compareTo(b[i])
                        break
                    }
                    i++
                }
                result
            }
        }
    }
}

/**
 * [sort] の順に並べ替えた表（`rows` と `rowSources` を一緒に入れ替える。`onRowTap` の `index` は書いた位置のまま）。
 * `null`・出どころの数が行と合わない表はそのまま。
 */
public fun JsonUIComponent.Table.sorted(sort: JsonUITableSort?): JsonUIComponent.Table {
    if (sort == null || rowSources.size != rows.size || sort.column !in columns.indices) return this
    val order = JsonUITableSort.order(rowSources.map { it.values.getOrNull(sort.column) }, sort.descending)
    return copy(rows = order.map { rows[it] }, rowSources = order.map { rowSources[it] })
}
