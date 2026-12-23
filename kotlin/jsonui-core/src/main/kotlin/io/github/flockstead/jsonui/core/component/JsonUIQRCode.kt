package io.github.flockstead.jsonui.core.component

import io.github.flockstead.jsonui.core.style.PropReader
import kotlin.math.floor

/**
 * QR コードの升目（仕様 13 節の `qrCode`）。文字列を UTF-8 のバイトモードで符号化し（ECI は付けない）、型番は誤り訂正の段階で
 * 入る最小のもの、マスクは JIS X 0510（ISO/IEC 18004）の失点がいちばん小さいもの（同点なら番号の小さいもの）にする。
 * Swift の `JsonUIQRCode` と同じ升目になる（共有の表 `schema/samples/qr/codes.json`）。
 */
public class JsonUIQRCode private constructor(
    /** 型番（1〜40）。 */
    public val version: Int,
    /** 選んだマスクの番号（0〜7）。 */
    internal val mask: Int,
    private val modules: BooleanArray,
) {
    /** 一辺の升目の数（`version × 4 + 17`。静かな余白は含まない）。 */
    public val size: Int = version * 4 + 17

    /** 升目 ([x], [y])（左上が 0, 0）が黒か。範囲の外は白。 */
    public fun isDark(x: Int, y: Int): Boolean = x in 0 until size && y in 0 until size && modules[y * size + x]

    override fun equals(other: Any?): Boolean =
        other is JsonUIQRCode && other.version == version && other.mask == mask && other.modules.contentEquals(modules)

    override fun hashCode(): Int = 31 * (31 * version + mask) + modules.contentHashCode()

    override fun toString(): String = "JsonUIQRCode(version=$version, mask=$mask)"

    /** 誤り訂正の段階（復元できる割合はおよそ L 7%・M 15%・Q 25%・H 30%）。 */
    public enum class ErrorCorrection(
        /** JSON での書き方。 */
        public val rawValue: String,
        /** 形式情報に入れる 2 ビット。 */
        internal val formatBits: Int,
    ) {
        LOW("low", 1),
        MEDIUM("medium", 0),
        QUARTILE("quartile", 3),
        HIGH("high", 2),
    }

    /** 描く枠の中での升目の置き方（画素）。[module] は 1 升の一辺、[x]・[y] は左上。 */
    public data class Layout(public val module: Double, public val x: Double, public val y: Double)

    public companion object {
        /**
         * 幅 [width]・高さ [height]（画素）の枠に一辺 [modules] 升を描くときの置き方（Swift の `JsonUIQRCode.layout` と同じ。
         * 共有の表 `schema/samples/qr/codes.json` の `layout`）。1 升は短い辺を [modules] で割って切り捨てた整数の画素
         * （升目の間に細い線が出ないように）。それが 0 になる小さな枠だけ端数にする。余りは半分ずつ空け、左上は画素に切り捨てる。
         */
        public fun layout(width: Double, height: Double, modules: Int): Layout {
            // 大きさの無い枠・NaN・無限大は何も描かない置き方にする（Swift と同じ）。
            if (!width.isFinite() || !height.isFinite() || width <= 0.0 || height <= 0.0) return Layout(0.0, 0.0, 0.0)
            val n = modules.coerceAtLeast(1)
            val side = minOf(width, height)
            val whole = floor(side / n)
            val module = if (whole >= 1.0) whole else side / n
            // 端数の升では余りが丸めの誤差でわずかに負になりうるので、左上は 0 より左にしない。
            return Layout(module, maxOf(0.0, floor((width - module * n) / 2)), maxOf(0.0, floor((height - module * n) / 2)))
        }

        /** [text] を [errorCorrection] で符号化する。型番 40 にも入らなければ `null`。 */
        internal fun encode(text: String, errorCorrection: ErrorCorrection): JsonUIQRCode? =
            QRBuilder.encode(text.encodeToByteArray(), errorCorrection)

        /** [byteCount] バイトが入る最小の型番。入らなければ `null`。 */
        internal fun version(byteCount: Int, errorCorrection: ErrorCorrection): Int? {
            // 先に上限で切る（大きな数でビット数の計算があふれないように）。
            if (byteCount < 0 || byteCount > maxBytes(errorCorrection)) return null
            return (1..40).firstOrNull { QRBuilder.dataBits(byteCount, it) <= QRBuilder.dataCodewords(it, errorCorrection) * 8 }
        }

        /** [errorCorrection] で入るバイト数の上限（型番 40。モード 4 ビットと文字数 16 ビットの 20 ビットを引いて切り捨て）。 */
        internal fun maxBytes(errorCorrection: ErrorCorrection): Int = QRBuilder.dataCodewords(40, errorCorrection) - 3

        internal fun make(version: Int, mask: Int, modules: BooleanArray): JsonUIQRCode = JsonUIQRCode(version, mask, modules)
    }
}

