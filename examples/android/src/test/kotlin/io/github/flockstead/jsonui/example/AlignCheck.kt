package io.github.flockstead.jsonui.example

import androidx.compose.ui.geometry.Rect
import io.github.flockstead.jsonui.compose.JsonUILayoutRecorder
import io.github.flockstead.jsonui.core.JsonValue
import java.util.Locale
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min

/**
 * 揃いと高さの不揃いの検査（#1075 の続き。テストの地図の穴「真ん中に来ない・高さがそろわない」）。期待画像と比べずに、
 * JSON に書いた揃え・大きさ（[JsonUILayoutRecorder.Frame.props]）と、描いた枠を比べる。iOS の `AlignCheck` と同じ規則。
 *
 * - 真ん中のずれ：固定の小さい箱（[BOXES] の部品で、`width`・`height` が [MAX_MARK] 以下の数）に `alignment: center` を書いたのに、
 *   中身（すぐ中のノードの枠を合わせた枠）の真ん中が箱の真ん中から縦か横に [MIN_OFF_DP] と箱の短い辺の [OFF_SHARE] の大きいほうより
 *   ずれている（#707：丸い印を `column` で作り、`alignment: center` が横にしか効かず、中身が円の上に寄った）。
 * - 高さの不揃い：横に並べた、塗った（背景か枠線のある）同じ種類の箱の高さが [HEIGHT_SLACK] より違う（#714：時間のチップのうち
 *   「残り 2 枠」の付いた 13:00 だけ背が高かった）。並べたものは、`row` のすぐ中の同じ `type` で `width` が同じ `fill` か同じ数の子
 *   （同じ形のタイル。中身の幅の子は、吹き出しと時刻・見出しと札のように違う物を並べることが多いので見ない）と、
 *   `list`・`grid` の項目（`template` の根）のうち上端が同じもの。高さを決めた（`height` が数・`fill`、`aspectRatio` のある）箱は見ない。
 *   見えていない項目も見ない。
 * - 押し縮められたアイコン：`size` を数で書いた `icon` の枠の短い辺が `size` より [ICON_SLACK_DP] を超えて小さい（#1199：大きい文字で
 *   並びの文字が場所を取り、アイコンの幅が削られて字形が欠ける・消える）。見えていないアイコンは見ない。
 *
 * 判定は [check] の純粋な関数（[AlignCheckTest]）。
 */
internal object AlignCheck {
    /** 1 つのノードの配置と、判定に使う JSON の指定。長さは [bounds] が根の px、[width]・[height] が JSON の dp。 */
    data class Node(
        val location: String,
        val itemKeys: List<String>,
        val type: String,
        val bounds: Rect,
        val visible: Rect = bounds,
        val alignment: String? = null,
        val width: Double? = null,
        val height: Double? = null,
        /** `width` が `fill` なら "fill"、数ならその数の文字。それ以外（中身の幅など）は null。 */
        val widthSpec: String? = null,
        val sizedHeight: Boolean = false,
        val painted: Boolean = false,
        /** `icon` の `size`（dp。数で書いたときだけ）。 */
        val iconSize: Double? = null,
    )

    /** 真ん中に置くはずの印とみなす、固定の箱のいちばん長い辺（dp）。大きい箱は上に寄せて並べることがある。 */
    const val MAX_MARK = 64.0

    /** 真ん中のずれを崩れとみなすいちばん小さい dp（文字の行の高さと字の形のゆらぎを外す）。 */
    const val MIN_OFF_DP = 2.0

    /** 真ん中のずれを崩れとみなす、箱の短い辺に対する割合（padding で手で真ん中に寄せた箱の 1〜2dp のずれを外す）。 */
    const val OFF_SHARE = 0.1

    /** 高さの差を崩れとみなすいちばん小さい px（丸めのゆらぎを外す）。 */
    const val HEIGHT_SLACK = 3f

    /** アイコンの枠が `size` より小さくてよい dp（丸めのゆらぎ）。 */
    const val ICON_SLACK_DP = 1.0

    /** 中に子を並べる箱の部品。 */
    private val BOXES = setOf("column", "row", "stack")

    /** 項目を並べる部品（項目は `template` の根）。 */
    private val SHELVES = setOf("list", "grid")

