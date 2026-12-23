package io.github.flockstead.jsonui.example

import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.junit4.ComposeContentTestRule
import androidx.compose.ui.text.TextLayoutResult
import io.github.flockstead.jsonui.compose.JsonUILayoutRecorder

/**
 * 見本の画面の配置の検査（#1075）。スクショの絵に頼らず、描いた後のノードの枠（[JsonUILayoutRecorder]）と文字の配置で崩れを見つける。
 *
 * - 重なり：`text` どうしの枠が重なる（#763 の順位と NEW の札）。重ねて見せる部品（swipeCards・pager）の中どうし、
 *   パネルの中と外、スクロールする中身とその上に重ねた固定の物（浮いたボタンなど）は見ない。
 * - はみ出し：ノードの枠が親の枠の外へ出る（#714・#725 のジェスチャのバーの下、#488 の swipeCards の下の行）。
 *   スクロールする部品（scroll・list・grid・pager・swipeCards・marquee）の中は、見えている所の外へ出るのがふつうなので見ない。
 * - 切れ：JSON に `maxLines` を書いていない文字が … で切れた（カフェのホームの「設…」）。picker・datePicker が
 *   中に描く文字（選んだ項目・日付）は、切れたらいつも崩れ（カタログの日付の「12月10日(…」。
 *   #714 の「クレジッ…」は iOS だけで起きた）。それ以外の JSON の外の文字（Material のバーなど）は見ない。
 *
 * 判定は [check] の純粋な関数（[LayoutCheckTest]）。
 */
internal object LayoutCheck {
    /** 1 つの文字の配置（意味の木の文字）。 */
    data class TextLine(val text: String, val bounds: Rect, val ellipsized: Boolean)

    /** 1 つのノードの配置（[JsonUILayoutRecorder.Frame] の判定に使う所だけ）。 */
    data class Box(
        val location: String,
        val itemKeys: List<String>,
        val type: String,
        val bounds: Rect,
        val visible: Rect,
        val maxLines: Int?,
        val text: String? = null,
    )

    /** 枠の差・重なりを崩れとみなすいちばん小さい px（文字の縁・丸めのゆらぎを外す）。 */
    private const val SLACK = 1.5f

    /** 中身が見えている所の外へ出るのがふつうの部品（スクロール・めくる・流れる）。 */
    private val SCROLLING = setOf("scroll", "list", "grid", "pager", "swipeCards", "marquee")

    /** 中の物を重ねて見せる部品（中どうしの重なりを見ない）。 */
    private val LAYERED = setOf("pager", "swipeCards")

    /**
     * 中に文字を描く部品（選んだ項目・日付・升目の日と値段。JSON の text ではないので持ち主の照らし合わせができない）。
     */
    private val INNER_TEXT = setOf("picker", "datePicker", "calendar")

    /** 画面の上に別の窓で重ねて出す部品（中と外の重なりを見ない。枠を記録しない）。 */
    private val OVERLAYS = setOf("panel")

    fun boxes(recorder: JsonUILayoutRecorder?): List<Box> =
        recorder?.frames.orEmpty().map { Box(it.location, it.itemKeys, it.type, it.bounds, it.visibleBounds, it.maxLines, it.text) }

    /** 画面に描いた文字（意味の木の、文字の配置を返すノード）。 */
    fun lines(rule: ComposeContentTestRule): List<TextLine> =
        rule.onAllNodes(SemanticsMatcher.keyIsDefined(SemanticsActions.GetTextLayoutResult), useUnmergedTree = true)
            .fetchSemanticsNodes(atLeastOneRootRequired = false)
            .mapNotNull { node ->
                val results = mutableListOf<TextLayoutResult>()
                node.config.getOrNull(SemanticsActions.GetTextLayoutResult)?.action?.invoke(results)
                val layout = results.firstOrNull() ?: return@mapNotNull null
                val last = layout.lineCount - 1
                TextLine(layout.layoutInput.text.text, node.boundsInRoot, last >= 0 && layout.isLineEllipsized(last))
            }

