package io.github.flockstead.jsonui.core.component

import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.style.JsonUIColor
import io.github.flockstead.jsonui.core.style.PropReader
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.floor
import kotlin.math.sin

/** 紙吹雪をどこから出すか。 */
public enum class JsonUIConfettiOrigin(
    /** JSON での書き方。 */
    public val rawValue: String,
) {
    /** 枠の下の 3 か所（中央・左右の端の近く）から打ち上げ、ひらひら落とす（既定）。 */
    BOTTOM("bottom"),

    /** 枠の上から降らせる。 */
    TOP("top"),
}

/** 紙吹雪の片の形。 */
public enum class JsonUIConfettiShape(
    /** 名前（共有の表での書き方）。 */
    public val rawValue: String,
) {
    /** 細長い短冊。 */
    STRIP("strip"),

    /** 正方形。 */
    SQUARE("square"),

    /** 円。 */
    CIRCLE("circle"),
}

/** ある時刻の紙吹雪の 1 片（[JsonUIComponent.Confetti.pieces]。Swift の `JsonUIConfettiPiece` と同じ）。 */
public class JsonUIConfettiPiece(
    /** 何番目の片か。 */
    public val index: Int,
    /** 形。 */
    public val shape: JsonUIConfettiShape,
    /** 片の中心の横（紙吹雪の枠の左上から。pt / dp）。 */
    public val x: Double,
    /** 片の中心の縦。 */
    public val y: Double,
    /** 片の幅（縮める前。pt / dp）。 */
    public val width: Double,
    /** 片の高さ（縮める前）。 */
    public val height: Double,
    /** 面の中の回転（ラジアン。時計回りが正）。回してから縦を [squash] 倍に縮めて描く。 */
    public val rotation: Double,
    /** 縦の縮み（裏返る見かけ。0.08 以上 1 以下）。 */
    public val squash: Double,
    /** 陰と薄くなる分を掛けた色。 */
    public val color: JsonUIColor,
) {
    override fun equals(other: Any?): Boolean =
        other is JsonUIConfettiPiece && other.index == index && other.shape == shape && other.x == x && other.y == y &&
            other.width == width && other.height == height && other.rotation == rotation && other.squash == squash && other.color == color

    override fun hashCode(): Int = listOf(index, shape, x, y, width, height, rotation, squash, color).hashCode()

    override fun toString(): String = "JsonUIConfettiPiece(index=$index, shape=$shape, x=$x, y=$y, rotation=$rotation, squash=$squash, color=$color)"
}

/** 既定の色（黄・赤・青・緑・紫・白）。 */
internal fun confettiDefaultColors(): List<JsonUIColor> =
    listOf("#FFC107", "#FF5252", "#40C4FF", "#69F0AE", "#E040FB", "#FFFFFF").mapNotNull(JsonUIColor::parse)

/** 動きの定数（仕様 13 節・`gen_confetti.py`・Swift の `Confetti.Physics` と同じ値）。 */
private object ConfettiPhysics {
    /** 片ごとの出だしのずれの上限（ミリ秒）。 */
    const val PIECE_DELAY = 220.0

    /** 空気の抵抗（毎秒）。 */
    const val DRAG = 3.0

    /** 落ちる速さの行き着く先（pt / dp 毎秒）。 */
    const val FALL = 150.0

    /** 横の揺れの幅（pt / dp）と速さ（ラジアン毎秒）。 */
    const val WOBBLE = 10.0
    const val WOBBLE_SPEED = 4.0

    /** 終わりに向けて薄くなる長さ（ミリ秒。長さの半分を超えない）。 */
    const val FADE = 900.0
    const val MIN_SQUASH = 0.08
    const val SHADE = 0.45
}

/**
 * 32 ビットの小さな乱数（mulberry32）。Swift の `Mulberry32` と同じ列を出す（`Int` の掛け算・足し算の折り返しは `UInt32` の `&*`・`&+` と同じ）。
 */
internal class Mulberry32(seed: Long) {
    private var state: Int = seed.toInt()

    /** 0 以上 1 未満。 */
    fun next(): Double {
        state += 0x6D2B79F5
        var z = state
        z = (z xor (z ushr 15)) * (z or 1)
        z = z xor (z + (z xor (z ushr 7)) * (z or 61))
        return ((z xor (z ushr 14)).toLong() and 0xFFFFFFFFL).toDouble() / 4294967296.0
    }
}

/** 陰（負なら黒へ、正なら白へ寄せる割合）と、薄くなる分（不透明度に掛ける）を掛けた色。0.5 は切り上げる。 */
internal fun confettiShaded(color: JsonUIColor, shade: Double, opacity: Double): JsonUIColor {
    fun channel(c: Int): Int {
        val v = c.toDouble()
        val mixed = if (shade < 0) v * (1 + shade) else v + (255 - v) * shade
        return floor(mixed + 0.5).toInt().coerceIn(0, 255)
    }
    val alpha = floor(color.alpha * opacity + 0.5).toInt().coerceIn(0, 255)
    return JsonUIColor(channel(color.red), channel(color.green), channel(color.blue), alpha)
}

