package io.github.flockstead.jsonui.core.expression

import io.github.flockstead.jsonui.core.JsonPath
import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.component.JsonUIComponent
import io.github.flockstead.jsonui.core.valueAt
import kotlin.math.floor

/**
 * 配列を作り替える組み込み関数（仕様 5.4 節）。どれも新しい配列を返し、元の値は変えません。
 *
 * 1 つ目の引数の `null` は空の配列として読みます（まだ書いていない `state` に足せるように）。
 * 配列でも `null` でもない値・添字に整数でない値を渡したときは、ほかの関数と同じく報告なしで `null`。
 * 結果の要素数の上限は [MAX_COUNT]（`list` の項目の上限と同じ）。足して超えたら評価器が `null` にして報告します。
 */
internal object JsonUIArrayFunctions {
    /** 結果の配列の要素数の上限。 */
    const val MAX_COUNT: Int = JsonUIComponent.List.MAX_ITEMS

    /**
     * 結果が上限を超えて、しかも引数のどの配列よりも長い（足したことで超えた）か。
     *
     * もとから上限を超える配列（サーバの JSON から入りうる）に `remove`・`move`・`slice`・`filter`・`sortBy` を使っても、
     * `null` にして `setState` で一覧を消さないように、増えない結果には上限をかけない。
     */
    fun exceedsLimit(count: Int, args: List<JsonValue>): Boolean {
        if (count <= MAX_COUNT) return false
        val longest = args.maxOfOrNull { (it as? JsonValue.Array)?.items?.size ?: 0 } ?: 0
        return count > longest
    }

    val TABLE: Map<String, (List<JsonValue>) -> JsonValue> = mapOf(
        "append" to ::append,
        "remove" to ::remove,
        "toggle" to ::toggle,
        "concat" to ::concat,
        "slice" to ::slice,
        "move" to ::move,
        "filter" to ::filter,
        "sortBy" to ::sortBy,
        "every" to ::every,
        "some" to ::some,
    )

    /** `null` は空の配列、配列はそのまま、ほかは読めない（`null`）。 */
    private fun items(v: JsonValue): List<JsonValue>? = when (v) {
        JsonValue.Null -> emptyList()
        is JsonValue.Array -> v.items
        else -> null
    }

    /** 整数の数値なら `Long`。範囲は ±2^53 に収める（それより大きい数は、どの配列でも範囲外なので丸めてよい）。 */
    private fun integer(v: JsonValue): Long? {
        if (v !is JsonValue.Number) return null
        val n = v.value
        if (!n.isFinite() || n != floor(n)) return null
        return n.coerceIn(-MAX_SAFE, MAX_SAFE).toLong()
    }

    private const val MAX_SAFE: Double = 9_007_199_254_740_992.0

    /** `append(a, x)`: 末尾に `x` を足した配列。 */
    private fun append(args: List<JsonValue>): JsonValue {
        if (args.size != 2) return JsonValue.Null
        val a = items(args[0]) ?: return JsonValue.Null
        return JsonValue.Array(a + args[1])
    }

    /** `remove(a, x)`: `==` で `x` と等しい要素をすべて除いた配列。 */
    private fun remove(args: List<JsonValue>): JsonValue {
        if (args.size != 2) return JsonValue.Null
        val a = items(args[0]) ?: return JsonValue.Null
        return JsonValue.Array(a.filter { !it.strictlyEquals(args[1]) })
    }

    /** `toggle(a, x)`: `x` を含んでいれば `remove`、含んでいなければ `append`。 */
    private fun toggle(args: List<JsonValue>): JsonValue {
        if (args.size != 2) return JsonValue.Null
        val a = items(args[0]) ?: return JsonValue.Null
        return if (a.any { it.strictlyEquals(args[1]) }) {
            JsonValue.Array(a.filter { !it.strictlyEquals(args[1]) })
        } else {
            JsonValue.Array(a + args[1])
        }
    }

    /** `concat(a, b)`: 2 つの配列をつないだ配列。 */
    private fun concat(args: List<JsonValue>): JsonValue {
        if (args.size != 2) return JsonValue.Null
        val a = items(args[0]) ?: return JsonValue.Null
        val b = items(args[1]) ?: return JsonValue.Null
        return JsonValue.Array(a + b)
    }

    /**
     * `slice(a, from)`・`slice(a, from, to)`: `from` 以上 `to` 未満の部分。
     *
     * 負の添字は末尾から数える（`-1` は最後の要素）。範囲の外は端に収め、`to` が `from` 以下なら空の配列。
     */
    private fun slice(args: List<JsonValue>): JsonValue {
        if (args.size != 2 && args.size != 3) return JsonValue.Null
        val a = items(args[0]) ?: return JsonValue.Null
        val rawFrom = integer(args[1]) ?: return JsonValue.Null
        val rawTo = if (args.size == 3) integer(args[2]) ?: return JsonValue.Null else a.size.toLong()
        val size = a.size.toLong()
        fun clamp(i: Long): Int = (if (i < 0) maxOf(0L, size + i) else minOf(size, i)).toInt()
        val from = clamp(rawFrom)
        val to = clamp(rawTo)
        return JsonValue.Array(if (from < to) a.subList(from, to).toList() else emptyList())
    }