/** 符号化の手順（Swift の `QRBuilder` と同じ）。 */
private class QRBuilder(private val version: Int, private val ecl: JsonUIQRCode.ErrorCorrection) {
    private val size = version * 4 + 17
    private val modules = BooleanArray(size * size)
    private val function = BooleanArray(size * size)

    private fun set(x: Int, y: Int, dark: Boolean) {
        modules[y * size + x] = dark
    }

    private fun setFunction(x: Int, y: Int, dark: Boolean) {
        set(x, y, dark)
        function[y * size + x] = true
    }

    private fun build(data: IntArray): JsonUIQRCode {
        drawFunctionPatterns()
        drawCodewords(interleave(data))
        var best = 0
        var bestPenalty = Int.MAX_VALUE
        for (mask in 0 until 8) {
            applyMask(mask)
            drawFormatBits(mask)
            val penalty = penalty()
            if (penalty < bestPenalty) {
                best = mask
                bestPenalty = penalty
            }
            applyMask(mask)
        }
        applyMask(best)
        drawFormatBits(best)
        return JsonUIQRCode.make(version, best, modules)
    }

    private fun drawFunctionPatterns() {
        for (i in 0 until size) {
            setFunction(6, i, i % 2 == 0)
            setFunction(i, 6, i % 2 == 0)
        }
        drawFinder(3, 3)
        drawFinder(size - 4, 3)
        drawFinder(3, size - 4)
        val positions = alignmentPositions()
        val n = positions.size
        for (i in 0 until n) {
            for (j in 0 until n) {
                if ((i == 0 && j == 0) || (i == 0 && j == n - 1) || (i == n - 1 && j == 0)) continue
                drawAlignment(positions[i], positions[j])
            }
        }
        drawFormatBits(0)
        drawVersion()
    }

    private fun drawFinder(x: Int, y: Int) {
        for (dy in -4..4) {
            for (dx in -4..4) {
                val dist = maxOf(kotlin.math.abs(dx), kotlin.math.abs(dy))
                val xx = x + dx
                val yy = y + dy
                if (xx in 0 until size && yy in 0 until size) setFunction(xx, yy, dist != 2 && dist != 4)
            }
        }
    }

    private fun drawAlignment(x: Int, y: Int) {
        for (dy in -2..2) {
            for (dx in -2..2) setFunction(x + dx, y + dy, maxOf(kotlin.math.abs(dx), kotlin.math.abs(dy)) != 1)
        }
    }

    private fun alignmentPositions(): IntArray {
        if (version == 1) return IntArray(0)
        val n = version / 7 + 2
        val step = (version * 8 + n * 3 + 5) / (n * 4 - 4) * 2
        val result = IntArray(n)
        result[0] = 6
        var pos = size - 7
        for (i in n - 1 downTo 1) {
            result[i] = pos
            pos -= step
        }
        return result
    }

    private fun drawFormatBits(mask: Int) {
        val data = ecl.formatBits shl 3 or mask
        var rem = data
        repeat(10) { rem = (rem shl 1) xor ((rem ushr 9) * 0x537) }
        val bits = (data shl 10 or rem) xor 0x5412
        fun bit(i: Int) = (bits ushr i) and 1 != 0
        for (i in 0..5) setFunction(8, i, bit(i))
        setFunction(8, 7, bit(6))
        setFunction(8, 8, bit(7))
        setFunction(7, 8, bit(8))
        for (i in 9 until 15) setFunction(14 - i, 8, bit(i))
        for (i in 0 until 8) setFunction(size - 1 - i, 8, bit(i))
        for (i in 8 until 15) setFunction(8, size - 15 + i, bit(i))
        setFunction(8, size - 8, true)
    }

