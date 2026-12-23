package io.github.flockstead.jsonui.example

import com.github.takahirom.roborazzi.RoborazziOptions

/**
 * スクショを期待画像と比べるときに許す差（iOS の `ScreenshotFile` と同じ考え方）。
 *
 * - 画素ごとの色の差は Roborazzi の既定（`SimpleImageComparator(maxDistance = 0.007)`。1 チャンネルあたり 2 ほど）の中なら同じ画素とみなす。
 * - そのうえで、違う画素が [ALLOWED_PIXELS] 個までなら同じ画像とみなす（文字の縁の数画素のゆらぎ）。画像は 540 × 1200 の
 *   約 65 万画素で、文字や部品が 1 画素ずれる・色が変わると数百画素以上が変わるので、本当の変化はこれを大きく超える。
 *
 * 比べるとき（`verifyRoborazziDebug`）だけでなく、撮り直すとき（`compareRoborazziDebug recordRoborazziDebug`）にも同じ物差しを使う。
 * 許す差の中なら Roborazzi は期待画像を書き換えないので、ゆらぎだけで関係の無い画像が差分に出ない。
 */
object ScreenshotTolerance {
    /** 同じとみなす、違う画素の数。 */
    const val ALLOWED_PIXELS: Int = 16

    /** 違う画素が [differingPixels] 個のとき、同じ画像とみなすか。 */
    fun accepts(differingPixels: Int): Boolean = differingPixels in 0..ALLOWED_PIXELS

    /**
     * 撮る・比べるときの Roborazzi の指定。呼ぶたびに作る（Roborazzi の既定と同じ）。作るときに Robolectric の中の設定を読むので、
     * 初期化で作ると、Robolectric の外のテスト（[accepts] だけを確かめる）が落ちる。
     */
    val options: RoborazziOptions
        get() = RoborazziOptions(
            compareOptions = RoborazziOptions.CompareOptions(resultValidator = { accepts(it.pixelDifferences) }),
        )
}