    /**
     * `move(a, from, to)`: `from` 番目の要素を抜き、`to` 番目に入れた配列（並べ替え）。
     *
     * どちらかの添字が 0〜要素数 − 1 の外なら、元の配列のまま（`setState` で一覧を消さないように）。
     */
    private fun move(args: List<JsonValue>): JsonValue {
        if (args.size != 3) return JsonValue.Null
        val a = items(args[0]) ?: return JsonValue.Null
        val from = integer(args[1]) ?: return JsonValue.Null
        val to = integer(args[2]) ?: return JsonValue.Null
        if (from < 0 || from >= a.size || to < 0 || to >= a.size) return JsonValue.Array(a)
        val out = a.toMutableList()
        val item = out.removeAt(from.toInt())
        out.add(to.toInt(), item)
        return JsonValue.Array(out)
    }

    /** 要素の中の [path] の値。要素がオブジェクト・配列でない・パスが無いときは `null`。 */
    private fun key(element: JsonValue, path: JsonPath): JsonValue = element.valueAt(path) ?: JsonValue.Null

    /**
     * `filter(a, 'path', x)`: 要素の中の `path` の値が `==` で `x` と等しい要素だけの配列（並びは元のまま）。
     *
     * パスが無い・要素がオブジェクトでないときは、その要素の値を `null` として比べる（`x` が `null` なら残る）。
     */
    private fun filter(args: List<JsonValue>): JsonValue {
        if (args.size != 3) return JsonValue.Null
        val a = items(args[0]) ?: return JsonValue.Null
        val path = (args[1] as? JsonValue.Str)?.let { JsonPath.parse(it.value) } ?: return JsonValue.Null
        return JsonValue.Array(a.filter { key(it, path).strictlyEquals(args[2]) })
    }

    /**
     * `every(a, 'path', x)`: どの要素の中の `path` の値も `==` で `x` と等しいか（空の配列・`null` は `true`）。
     *
     * 要素の値の読み方は `filter` と同じ。「全部が満たす」は「満たさないものが無い」で書く（`!some(a, 'size', null)`）。
     */
    private fun every(args: List<JsonValue>): JsonValue {
        if (args.size != 3) return JsonValue.Null
        val a = items(args[0]) ?: return JsonValue.Null
        val path = (args[1] as? JsonValue.Str)?.let { JsonPath.parse(it.value) } ?: return JsonValue.Null
        return JsonValue.Bool(a.all { key(it, path).strictlyEquals(args[2]) })
    }

    /** `some(a, 'path', x)`: 要素の中の `path` の値が `==` で `x` と等しい要素があるか（空の配列・`null` は `false`）。 */
    private fun some(args: List<JsonValue>): JsonValue {
        if (args.size != 3) return JsonValue.Null
        val a = items(args[0]) ?: return JsonValue.Null
        val path = (args[1] as? JsonValue.Str)?.let { JsonPath.parse(it.value) } ?: return JsonValue.Null
        return JsonValue.Bool(a.any { key(it, path).strictlyEquals(args[2]) })
    }

    /**
     * `sortBy(a, 'path')`・`sortBy(a, 'path', 'desc')`: 要素の中の `path` の値で並べ替えた配列（安定）。
     *
     * 比べ方は `<` と同じ（数値どうし・文字列どうしだけ比べられる。文字列は UTF-16 のコード単位の順）。
     * 数値の要素・文字列の要素・それ以外（`null`・真偽値・配列・オブジェクト・有限でない数・パスが無い）の順にまとめ、それ以外は元の並びのまま
     * いちばん後ろに置く。`desc` は数値どうし・文字列どうしの順だけを逆にする（まとまりの順と、後ろに置く要素は変えない）。
     * 3 つ目の引数は `'asc'` か `'desc'` だけ（ほかは `null`）。
     */
    private fun sortBy(args: List<JsonValue>): JsonValue {
        if (args.size != 2 && args.size != 3) return JsonValue.Null
        val a = items(args[0]) ?: return JsonValue.Null
        val path = (args[1] as? JsonValue.Str)?.let { JsonPath.parse(it.value) } ?: return JsonValue.Null
        var descending = false
        if (args.size == 3) {
            val order = (args[2] as? JsonValue.Str)?.value
            if (order != "asc" && order != "desc") return JsonValue.Null
            descending = order == "desc"
        }
        fun rank(v: JsonValue): Int = when (v) {
            // 有限でない数（アプリの値から入りうる NaN など）は順が決まらないので、それ以外のまとまりに入れる。
            is JsonValue.Number -> if (v.value.isFinite()) 0 else 2
            is JsonValue.Str -> 1
            else -> 2
        }

        // 同じまとまりの 2 つの値の順。それ以外のまとまりは 0（元の並び）。-0.0 と 0.0 は等しい（< と同じ）。
        fun order(l: JsonValue, r: JsonValue): Int = when {
            // 有限な数どうしだけ比べる。±Infinity は NaN・null と同じまとまりなので、大小で比べると順が推移的でなくなり、
            // sortedWith が IllegalArgumentException を投げる（#446）。
            l is JsonValue.Number && r is JsonValue.Number && l.value.isFinite() && r.value.isFinite() -> when {
                l.value < r.value -> -1
                l.value > r.value -> 1
                else -> 0
            }
            // String.compareTo は UTF-16 のコード単位で比べる（Swift 側も UTF-16 で比べる）。
            l is JsonValue.Str && r is JsonValue.Str -> l.value.compareTo(r.value).coerceIn(-1, 1)
            else -> 0
        }
        val keyed = a.map { it to key(it, path) }
        // sortedWith は安定。
        val sorted = keyed.sortedWith { l, r ->
            val rl = rank(l.second)
            val rr = rank(r.second)
            when {
                rl != rr -> rl.compareTo(rr)
                descending -> order(r.second, l.second)
                else -> order(l.second, r.second)
            }
        }
        return JsonValue.Array(sorted.map { it.first })
    }
}
