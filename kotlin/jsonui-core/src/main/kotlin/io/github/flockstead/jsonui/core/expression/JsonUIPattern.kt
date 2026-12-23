package io.github.flockstead.jsonui.core.expression

import io.github.flockstead.jsonui.core.JsonParser

/**
 * `matches(text, pattern)` の正規表現。
 *
 * プラットフォームの正規表現（ICU・java.util.regex）は `\d` が全角数字に当たるかなど細部が違い、
 * 書き方によっては時間が指数的に伸びる（サーバの JSON は信用できない入力）。そこで、決まった小さな文法を
 * コードポイントの並びに対して自前で解釈する。照合は状態の集合を進める方式（Thompson / Pike VM）で、
 * 時間は「文字列の長さ × 命令の数」に比例する。文法と上限は `docs/spec/schema-v1.md` の 5.6 節。
 * Swift の `JsonUIPattern` と同じ作り。
 */
internal class JsonUIPattern private constructor(private val program: List<Instruction>) {
    internal class SyntaxError(message: String) : Exception(message)

    /**
     * コードポイントの範囲の和。`negated` なら補集合。
     *
     * 範囲は並べて重なり・隣り合うものをまとめておき、照合では二分探索で引く（大きいクラスでも 1 文字の照合を軽く保つ）。
     */
    internal class CharSet(ranges: List<IntRange>, val negated: Boolean = false) {
        val ranges: List<IntRange> = merge(ranges)

        fun contains(c: Int): Boolean {
            var lo = 0
            var hi = ranges.size
            while (lo < hi) {
                val mid = (lo + hi) / 2
                if (ranges[mid].last < c) lo = mid + 1 else hi = mid
            }
            val found = lo < ranges.size && ranges[lo].first <= c
            return found != negated
        }

        private companion object {
            fun merge(ranges: List<IntRange>): List<IntRange> {
                val out = ArrayList<IntRange>()
                for (r in ranges.sortedBy { it.first }) {
                    val last = out.lastOrNull()
                    if (last != null && r.first <= last.last + 1) {
                        out[out.size - 1] = last.first..maxOf(last.last, r.last)
                    } else {
                        out += r
                    }
                }
                return out
            }
        }
    }

    internal sealed interface Instruction {
        data class Char(val set: CharSet) : Instruction
        data class Split(val a: Int, val b: Int) : Instruction
        data class Jump(val to: Int) : Instruction
        data object Match : Instruction
    }

    internal sealed interface Node {
        data class Set(val set: CharSet) : Node
        data class Concat(val items: List<Node>) : Node
        data class Alternation(val items: List<Node>) : Node

        /** `max` が `null` なら上限なし。 */
        data class Repeating(val body: Node, val min: Int, val max: Int?) : Node
    }

    /** 文字列全体がパターンに当たるか。仕事量が `budget` の残りを超えるなら `null`。超えなければ `budget` から引く。 */
    fun matches(text: String, budget: LongArray): Boolean? {
        // 対になっていないサロゲートは U+FFFD として数える（Swift の String と同じに見る）。
        val input = JsonParser.replaceLoneSurrogates(text).codePoints().toArray()
        val work = (input.size.toLong() + 1) * program.size
        if (work > budget[0]) return null
        budget[0] -= work
        val marks = IntArray(program.size)
        var generation = 1
        var current = ArrayList<Int>()
        add(0, current, marks, generation)
        for (c in input) {
            generation++
            val next = ArrayList<Int>()
            for (pc in current) {
                val inst = program[pc]
                if (inst is Instruction.Char && inst.set.contains(c)) add(pc + 1, next, marks, generation)
            }
            current = next
            if (current.isEmpty()) return false
        }
        return current.any { program[it] == Instruction.Match }
    }

    /** `start` から空の遷移でたどれる命令を、文字を読む命令と `Match` だけ `list` に足す。 */
    private fun add(start: Int, list: MutableList<Int>, marks: IntArray, generation: Int) {
        val stack = ArrayDeque<Int>()
        stack.addLast(start)
        while (stack.isNotEmpty()) {
            val pc = stack.removeLast()
            if (marks[pc] == generation) continue
            marks[pc] = generation
            when (val inst = program[pc]) {
                is Instruction.Jump -> stack.addLast(inst.to)
                is Instruction.Split -> {
                    // 優先順位は結果に影響しない（当たるかどうかだけを見る）。
                    stack.addLast(inst.b)
                    stack.addLast(inst.a)
                }
                is Instruction.Char, Instruction.Match -> list += pc
            }
        }
    }