    private fun drawVersion() {
        if (version < 7) return
        var rem = version
        repeat(12) { rem = (rem shl 1) xor ((rem ushr 11) * 0x1F25) }
        val bits = version shl 12 or rem
        for (i in 0 until 18) {
            val dark = (bits ushr i) and 1 != 0
            val a = size - 11 + i % 3
            val b = i / 3
            setFunction(a, b, dark)
            setFunction(b, a, dark)
        }
    }

    /** データの符号語を誤り訂正のブロックに分け、訂正の符号語を足して交互に並べる。 */
    private fun interleave(data: IntArray): IntArray {
        val blocks = NUM_BLOCKS[ecl.ordinal][version]
        val eccLength = ECC_PER_BLOCK[ecl.ordinal][version]
        val raw = rawModules(version) / 8
        val shortBlocks = blocks - raw % blocks
        val shortLength = raw / blocks
        val divisor = divisor(eccLength)
        val all = ArrayList<IntArray>(blocks)
        var k = 0
        for (i in 0 until blocks) {
            val length = shortLength - eccLength + if (i < shortBlocks) 0 else 1
            val block = data.copyOfRange(k, k + length)
            k += length
            val ecc = remainder(block, divisor)
            // 短いブロックは、長いブロックと添字をそろえるために 1 つ空けておく（並べるときに飛ばす）。
            all += if (i < shortBlocks) block + intArrayOf(0) + ecc else block + ecc
        }
        val result = IntArray(raw)
        var n = 0
        for (i in all[0].indices) {
            for (j in all.indices) {
                if (i != shortLength - eccLength || j >= shortBlocks) result[n++] = all[j][i]
            }
        }
        return result
    }

    private fun drawCodewords(data: IntArray) {
        var i = 0
        var right = size - 1
        while (right >= 1) {
            if (right == 6) right = 5
            for (vert in 0 until size) {
                for (j in 0..1) {
                    val x = right - j
                    val upward = (right + 1) and 2 == 0
                    val y = if (upward) size - 1 - vert else vert
                    if (!function[y * size + x] && i < data.size * 8) {
                        set(x, y, (data[i ushr 3] ushr (7 - (i and 7))) and 1 != 0)
                        i++
                    }
                }
            }
            right -= 2
        }
    }

    private fun applyMask(mask: Int) {
        for (y in 0 until size) {
            for (x in 0 until size) {
                val invert = when (mask) {
                    0 -> (x + y) % 2 == 0
                    1 -> y % 2 == 0
                    2 -> x % 3 == 0
                    3 -> (x + y) % 3 == 0
                    4 -> (x / 3 + y / 2) % 2 == 0
                    5 -> x * y % 2 + x * y % 3 == 0
                    6 -> (x * y % 2 + x * y % 3) % 2 == 0
                    else -> ((x + y) % 2 + x * y % 3) % 2 == 0
                }
                val index = y * size + x
                if (invert && !function[index]) modules[index] = !modules[index]
            }
        }
    }

    /** マスクを選ぶための失点（N1 = 3・N2 = 3・N3 = 40・N4 = 10）。 */
    private fun penalty(): Int {
        var result = 0
        for (line in 0 until 2) {
            for (a in 0 until size) {
                var runColor = false
                var run = 0
                val history = IntArray(7)
                for (b in 0 until size) {
                    val dark = if (line == 0) modules[a * size + b] else modules[b * size + a]
                    if (dark == runColor) {
                        run++
                        if (run == 5) {
                            result += 3
                        } else if (run > 5) {
                            result++
                        }
                    } else {
                        addHistory(run, history)
                        if (!runColor) result += countFinderLike(history) * 40
                        runColor = dark
                        run = 1
                    }
                }
                if (runColor) {
                    addHistory(run, history)
                    run = 0
                }
                addHistory(run + size, history)
                result += countFinderLike(history) * 40
            }
        }
        for (y in 0 until size - 1) {
            for (x in 0 until size - 1) {
                val c = modules[y * size + x]
                if (c == modules[y * size + x + 1] && c == modules[(y + 1) * size + x] && c == modules[(y + 1) * size + x + 1]) result += 3
            }
        }
        val dark = modules.count { it }
        val total = size * size
        val k = (kotlin.math.abs(dark * 20 - total * 10) + total - 1) / total - 1
        return result + k * 10
    }

