package io.github.flockstead.sdui.core.component

import io.github.flockstead.sdui.core.SduiIssue
import io.github.flockstead.sdui.core.SduiIssueReporter
import io.github.flockstead.sdui.core.style.SduiStyle

/**
 * `image` の枠のうち、JSON で大きさが決まらない向き（仕様 13 節）。
 *
 * 画像の大きさは JSON だけで決め、読み込んだ画像の大きさ・アプリの画像ローダーの描き方では変えない（読み込みの前後と OS で
 * 大きさが変わらないように）。`width` も `aspectRatio` も無ければ幅を 0、`height` も `aspectRatio` も無ければ高さを 0 にする。
 * 0 にした向きは `invalidProp`（`<props>.width`・`<props>.height`）を報告する。
 */
public data class SduiImageFrame(
    /** 幅を 0 にするか。 */
    val zeroWidth: Boolean,
    /** 高さを 0 にするか。 */
    val zeroHeight: Boolean,
) {
    public companion object {
        /** 評価済みのスタイルから決めます。[location] は `props` の場所。 */
        public fun resolve(style: SduiStyle, location: String, report: SduiIssueReporter?): SduiImageFrame {
            val frame = SduiImageFrame(
                zeroWidth = style.width == null && style.aspectRatio == null,
                zeroHeight = style.height == null && style.aspectRatio == null,
            )
            if (frame.zeroWidth) {
                report?.invoke(SduiIssue(SduiIssue.Code.INVALID_PROP, "$location.width", "an image needs a width or an aspectRatio (its width is 0)"))
            }
            if (frame.zeroHeight) {
                report?.invoke(SduiIssue(SduiIssue.Code.INVALID_PROP, "$location.height", "an image needs a height or an aspectRatio (its height is 0)"))
            }
            return frame
        }
    }
}