    /** [inner] が丸ごと入る（縁のゆらぎ [SLACK] は許す）。 */
    private fun Rect.encloses(inner: Rect): Boolean =
        inner.left >= left - SLACK && inner.top >= top - SLACK && inner.right <= right + SLACK && inner.bottom <= bottom + SLACK

    /** [boxes]（ノードの枠）と [lines]（文字）に規則を当てた結果（1 件 1 行）。 */
    fun check(boxes: List<Box>, lines: List<TextLine>): List<String> {
        val out = mutableListOf<String>()
        val ancestorsOf = boxes.associateWith { box -> boxes.filter { it !== box && it.contains(box) }.sortedBy { it.location.length } }
        for (box in boxes) {
            if (box.type in OVERLAYS) continue
            val ancestors = ancestorsOf.getValue(box)
            val parent = ancestors.lastOrNull() ?: continue
            // パネルの中身は別の窓に描く（パネルの枠は無い）。
            if (ancestors.any { it.type in SCROLLING } || parent.type in OVERLAYS) continue
            val beyond = listOf(
                parent.bounds.left - box.bounds.left,
                parent.bounds.top - box.bounds.top,
                box.bounds.right - parent.bounds.right,
                box.bounds.bottom - parent.bounds.bottom,
            ).max()
            if (beyond > SLACK) out += "はみ出し: ${box.describe()} が親 ${parent.describe()} の外へ ${beyond.toInt()}px"
        }
        val texts = boxes.filter { it.type == "text" }
        for ((i, a) in texts.withIndex()) {
            for (b in texts.drop(i + 1)) {
                if (a.contains(b) || b.contains(a)) continue
                if (ancestorsOf.getValue(a).any { it.type in LAYERED && it.contains(b) }) continue
                if (ancestorsOf.getValue(a).any { it.type in OVERLAYS } != ancestorsOf.getValue(b).any { it.type in OVERLAYS }) continue
                // スクロールする中身が、その上に重ねた固定の物（浮いたボタンなど）の下を通るのはふつう。
                if (ancestorsOf.getValue(a).any { it.type in SCROLLING } != ancestorsOf.getValue(b).any { it.type in SCROLLING }) continue
                val overlap = a.visible.intersect(b.visible)
                if (overlap.width > SLACK && overlap.height > SLACK) out += "重なり: ${a.describe()} と ${b.describe()}"
            }
        }
        for (line in lines) {
            // 文字の持ち主は、同じ文字を書いたノードのうち、文字の枠を丸ごと含むもの（ほかの画面・JSON の外の文字は持ち主が無い）。
            // 真ん中を含むだけでは、下のタブのバーの「お気に入り」（JSON の外の文字。大きい文字で切れる）が、バーの下を通る同じ文字の
            // 行の持ち物になってしまう（マイページの「お気に入り」の行）。
            val owner = boxes.filter { it.text == line.text && it.bounds.encloses(line.bounds) }
                .minByOrNull { it.bounds.width * it.bounds.height }
            val label = line.text.replace("\n", " ").take(30)
            if (!line.ellipsized) continue
            if (owner != null) {
                if (owner.maxLines == null) out += "切れ(…): 「$label」（${owner.describe()}、maxLines を書いていない）"
                continue
            }
            // 部品が中に描く文字（選んだ項目・日付）は JSON から行数を決められないので、切れたらいつも崩れ（#714 の「クレジッ…」）。
            val inner = boxes.filter { it.type in INNER_TEXT && line.bounds.center.let { c -> c.x in it.bounds.left..it.bounds.right && c.y in it.bounds.top..it.bounds.bottom } }
                .minByOrNull { it.bounds.width * it.bounds.height }
            if (inner != null) out += "切れ(…): 「$label」（${inner.describe()} の中の文字）"
        }
        return out
    }

    /** [other] がこのノードの中のノード（場所がこのノードの下で、項目のキーが同じ並びから始まる）。 */
    private fun Box.contains(other: Box): Boolean =
        other.location.startsWith("$location.") && other.itemKeys.size >= itemKeys.size && other.itemKeys.subList(0, itemKeys.size) == itemKeys

    private fun Box.describe(): String = "$type($location${if (itemKeys.isEmpty()) "" else itemKeys.toString()})"
}