    private fun addHistory(length: Int, history: IntArray) {
        // 行の始まりの前は、白の余白が続いているとみなす。
        val l = if (history[0] == 0) length + size else length
        history.copyInto(history, 1, 0, 6)
        history[0] = l
    }

    private fun countFinderLike(h: IntArray): Int {
        val n = h[1]
        val core = n > 0 && h[2] == n && h[3] == n * 3 && h[4] == n && h[5] == n
        return (if (core && h[0] >= n * 4 && h[6] >= n) 1 else 0) + (if (core && h[6] >= n * 4 && h[0] >= n) 1 else 0)
    }

    companion object {
        fun encode(bytes: ByteArray, ecl: JsonUIQRCode.ErrorCorrection): JsonUIQRCode? {
            val version = JsonUIQRCode.version(bytes.size, ecl) ?: return null
            val capacity = dataCodewords(version, ecl) * 8
            val bits = ArrayList<Boolean>(capacity)
            fun append(value: Int, count: Int) {
                for (i in count - 1 downTo 0) bits += (value ushr i) and 1 != 0
            }
            append(0x4, 4)
            append(bytes.size, countBits(version))
            for (b in bytes) append(b.toInt() and 0xFF, 8)
            append(0, minOf(4, capacity - bits.size))
            append(0, (8 - bits.size % 8) % 8)
            var pad = 0xEC
            while (bits.size < capacity) {
                append(pad, 8)
                pad = pad xor (0xEC xor 0x11)
            }
            val data = IntArray(bits.size / 8) { i -> (0 until 8).fold(0) { acc, j -> acc shl 1 or if (bits[i * 8 + j]) 1 else 0 } }
            return QRBuilder(version, ecl).build(data)
        }

        fun countBits(version: Int): Int = if (version <= 9) 8 else 16

        fun dataBits(byteCount: Int, version: Int): Int = 4 + countBits(version) + byteCount * 8

        fun dataCodewords(version: Int, ecl: JsonUIQRCode.ErrorCorrection): Int =
            rawModules(version) / 8 - ECC_PER_BLOCK[ecl.ordinal][version] * NUM_BLOCKS[ecl.ordinal][version]

        /** 機能の模様を除いた、データと訂正に使える升目の数。 */
        fun rawModules(version: Int): Int {
            var result = (16 * version + 128) * version + 64
            if (version >= 2) {
                val n = version / 7 + 2
                result -= (25 * n - 10) * n - 55
                if (version >= 7) result -= 36
            }
            return result
        }

        /** GF(2^8)（既約多項式 0x11D）の掛け算。 */
        fun multiply(x: Int, y: Int): Int {
            var z = 0
            for (i in 7 downTo 0) {
                z = (z shl 1) xor ((z ushr 7) * 0x11D)
                z = z xor (((y ushr i) and 1) * x)
            }
            return z
        }

        fun divisor(degree: Int): IntArray {
            val result = IntArray(degree)
            result[degree - 1] = 1
            var root = 1
            for (i in 0 until degree) {
                for (j in 0 until degree) {
                    result[j] = multiply(result[j], root)
                    if (j + 1 < degree) result[j] = result[j] xor result[j + 1]
                }
                root = multiply(root, 0x02)
            }
            return result
        }

        fun remainder(data: IntArray, divisor: IntArray): IntArray {
            val result = IntArray(divisor.size)
            for (b in data) {
                val factor = b xor result[0]
                result.copyInto(result, 0, 1, result.size)
                result[result.size - 1] = 0
                for (i in result.indices) result[i] = result[i] xor multiply(divisor[i], factor)
            }
            return result
        }

        // 型番ごとの 1 ブロックの訂正の符号語の数とブロックの数（JIS X 0510 の表 9。添字 0 は使わない）。行は L・M・Q・H。
        val ECC_PER_BLOCK: Array<IntArray> = arrayOf(
            intArrayOf(
                -1, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28,
                28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30,
            ),
            intArrayOf(
                -1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26,
                26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28,
            ),
            intArrayOf(
                -1, 13, 22, 18, 26, 18, 24, 18, 22, 20, 24, 28, 26, 24, 20, 30, 24, 28, 28, 26, 30,
                28, 30, 30, 30, 30, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30,
            ),
            intArrayOf(
                -1, 17, 28, 22, 16, 22, 28, 26, 26, 24, 28, 24, 28, 22, 24, 24, 30, 28, 28, 26, 28,
                30, 24, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30,
            ),
        )
        val NUM_BLOCKS: Array<IntArray> = arrayOf(
            intArrayOf(
                -1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8,
                8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25,
            ),
            intArrayOf(
                -1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16,
                17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49,
            ),
            intArrayOf(
                -1, 1, 1, 2, 2, 4, 4, 6, 6, 8, 8, 8, 10, 12, 16, 12, 17, 16, 18, 21, 20,
                23, 23, 25, 27, 29, 34, 34, 35, 38, 40, 43, 45, 48, 51, 53, 56, 59, 62, 65, 68,
            ),
            intArrayOf(
                -1, 1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18, 16, 19, 21, 25, 25,
                25, 34, 30, 32, 35, 37, 40, 42, 45, 48, 51, 54, 57, 60, 63, 66, 70, 74, 77, 81,
            ),
        )
    }
}

