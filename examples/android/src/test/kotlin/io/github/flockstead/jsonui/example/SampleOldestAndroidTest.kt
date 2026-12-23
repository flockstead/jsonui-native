package io.github.flockstead.jsonui.example

import androidx.compose.ui.test.junit4.createComposeRule
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.ParameterizedRobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * 部品カタログの全画面を、支えるいちばん古い Android（minSdk 24、Android 7.0）で描き、落ちないことと報告が出ないことを確かめる（#1768）。
 * ほかのテストは API 34 で回るので、新しい Android にしか無い API を分岐なしで呼んでも赤くならない。
 *
 * Robolectric の本物の描画（`GraphicsMode.NATIVE`）は API 26 からで、絵も文字の幅も本物でないので、配置や色の検査はしない。
 */
@RunWith(ParameterizedRobolectricTestRunner::class)
@Config(sdk = [24], qualifiers = SCREEN)
class SampleOldestAndroidTest(private val case: SampleCase) {
    @get:Rule
    val rule = createComposeRule()

    @Test
    fun screen() {
        capture(rule, case, drawOnly = true)
    }

    companion object {
        @JvmStatic
        @ParameterizedRobolectricTestRunner.Parameters(name = "{0}")
        fun cases(): List<Array<Any>> = SampleScreens.screens("catalog").map { arrayOf<Any>(SampleCase("catalog", it, 1f, night = false)) }
    }
}
