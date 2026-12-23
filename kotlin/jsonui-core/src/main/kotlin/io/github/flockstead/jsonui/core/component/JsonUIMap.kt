package io.github.flockstead.jsonui.core.component

import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.style.JsonUIColor
import io.github.flockstead.jsonui.core.style.PropReader
import kotlin.math.PI
import kotlin.math.atan
import kotlin.math.cos
import kotlin.math.ln
import kotlin.math.pow
import kotlin.math.sinh
import kotlin.math.tan

// 地図とピン `map`（`docs/spec/schema-v1.md` の 13 節「地図」）。Swift の `JsonUIMap.swift` と同じ。

/** 緯度・経度（度）。 */
public data class JsonUIMapCoordinate(
    val latitude: Double,
    val longitude: Double,
)

/** 地図のピン 1 本。 */
public data class JsonUIMapPin(
    /** `pins` の配列の中の番号（読めない要素を除いても詰めない）。 */
    val index: Int,
    val coordinate: JsonUIMapCoordinate,
    /** 読み上げ・地図の上の名前。 */
    val title: String = DEFAULT_TITLE,
    /** ピンの色。 */
    val tint: JsonUIColor = DEFAULT_TINT,
    /** JSON に書いた要素のまま（`onPinTap` の `item`）。 */
    val item: JsonValue,
) {
    public companion object {
        /** `title` の既定。 */
        public const val DEFAULT_TITLE: String = "Pin"

        /** `tint` の既定（`#EA4335`）。 */
        public val DEFAULT_TINT: JsonUIColor = JsonUIColor(0xEA, 0x43, 0x35)
    }
}

/** 枠の中の位置（左上が 0。書き始め側によらず左から）。 */
public data class JsonUIMapPoint(
    val x: Double,
    val y: Double,
)

/**
 * Web メルカトルの縮尺と、緯度・経度から枠の中の位置への置き方（仕様 13 節「地図」）。
 *
 * `zoom` の段では、世界（経度 −180〜180、緯度 ±[MAX_LATITUDE]）を一辺 256 × 2^`zoom` の正方形に描きます。
 */
public object JsonUIMapCamera {
    /** Web メルカトルで描ける緯度の上限（度）。 */
    public const val MAX_LATITUDE: Double = 85.05112878

    /** `zoom` の段の世界の一辺の長さ。 */
    public fun worldSize(zoom: Double): Double = 256 * 2.0.pow(zoom)

    /** 世界の正方形の中の位置（左上が 0）。緯度は ±[MAX_LATITUDE] に収め、経度は −180〜180 に収める。 */
    public fun project(
        coordinate: JsonUIMapCoordinate,
        zoom: Double,
    ): JsonUIMapPoint {
        val size = worldSize(zoom)
        val longitude = coordinate.longitude.coerceIn(-180.0, 180.0)
        val latitude = coordinate.latitude.coerceIn(-MAX_LATITUDE, MAX_LATITUDE) * PI / 180
        val x = (longitude + 180) / 360 * size
        val y = (1 - ln(tan(latitude) + 1 / cos(latitude)) / PI) / 2 * size
        return JsonUIMapPoint(x, y)
    }

    /**
     * [coordinate] を、真ん中 [center]・縮尺 [zoom]・大きさ [width] × [height] の枠の中のどこに置くか。
     *
     * 経度は 180 度をまたいで近い側に置く（真ん中から東西に世界の半分まで）。枠の外の位置もそのまま返す（描くかは [contains]）。
     */
    public fun point(
        coordinate: JsonUIMapCoordinate,
        center: JsonUIMapCoordinate,
        zoom: Double,
        width: Double,
        height: Double,
    ): JsonUIMapPoint {
        val size = worldSize(zoom)
        val p = project(coordinate, zoom)
        val c = project(center, zoom)
        var dx = p.x - c.x
        if (dx > size / 2) {
            dx -= size
        } else if (dx < -size / 2) {
            dx += size
        }
        return JsonUIMapPoint(width / 2 + dx, height / 2 + (p.y - c.y))
    }

    /** 位置が枠の中（両端を含む）か。 */
    public fun contains(
        point: JsonUIMapPoint,
        width: Double,
        height: Double,
    ): Boolean = point.x >= 0 && point.x <= width && point.y >= 0 && point.y <= height

