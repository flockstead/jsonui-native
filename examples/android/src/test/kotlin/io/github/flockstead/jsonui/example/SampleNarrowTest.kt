package io.github.flockstead.jsonui.example

import androidx.compose.ui.test.junit4.createComposeRule
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.ParameterizedRobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * 見本のアプリの全画面を、狭い画面（幅 320dp。小さい端末）の標準の文字の大きさで描き、
 * 報告が出ないことと、配置の検査（重なり・はみ出し・文字の切れ。[LayoutCheck]）・語の途中の折り返し（[WordBreakCheck]）・
 * 揃え（[AlignCheck]）・色の検査を確かめる（#1240。テストの地図の穴 6「端末の幅が 1 つ」）。
 *
 * 絵も描画の記録も撮らない（幅 360dp の記録と同じ JSON の比べで足りる。ここは狭い幅でだけ出る崩れを数値で見る）。
 */
@RunWith(ParameterizedRobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], qualifiers = NARROW_SCREEN)
class SampleNarrowTest(private val case: SampleCase) {
    @get:Rule
    val rule = createComposeRule()

    @Test
    fun screen() {
        capture(rule, case, screenshot = false)
    }

    companion object {
        @JvmStatic
        @ParameterizedRobolectricTestRunner.Parameters(name = "{0}")
        fun cases(): List<Array<Any>> =
            SampleScreens.apps.flatMap { app ->
                SampleScreens.screens(app).map { arrayOf<Any>(SampleCase(app, it, 1f, night = false)) }
            }
    }
}

/** 狭い画面（幅 320dp・高さ 640dp）。 */
private const val NARROW_SCREEN = "w320dp-h640dp-port-hdpi"