    fun nodes(frames: List<JsonUILayoutRecorder.Frame>): List<Node> = frames.map { frame ->
        val props = frame.props
        val height = props["height"]
        val border = (props["border"] as? JsonValue.Object)?.fields?.get("width")?.numberValue ?: 0.0
        Node(
            location = frame.location,
            itemKeys = frame.itemKeys,
            type = frame.type,
            bounds = frame.bounds,
            visible = frame.visibleBounds,
            alignment = props["alignment"]?.stringValue,
            width = props["width"]?.numberValue,
            height = height?.numberValue,
            widthSpec = props["width"]?.let { it.numberValue?.toString() ?: it.stringValue?.takeIf { spec -> spec == "fill" } },
            sizedHeight = height?.numberValue != null || height?.stringValue == "fill" || props["aspectRatio"] != null,
            painted = (frame.background?.alpha ?: 0) > 0 || props["background"] is JsonValue.Object || border > 0.0,
            iconSize = if (frame.type == "icon") props["size"]?.numberValue else null,
        )
    }

    /**
     * [nodes] に規則を当てた結果（1 件 1 行）。[heights] が false なら高さの不揃いを見ない（いちばん大きい文字。読めることを優先して
     * タイルの文字が折り返すのはふつうなので、真ん中のずれだけを見る）。[density] は 1dp の px（0 ならアイコンの大きさを見ない）。
     */
    fun check(nodes: List<Node>, heights: Boolean = true, density: Float = 0f): List<String> {
        val out = mutableListOf<String>()
        if (density > 0f) {
            for (icon in nodes) {
                val size = icon.iconSize ?: continue
                if (icon.visible.width <= 0f || icon.visible.height <= 0f) continue
                val side = min(icon.bounds.width, icon.bounds.height) / density
                if (side < size - ICON_SLACK_DP) {
                    out += "押し縮められたアイコン: ${icon.describe()} の枠が ${"%.1f".format(Locale.ROOT, icon.bounds.width / density)}x" +
                        "${"%.1f".format(Locale.ROOT, icon.bounds.height / density)}dp で、size $size より小さい（並びの中で場所が足りない）"
                }
            }
        }
        val parentOf = nodes.associateWith { node ->
            nodes.filter { it !== node && it.contains(node) }.maxByOrNull { it.location.length * 1000 + it.itemKeys.size }
        }
        val childrenOf = nodes.groupBy { parentOf[it] }
        for (box in nodes) {
            val width = box.width ?: continue
            val height = box.height ?: continue
            if (box.type !in BOXES || box.alignment != "center" || width > MAX_MARK || height > MAX_MARK || width <= 0.0) continue
            val children = childrenOf[box].orEmpty()
            if (children.isEmpty()) continue
            val content = children.map { it.bounds }.reduce { a, b -> Rect(min(a.left, b.left), min(a.top, b.top), max(a.right, b.right), max(a.bottom, b.bottom)) }
            val density = box.bounds.width / width.toFloat()
            val tolerance = max(MIN_OFF_DP.toFloat() * density, OFF_SHARE.toFloat() * min(box.bounds.width, box.bounds.height))
            val dx = content.center.x - box.bounds.center.x
            val dy = content.center.y - box.bounds.center.y
            if (abs(dx) > tolerance || abs(dy) > tolerance) {
                out += "真ん中のずれ: ${box.describe()} の中身が真ん中から横 ${"%.1f".format(Locale.ROOT, dx / density)}・縦 ${"%.1f".format(Locale.ROOT, dy / density)}dp ずれた" +
                    "（alignment: center の固定の大きさの箱。column の alignment は横、row は縦にしか効かない。両方なら stack）"
            }
        }
        if (!heights) return out
        for ((parent, children) in childrenOf) {
            parent ?: continue
            val candidates = children.filter { it.painted && !it.sizedHeight && it.visible.width > 0f && it.visible.height > 0f }
            val groups: Collection<List<Node>> = when {
                parent.type == "row" -> candidates.filter { it.widthSpec != null }.groupBy { it.type to it.widthSpec }.values
                parent.type in SHELVES -> candidates.filter { it.itemKeys.size > parent.itemKeys.size }
                    .groupBy { it.location to Math.round(it.bounds.top) }.values
                else -> emptyList()
            }
            for (group in groups) {
                if (group.size < 2) continue
                val low = group.minOf { it.bounds.height }
                val high = group.maxOf { it.bounds.height }
                if (high - low > HEIGHT_SLACK) {
                    out += "高さの不揃い: ${parent.describe()} に並べた ${group.first().type} ${group.size} 個の高さが ${low.toInt()}〜${high.toInt()}px" +
                        "（${group.maxBy { it.bounds.height }.describe()} が高い）"
                }
            }
        }
        return out
    }

    /** [other] がこのノードの中のノード（場所がこのノードの下で、項目のキーが同じ並びから始まる）。 */
    private fun Node.contains(other: Node): Boolean =
        other.location.startsWith("$location.") && other.itemKeys.size >= itemKeys.size && other.itemKeys.subList(0, itemKeys.size) == itemKeys

    private fun Node.describe(): String = "$type($location${if (itemKeys.isEmpty()) "" else itemKeys.toString()})"
}