    /** 幅 [width] の枠に見える経度の幅（度。360 で止める）。 */
    public fun longitudeSpan(
        zoom: Double,
        width: Double,
    ): Double = (width.coerceAtLeast(0.0) * 360 / worldSize(zoom)).coerceAtMost(360.0)

    /** 真ん中の緯度 [latitude]・高さ [height] の枠に見える緯度の幅（度。上下の端の緯度の差で、描ける緯度の範囲で止める）。 */
    public fun latitudeSpan(
        latitude: Double,
        zoom: Double,
        height: Double,
    ): Double {
        val size = worldSize(zoom)
        val c = project(JsonUIMapCoordinate(latitude, 0.0), zoom)

        fun latitudeAt(y: Double): Double {
            val n = PI * (1 - 2 * y.coerceIn(0.0, size) / size)
            return atan(sinh(n)) * 180 / PI
        }
        val half = height.coerceAtLeast(0.0) / 2
        return latitudeAt(c.y - half) - latitudeAt(c.y + half)
    }
}

/** ピン [pin] を押したときの `onPinTap` で読める値（`item` は JSON に書いた要素のまま、`index` は配列の中の番号）。 */
internal fun mapLocals(pin: JsonUIMapPin): Map<String, JsonValue> = mapOf("item" to pin.item, "index" to JsonValue.Number(pin.index.toDouble()))

/** `map` の `props` を読む。 */
internal fun PropReader.map(): JsonUIComponent.Map =
    JsonUIComponent.Map(
        center =
        JsonUIMapCoordinate(
            latitude = number("latitude", "a latitude from -90 to 90") { it in -90.0..90.0 } ?: 0.0,
            longitude = number("longitude", "a longitude from -180 to 180") { it in -180.0..180.0 } ?: 0.0,
        ),
        zoom = zoom(),
        pins = pins(),
        interactive = bool("interactive") ?: true,
        alt = read("alt", "a string") { it.stringValue }?.takeIf { it.isNotEmpty() } ?: JsonUIComponent.Map.DEFAULT_ALT,
    )

/** `zoom`: 数でなければ報告して既定、0〜20 の外なら報告して収める。 */
private fun PropReader.zoom(): Double {
    val n = read("zoom", "a zoom from 0 to 20") { v -> v.numberValue?.takeUnless { it.isNaN() } } ?: return JsonUIComponent.Map.DEFAULT_ZOOM
    if (n in 0.0..20.0) return if (n == 0.0) 0.0 else n
    reportAt("zoom", "expected a zoom from 0 to 20")
    return n.coerceIn(0.0, 20.0)
}

/** `pins`: 500 個を超えたら先に 1 回報告して 501 個目からは読まず、読めない要素は `pins.<i>` に報告して除く。 */
private fun PropReader.pins(): List<JsonUIMapPin> {
    val list = read("pins", "an array of pins") { it.arrayValue } ?: return emptyList()
    val cap = JsonUIComponent.Map.MAX_PINS
    if (list.size > cap) reportAt("pins", "at most $cap pins")
    val out = ArrayList<JsonUIMapPin>()
    for ((i, element) in list.take(cap).withIndex()) {
        val fields = element.objectValue
        val latitude = fields?.get("latitude")?.numberValue?.takeIf { it in -90.0..90.0 }
        val longitude = fields?.get("longitude")?.numberValue?.takeIf { it in -180.0..180.0 }
        if (fields == null || latitude == null || longitude == null) {
            reportAt("pins.$i", "expected {latitude: -90...90, longitude: -180...180}")
            continue
        }
        val reader = nested(fields, "$propsLocation.pins.$i")
        out +=
            JsonUIMapPin(
                index = i,
                coordinate = JsonUIMapCoordinate(if (latitude == 0.0) 0.0 else latitude, if (longitude == 0.0) 0.0 else longitude),
                title = reader.read("title", "a string") { it.stringValue }?.takeIf { it.isNotEmpty() } ?: JsonUIMapPin.DEFAULT_TITLE,
                tint = reader.color("tint") ?: JsonUIMapPin.DEFAULT_TINT,
                item = element,
            )
    }
    return out
}
