package io.github.flockstead.jsonui.example

import androidx.compose.ui.test.junit4.createComposeRule
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.ParameterizedRobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * 見本のアプリの全画面を、端末で選べるいちばん大きい文字（フォントの倍率 2.0。Android 14 からの上限。大きい字ほど拡大を抑える
 * 非線形の拡大を、端末と同じく構成の fontScale から掛ける）で描き、
 * 報告が出ないことと、英数字の語が行の途中で切れていないこと（幅が足りず部品が潰れた崩れ。[WordBreakCheck]）、
 * 配置の検査（重なり・はみ出し・文字の切れ。[LayoutCheck]、#1075）を確かめる（#881 の 5）。
 *
 * 絵は撮らない（倍率 2.0 の絵を期待画像にしても、崩れた絵がそのまま緑になるだけなので、文字の折り返しの位置で見る）。
 */
@RunWith(ParameterizedRobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], qualifiers = SCREEN, fontScale = MAX_FONT)
class SampleLargeFontTest(private val case: SampleCase) {
    @get:Rule
    val rule = createComposeRule()

    @Test
    fun screen() {
        // 高さの不揃いは見ない（読めることを優先して、タイルの文字が折り返すのはふつう）。
        capture(rule, case, screenshot = false, heights = false)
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

/** 端末で選べるいちばん大きい文字の倍率（Android 14 の非線形の拡大の上限）。 */
private const val MAX_FONT = 2.0f