    internal companion object {
        /** パターンの長さ（コードポイント）の上限。 */
        const val MAX_PATTERN_LENGTH: Int = 1000

        /** 組み立てた命令の数の上限。 */
        const val MAX_PROGRAM_SIZE: Int = 2000

        /** `{n,m}` の数の上限。 */
        const val MAX_REPEAT: Int = 1000

        /** 1 回の式の評価の中の照合の仕事量（`(文字列のコードポイント数 + 1) × 命令の数` の合計）の上限。 */
        const val MAX_WORK: Long = 2_000_000

        /** パターンを解釈します。文法の誤り・上限を超えたら [SyntaxError]。 */
        fun compile(pattern: String): JsonUIPattern {
            val scalars = JsonParser.replaceLoneSurrogates(pattern).codePoints().toArray()
            if (scalars.size > MAX_PATTERN_LENGTH) {
                throw SyntaxError("pattern is longer than $MAX_PATTERN_LENGTH code points")
            }
            val node = PatternParser(scalars).parseWhole()
            if (size(node) > MAX_PROGRAM_SIZE - 1) {
                throw SyntaxError("pattern is too complex (more than $MAX_PROGRAM_SIZE instructions)")
            }
            val out = ArrayList<Instruction>()
            emit(node, out)
            out += Instruction.Match
            return JsonUIPattern(out)
        }

        /** 組み立てたときの命令の数。大きくなりすぎたら [Long.MAX_VALUE] で止める。 */
        fun size(node: Node): Long {
            fun add(a: Long, b: Long): Long = if (a > Long.MAX_VALUE - b) Long.MAX_VALUE else a + b
            fun mul(a: Long, b: Long): Long = if (b != 0L && a > Long.MAX_VALUE / b) Long.MAX_VALUE else a * b
            return when (node) {
                is Node.Set -> 1
                is Node.Concat -> node.items.fold(0L) { acc, n -> add(acc, size(n)) }
                is Node.Alternation ->
                    add(node.items.fold(0L) { acc, n -> add(acc, size(n)) }, mul(node.items.size - 1L, 2))
                is Node.Repeating -> {
                    val s = size(node.body)
                    // 必ず繰り返す回数は、本体が 0 命令（`()` など）でも 1 回を 1 と数える（組み立ては本体を回数だけたどるので、
                    // 空の本体の繰り返しを重ねても上限に当たるように。仕様 5.6 節）。
                    val required = mul(node.min.toLong(), maxOf(s, 1L))
                    val max = node.max
                    if (max != null) add(required, mul((max - node.min).toLong(), add(s, 1))) else add(required, add(s, 2))
                }
            }
        }

        fun emit(node: Node, out: MutableList<Instruction>) {
            when (node) {
                is Node.Set -> out += Instruction.Char(node.set)
                is Node.Concat -> node.items.forEach { emit(it, out) }
                is Node.Alternation -> {
                    // split(a, 次) a jump(終わり) split(b, 次) b jump(終わり) … 最後
                    val jumps = ArrayList<Int>()
                    node.items.forEachIndexed { i, item ->
                        if (i == node.items.lastIndex) {
                            emit(item, out)
                        } else {
                            val split = out.size
                            out += Instruction.Split(0, 0)
                            emit(item, out)
                            jumps += out.size
                            out += Instruction.Jump(0)
                            out[split] = Instruction.Split(split + 1, out.size)
                        }
                    }
                    for (j in jumps) out[j] = Instruction.Jump(out.size)
                }
                is Node.Repeating -> {
                    repeat(node.min) { emit(node.body, out) }
                    val max = node.max
                    if (max != null) {
                        // split(本体, 終わり) 本体 split(本体, 終わり) 本体 …
                        val splits = ArrayList<Int>()
                        repeat(max - node.min) {
                            splits += out.size
                            out += Instruction.Split(0, 0)
                            emit(node.body, out)
                        }
                        for (s in splits) out[s] = Instruction.Split(s + 1, out.size)
                    } else {
                        // L: split(本体, 終わり) 本体 jump(L)
                        val loop = out.size
                        out += Instruction.Split(0, 0)
                        emit(node.body, out)
                        out += Instruction.Jump(loop)
                        out[loop] = Instruction.Split(loop + 1, out.size)
                    }
                }
            }
        }
    }
}

/** パターンの構文解析。文法は 5.6 節。 */
internal class PatternParser(private val s: IntArray) {
    private var i = 0
    private var end = s.size
    private var depth = 0

    private fun syntaxError(message: String) = JsonUIPattern.SyntaxError("$message at $i")

    private val atEnd: Boolean get() = i >= end

    private fun peek(): Int? = if (i < end) s[i] else null