/**
 * `qrCode` の `props`。`value` は文字（数値・bool は文字にする）、`errorCorrection` は `low` / `medium` / `quartile` / `high`（既定
 * `medium`）、`color` は色。`value` が UTF-8 でその段階の上限を超えるときは、`value` の場所に報告する（何も描かない）。
 */
internal fun PropReader.qrCode(): JsonUIComponent.QRCode {
    val value = text("value")
    val level = choice("errorCorrection", JsonUIQRCode.ErrorCorrection.entries) { it.rawValue } ?: JsonUIQRCode.ErrorCorrection.MEDIUM
    if (JsonUIQRCode.version(value.encodeToByteArray().size, level) == null) {
        reportAt("value", "too long for a QR code at errorCorrection ${level.rawValue} (at most ${JsonUIQRCode.maxBytes(level)} bytes in UTF-8)")
    }
    return JsonUIComponent.QRCode(value, level, color("color"))
}

/** 作った升目を、しばらく使っていないものから捨てて [limit] 件まで覚える（描き直すたびに符号化し直さない。Swift と同じ）。 */
internal class QRCodeCache(private val limit: Int = 32) {
    private val entries = object : LinkedHashMap<Pair<String, JsonUIQRCode.ErrorCorrection>, JsonUIQRCode>(16, 0.75f, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<Pair<String, JsonUIQRCode.ErrorCorrection>, JsonUIQRCode>?) =
            size > limit
    }

    /** 覚えている件数。 */
    val count: Int get() = synchronized(this) { entries.size }

    /** 覚えているか（使った順は変えない）。 */
    fun contains(value: String, level: JsonUIQRCode.ErrorCorrection): Boolean = synchronized(this) { entries.containsKey(value to level) }

    // 不変条件: entries は、このオブジェクトのロックを持っている間だけ読み書きする（描画のスレッドとテストのスレッドから呼ばれうる）。
    fun get(value: String, level: JsonUIQRCode.ErrorCorrection): JsonUIQRCode? {
        if (value.isEmpty()) return null
        val key = value to level
        synchronized(this) { entries[key]?.let { return it } }
        val code = JsonUIQRCode.encode(value, level) ?: return null
        synchronized(this) { entries[key] = code }
        return code
    }

    companion object {
        val shared: QRCodeCache = QRCodeCache()
    }
}

internal fun qrCodeOf(value: String, level: JsonUIQRCode.ErrorCorrection): JsonUIQRCode? = QRCodeCache.shared.get(value, level)