/** [JsonUIComponent.Confetti.pieces] の中身（式は Swift と同じ。共有の表 `schema/samples/confetti/frames.json`）。 */
internal fun confettiPieces(c: JsonUIComponent.Confetti, milliseconds: Double, width: Double, height: Double): List<JsonUIConfettiPiece> {
    val finite = milliseconds.isFinite() && width.isFinite() && height.isFinite()
    // colors はコンストラクタで空にならない（空なら既定の色）が、念のため空なら何も出さない（添字の範囲外で落とさない）。
    if (c.colors.isEmpty() || !finite || width <= 0 || height <= 0 || milliseconds < 0 || milliseconds >= c.duration) return emptyList()
    val fade = minOf(ConfettiPhysics.FADE, c.duration / 2)
    val opacity = if (milliseconds <= c.duration - fade) 1.0 else (c.duration - milliseconds) / fade
    val random = Mulberry32(c.seed)
    val out = ArrayList<JsonUIConfettiPiece>(c.count)
    for (i in 0 until c.count) {
        val pieceDelay = random.next() * ConfettiPhysics.PIECE_DELAY
        val shapeRoll = random.next()
        val a = random.next()
        val b = random.next()
        val shape: JsonUIConfettiShape
        val pieceWidth: Double
        val pieceHeight: Double
        if (shapeRoll < 0.6) {
            shape = JsonUIConfettiShape.STRIP
            pieceWidth = 4.5 + a * 3.75
            pieceHeight = 9 + b * 7.5
        } else {
            shape = if (shapeRoll < 0.85) JsonUIConfettiShape.SQUARE else JsonUIConfettiShape.CIRCLE
            pieceWidth = 4.5 + a * 2.25
            pieceHeight = pieceWidth
        }
        val color = c.colors[minOf((random.next() * c.colors.size).toInt(), c.colors.size - 1)]
        val direction = random.next()
        val speed = random.next()
        val spin = (random.next() * 2 - 1) * 8
        val rotation0 = random.next() * 2 * PI
        val flip0 = random.next() * 2 * PI
        val flipSpeed = 4.8 + random.next() * 8.4
        val wobble0 = random.next() * 2 * PI
        val x0: Double
        val y0: Double
        val vx: Double
        val vy: Double
        when (c.origin) {
            JsonUIConfettiOrigin.BOTTOM -> {
                val spread = direction * 2 - 1
                val (laneX, angle) = when (i % 3) {
                    0 -> 0.5 to -90 + spread * 35
                    1 -> 0.08 to -62 + spread * 14
                    else -> 0.92 to -118 + spread * 14
                }
                val launch = height * ConfettiPhysics.DRAG * (0.55 + 0.45 * speed)
                val radians = angle * PI / 180
                x0 = laneX * width
                y0 = height + 10
                vx = launch * cos(radians)
                vy = launch * sin(radians)
            }
            JsonUIConfettiOrigin.TOP -> {
                x0 = direction * width
                y0 = -10 - speed * height * 0.25
                vx = 0.0
                vy = ConfettiPhysics.FALL
            }
        }
        val tau = (milliseconds - pieceDelay) / 1000
        if (tau < 0) continue
        val eased = (1 - exp(-ConfettiPhysics.DRAG * tau)) / ConfettiPhysics.DRAG
        val x = x0 + vx * eased + ConfettiPhysics.WOBBLE * (sin(wobble0 + ConfettiPhysics.WOBBLE_SPEED * tau) - sin(wobble0))
        val y = y0 + ConfettiPhysics.FALL * tau + (vy - ConfettiPhysics.FALL) * eased
        if (y > height + 40) continue
        val rotation = rotation0 + spin * tau
        val flip = flip0 + flipSpeed * tau
        val shade = (cos(flip) * 0.9 + sin(rotation) * 0.25).coerceIn(-1.0, 1.0) * ConfettiPhysics.SHADE
        val shaded = confettiShaded(color, shade, opacity)
        if (shaded.alpha == 0) continue
        out += JsonUIConfettiPiece(
            index = i,
            shape = shape,
            x = x,
            y = y,
            width = pieceWidth,
            height = pieceHeight,
            rotation = rotation,
            squash = maxOf(abs(cos(flip)), ConfettiPhysics.MIN_SQUASH),
            color = shaded,
        )
    }
    return out
}

/** `confetti` の `props`（仕様 13 節）。`colors` は 1 つでも読めなければ全体を報告して既定の色。`trigger` はそのまま持つ。 */
internal fun PropReader.confetti(): JsonUIComponent.Confetti {
    val c = JsonUIComponent.Confetti

    fun integer(key: String, min: Double, max: Double): Double? =
        read(key, "an integer from ${min.toLong()} to ${max.toLong()}") { v ->
            v.numberValue?.takeIf { it in min..max && it == kotlin.math.truncate(it) }
        }

    fun milliseconds(key: String, min: Double, max: Double): Double? =
        read(key, "a number of milliseconds from ${min.toInt()} to ${max.toInt()}") { v ->
            v.numberValue?.takeIf { it in min..max }?.let { if (it == 0.0) 0.0 else it }
        }
    val colors = read("colors", "1 to ${c.MAX_COLORS} colors") { v ->
        val items = v.arrayValue?.takeIf { it.isNotEmpty() && it.size <= c.MAX_COLORS } ?: return@read null
        val parsed = items.mapNotNull { if (it.isNull) null else colorValue(it) }
        parsed.takeIf { it.size == items.size }
    }
    return JsonUIComponent.Confetti(
        count = integer("count", 1.0, c.MAX_COUNT.toDouble())?.toInt() ?: c.DEFAULT_COUNT,
        colors = colors ?: c.DEFAULT_COLORS,
        origin = choice("origin", JsonUIConfettiOrigin.entries) { it.rawValue } ?: JsonUIConfettiOrigin.BOTTOM,
        duration = milliseconds("duration", c.MIN_DURATION, c.MAX_DURATION) ?: c.DEFAULT_DURATION,
        delay = milliseconds("delay", 0.0, c.MAX_DELAY) ?: 0.0,
        seed = integer("seed", 0.0, 4294967295.0)?.toLong() ?: 0L,
        trigger = props["trigger"] ?: JsonValue.Null,
    )
}
