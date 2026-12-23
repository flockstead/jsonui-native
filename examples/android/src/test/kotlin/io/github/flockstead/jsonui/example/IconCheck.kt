package io.github.flockstead.jsonui.example

import androidx.compose.ui.geometry.Rect
import io.github.flockstead.jsonui.compose.JsonUILayoutRecorder
import kotlin.math.max
import kotlin.math.min

/**
 * アイコンが地に溶けていないかの検査（#1179。#1107 の色の規則の続き）。期待画像と比べずに、描いた絵の上で規則として確かめる。
 *
 * アイコン（`type: "icon"`）の枠の中の画素のうち、枠のすぐ外の輪でいちばん多い色（地）と見分けられる画素
 * （[ContrastCheck.distinguishable]）が [MIN_VISIBLE_SHARE] に満たなければ、字形が地に溶けたとする（アイコンの色を地と同じ・
 * 近い色にした、ダークで色が地に寄った、など）。字形は枠のふつう 1〜5 割を塗り、点 3 つ・細い矢印のような字形は 2〜3% しか
 * 塗らないので、塗りの箱（[FillCheck]）よりずっと低い割合で見る（溶けたアイコンはほぼ 0%）。
 * 地の決め方・輪の取り方は [FillCheck.visibleShare] と同じ。
 *
 * 見ないもの：画像・動画・地図の上のアイコン（テストでは本当の地が描かれない）、見えている所が [ContrastCheck.MIN_AREA_PX] に
 * 満たないもの、パネルを開いた画面（[ContrastCheck.capture] が撮らない）、親に切られた・押し縮められたもの（見えている所が枠より
 * 小さい、縦横が 1 割より食い違う。字形が枠の外に出て描かれないので色を問えない。置き方の崩れは配置の検査の役目）。
 *
 * 判定は [check] の純粋な関数（[IconCheckTest]）。
 */
internal object IconCheck {
    /** アイコンの枠の中で、地と見分けられる画素が占めるべきいちばん小さい割合。 */
    const val MIN_VISIBLE_SHARE = 0.01

    /** 枠の縦横の食い違いの許し（短い辺 ÷ 長い辺の下限）。これより細長いアイコンは押し縮められたとして見ない。 */
    const val MIN_ASPECT = 0.9

    /** 1 つのアイコン。[visible] は窓 0 の px の見えている所。 */
    data class Icon(val label: String, val visible: Rect)

    /** [frames]（[JsonUILayoutRecorder.frames]）のアイコン（[unpainted] の上のものを外す）。 */
    fun icons(frames: List<JsonUILayoutRecorder.Frame>, unpainted: List<Rect>): List<Icon> =
        frames.filter { frame ->
            frame.type == "icon" &&
                frame.visibleBounds.width > 0f && frame.visibleBounds.height > 0f &&
                whole(frame.bounds, frame.visibleBounds) &&
                unpainted.none { it.contains(frame.visibleBounds.center) }
        }.map { Icon("icon ${it.id?.let { id -> "#$id" } ?: it.location}", it.visibleBounds) }

    /** [visible] が [bounds] の全部（端の 1px のずれは許す）で、縦横がほぼそろっているか。 */
    private fun whole(bounds: Rect, visible: Rect): Boolean =
        visible.width >= bounds.width - 1f && visible.height >= bounds.height - 1f &&
            min(bounds.width, bounds.height) >= MIN_ASPECT * max(bounds.width, bounds.height)

    /** [icons] を窓 0 の絵 [image] の上で確かめた結果（1 件 1 行）。絵が無ければ何も見ない。 */
    fun check(icons: List<Icon>, image: ContrastCheck.Pixels?): List<String> {
        image ?: return emptyList()
        return icons.mapNotNull { icon ->
            val share = FillCheck.visibleShare(image, icon.visible) ?: return@mapNotNull null
            if (share.visible >= MIN_VISIBLE_SHARE) return@mapNotNull null
            "地に溶けたアイコン: ${icon.label}（地 ${"#%06X".format(share.background and 0xFFFFFF)}、見分けられる画素 ${"%.0f".format(share.visible * 100)}%）"
        }
    }
}