    fun parseWhole(): JsonUIPattern.Node {
        // 先頭の `^` と末尾の `$` は書いてもよい（いつも全体に当てるので意味はない）。
        if (i < end && s[i] == '^'.code) i++
        if (end > i && s[end - 1] == '$'.code) {
            var backslashes = 0
            var k = end - 2
            while (k >= i && s[k] == '\\'.code) {
                backslashes++
                k--
            }
            if (backslashes % 2 == 0) end--
        }
        val node = parseAlternation()
        if (!atEnd) throw syntaxError("unexpected ')'")
        return node
    }

    private fun parseAlternation(): JsonUIPattern.Node {
        val items = mutableListOf(parseConcat())
        while (peek() == '|'.code) {
            i++
            items += parseConcat()
        }
        return items.singleOrNull() ?: JsonUIPattern.Node.Alternation(items)
    }

    private fun parseConcat(): JsonUIPattern.Node {
        val items = mutableListOf<JsonUIPattern.Node>()
        while (true) {
            val c = peek() ?: break
            if (c == '|'.code || c == ')'.code) break
            var atom = parseAtom()
            while (true) {
                val q = parseQuantifier() ?: break
                atom = JsonUIPattern.Node.Repeating(atom, q.first, q.second)
            }
            items += atom
        }
        return items.singleOrNull() ?: JsonUIPattern.Node.Concat(items)
    }

    private fun parseQuantifier(): Pair<Int, Int?>? {
        val c = peek() ?: return null
        return when (c) {
            '*'.code -> { i++; 0 to null }
            '+'.code -> { i++; 1 to null }
            '?'.code -> { i++; 0 to 1 }
            '{'.code -> {
                i++
                val lo = parseNumber() ?: throw syntaxError("expected a number after '{'")
                var hi: Int? = lo
                if (peek() == ','.code) {
                    i++
                    hi = if (peek() == '}'.code) null else parseNumber()
                    if (hi == null && peek() != '}'.code) throw syntaxError("expected a number or '}'")
                }
                if (peek() != '}'.code) throw syntaxError("expected '}'")
                i++
                if (lo > JsonUIPattern.MAX_REPEAT || (hi ?: 0) > JsonUIPattern.MAX_REPEAT) {
                    throw syntaxError("{n,m} must be at most ${JsonUIPattern.MAX_REPEAT}")
                }
                if (hi != null && hi < lo) throw syntaxError("{n,m} with m < n")
                lo to hi
            }
            else -> null
        }
    }

    /** 10 進の数（[JsonUIPattern.MAX_REPEAT] まで）。数字が無ければ `null`。上限を超えたら `MAX_REPEAT + 1` にして後で断る。 */
    private fun parseNumber(): Int? {
        var value = 0
        var any = false
        while (true) {
            val c = peek() ?: break
            if (c < '0'.code || c > '9'.code) break
            any = true
            value = minOf(value * 10 + (c - '0'.code), JsonUIPattern.MAX_REPEAT + 1)
            i++
        }
        return if (any) value else null
    }

    private fun parseAtom(): JsonUIPattern.Node {
        val c = peek() ?: throw syntaxError("unexpected end")
        return when (c) {
            '('.code -> {
                i++
                if (i + 1 < end && s[i] == '?'.code && s[i + 1] == ':'.code) i += 2
                depth++
                if (depth > MAX_DEPTH) throw syntaxError("groups are nested too deeply")
                val inner = parseAlternation()
                depth--
                if (peek() != ')'.code) throw syntaxError("expected ')'")
                i++
                inner
            }
            '['.code -> {
                i++
                JsonUIPattern.Node.Set(parseClass())
            }
            '.'.code -> {
                i++
                JsonUIPattern.Node.Set(JsonUIPattern.CharSet(emptyList(), negated = true))
            }
            '\\'.code -> {
                i++
                JsonUIPattern.Node.Set(parseEscape().first)
            }
            '*'.code, '+'.code, '?'.code, '{'.code -> throw syntaxError("nothing to repeat")
            ']'.code, '}'.code, '^'.code, '$'.code -> throw syntaxError("'${Character.toChars(c).concatToString()}' must be escaped")
            else -> {
                i++
                JsonUIPattern.Node.Set(JsonUIPattern.CharSet(listOf(c..c)))
            }
        }
    }

