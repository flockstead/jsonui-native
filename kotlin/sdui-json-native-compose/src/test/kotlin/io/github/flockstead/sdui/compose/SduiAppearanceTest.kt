package io.github.flockstead.sdui.compose

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import io.github.flockstead.sdui.core.document.SduiDocument
import io.github.flockstead.sdui.core.style.SduiAppearance
import io.github.flockstead.sdui.core.style.SduiColor
import io.github.flockstead.sdui.core.style.SduiTheme
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * テーマの `appearance`（仕様 15.3 節）。固定した見た目が中の [isSystemInDarkTheme] に効くことと、`@color/…` を
 * その見た目の色で解釈すること（色の選び方そのものはコアの表 `theme/theme.json` の `resolve` で確かめる）。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class SduiAppearanceTest {
    @get:Rule
    val rule = createComposeRule()

    private fun observe(appearance: SduiAppearance?): Boolean? {
        var dark: Boolean? = null
        rule.setContent { SduiFixedAppearance(appearance) { dark = isSystemInDarkTheme() } }
        rule.waitForIdle()
        return dark
    }

    @Test
    @Config(qualifiers = "night")
    fun lightIsFixedOnADarkDevice() {
        assertEquals(false, observe(SduiAppearance.LIGHT))
    }

    @Test
    @Config(qualifiers = "notnight")
    fun darkIsFixedOnALightDevice() {
        assertEquals(true, observe(SduiAppearance.DARK))
    }

    @Test
    @Config(qualifiers = "night")
    fun systemFollowsTheDevice() {
        assertEquals(true, observe(SduiAppearance.SYSTEM))
    }

    /** ダークのときだけある色（コードで作ったテーマの `darkColors`）で、レンダラが固定した見た目の色で解釈することを見る。 */
    private fun tokenIssues(appearance: SduiAppearance): List<String> {
        val theme = SduiTheme(darkColors = mapOf("fg" to SduiColor(255, 255, 255)), appearance = appearance)
        val document = SduiDocument.parse("""{"body": {"type": "text", "props": {"text": "x", "color": "@color/fg"}}}""")
        val issues = mutableListOf<String>()
        rule.setContent {
            SduiConfiguration(theme = theme, issueReporter = { issues += it.key }) { SduiView(document) }
        }
        rule.onNodeWithText("x").assertExists()
        rule.waitForIdle()
        return issues
    }

    @Test
    @Config(qualifiers = "notnight")
    fun aDarkThemeResolvesDarkColorsOnALightDevice() {
        assertEquals(emptyList<String>(), tokenIssues(SduiAppearance.DARK))
    }

    @Test
    @Config(qualifiers = "night")
    fun aLightThemeDoesNotUseDarkColorsOnADarkDevice() {
        assertEquals(listOf("invalidProp@body.props.color"), tokenIssues(SduiAppearance.LIGHT).distinct())
    }
}