    /** `\` の後を読む。2 つ目は 1 文字のとき（クラスの範囲の端に使える）。 */
    private fun parseEscape(): Pair<JsonUIPattern.CharSet, Int?> {
        val c = peek() ?: throw syntaxError("'\\' at end")
        i++
        return when (c) {
            'd'.code -> JsonUIPattern.CharSet(DIGITS) to null
            'D'.code -> JsonUIPattern.CharSet(DIGITS, negated = true) to null
            'w'.code -> JsonUIPattern.CharSet(WORD) to null
            'W'.code -> JsonUIPattern.CharSet(WORD, negated = true) to null
            's'.code -> JsonUIPattern.CharSet(SPACE) to null
            'S'.code -> JsonUIPattern.CharSet(SPACE, negated = true) to null
            'n'.code -> single(0x0A)
            'r'.code -> single(0x0D)
            't'.code -> single(0x09)
            'u'.code -> {
                if (peek() != '{'.code) throw syntaxError("expected '{' after \\u")
                i++
                var value = 0
                var count = 0
                while (true) {
                    val d = peek()?.let { hex(it) } ?: break
                    count++
                    if (count > 6) throw syntaxError("too many hex digits")
                    value = value * 16 + d
                    i++
                }
                if (count == 0 || peek() != '}'.code) throw syntaxError("expected hex digits and '}'")
                i++
                if (value > 0x10FFFF || value in 0xD800..0xDFFF) throw syntaxError("not a Unicode scalar value")
                single(value)
            }
            else -> {
                if (c !in ESCAPABLE) throw syntaxError("unknown escape")
                single(c)
            }
        }
    }

    private fun single(c: Int): Pair<JsonUIPattern.CharSet, Int?> = JsonUIPattern.CharSet(listOf(c..c)) to c

    /** `[` の後から `]` までを読む。 */
    private fun parseClass(): JsonUIPattern.CharSet {
        var negated = false
        if (peek() == '^'.code) {
            negated = true
            i++
        }
        val ranges = mutableListOf<IntRange>()
        var first = true
        while (true) {
            val c = peek() ?: throw syntaxError("expected ']'")
            if (c == ']'.code) {
                if (first) throw syntaxError("empty class")
                i++
                break
            }
            val start = parseClassItem(first)
            first = false
            // `a-z`。`-` が最後（`]` の直前）ならそのままの文字。
            if (peek() == '-'.code && i + 1 < end && s[i + 1] != ']'.code) {
                i++
                val lo = start.second ?: throw syntaxError("a range must start with one character")
                val hi = parseClassItem(false).second ?: throw syntaxError("a range must end with one character")
                if (lo > hi) throw syntaxError("range out of order")
                ranges += lo..hi
            } else {
                ranges += if (start.first.negated) complement(start.first.ranges) else start.first.ranges
            }
        }
        return JsonUIPattern.CharSet(ranges, negated)
    }

    private fun parseClassItem(first: Boolean): Pair<JsonUIPattern.CharSet, Int?> {
        val c = peek() ?: throw syntaxError("expected ']'")
        return when {
            c == '\\'.code -> {
                i++
                parseEscape()
            }
            c == '['.code -> throw syntaxError("'[' in a class must be escaped")
            c == '-'.code && !first -> {
                // 先頭・末尾以外の、範囲にならない `-`（`a--`、`\d-z` など）は書き間違いとして断る。
                if (i + 1 < end && s[i + 1] == ']'.code) {
                    i++
                    single(c)
                } else {
                    throw syntaxError("'-' must be escaped here")
                }
            }
            else -> {
                i++
                single(c)
            }
        }
    }

    private companion object {
        /** 括弧の入れ子の上限（再帰の深さを抑える）。 */
        const val MAX_DEPTH = 100

        val DIGITS = listOf(0x30..0x39)
        val WORD = listOf(0x30..0x39, 0x41..0x5A, 0x5F..0x5F, 0x61..0x7A)
        val SPACE = listOf(
            0x09..0x0D, 0x20..0x20, 0x85..0x85, 0xA0..0xA0, 0x1680..0x1680, 0x2000..0x200A,
            0x2028..0x2029, 0x202F..0x202F, 0x205F..0x205F, 0x3000..0x3000,
        )

        /** `\` の後に書ける、そのままの文字。 */
        val ESCAPABLE: Set<Int> = "\\.[](){}*+?|^$-/".map { it.code }.toSet()

        fun hex(c: Int): Int? = when (c) {
            in 0x30..0x39 -> c - 0x30
            in 0x41..0x46 -> c - 0x41 + 10
            in 0x61..0x66 -> c - 0x61 + 10
            else -> null
        }

        /** 範囲の補集合（0〜U+10FFFF の中で）。 */
        fun complement(ranges: List<IntRange>): List<IntRange> {
            val out = mutableListOf<IntRange>()
            var next = 0
            for (r in ranges.sortedBy { it.first }) {
                if (r.first > next) out += next until r.first
                if (r.last >= next) next = r.last + 1
            }
            if (next <= 0x10FFFF) out += next..0x10FFFF
            return out
        }
    }
}
