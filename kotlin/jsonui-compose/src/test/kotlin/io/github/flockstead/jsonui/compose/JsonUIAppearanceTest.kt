package io.github.flockstead.jsonui.compose

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import io.github.flockstead.jsonui.core.style.JsonUIAppearance
import io.github.flockstead.jsonui.core.style.JsonUIColor
import io.github.flockstead.jsonui.core.style.JsonUITheme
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
class JsonUIAppearanceTest {
    @get:Rule
    val rule = createComposeRule()

    private fun observe(appearance: JsonUIAppearance?): Boolean? {
        var dark: Boolean? = null
        rule.setContent { JsonUIFixedAppearance(appearance) { dark = isSystemInDarkTheme() } }
        rule.waitForIdle()
        return dark
    }

    @Test
    @Config(qualifiers = "night")
    fun lightIsFixedOnADarkDevice() {
        assertEquals(false, observe(JsonUIAppearance.LIGHT))
    }

    @Test
    @Config(qualifiers = "notnight")
    fun darkIsFixedOnALightDevice() {
        assertEquals(true, observe(JsonUIAppearance.DARK))
    }

    @Test
    @Config(qualifiers = "night")
    fun systemFollowsTheDevice() {
        assertEquals(true, observe(JsonUIAppearance.SYSTEM))
    }

    /** ダークのときだけある色（コードで作ったテーマの `darkColors`）で、レンダラが固定した見た目の色で解釈することを見る。 */
    private fun tokenIssues(appearance: JsonUIAppearance): List<String> {
        val theme = JsonUITheme(darkColors = mapOf("fg" to JsonUIColor(255, 255, 255)), appearance = appearance)
        val document = JsonUIDocument.parse("""{"body": {"type": "text", "props": {"text": "x", "color": "@color/fg"}}}""")
        val issues = mutableListOf<String>()
        rule.setContent {
            JsonUIConfiguration(theme = theme, issueReporter = { issues += it.key }) { JsonUIView(document) }
        }
        rule.onNodeWithText("x").assertExists()
        rule.waitForIdle()
        return issues
    }

    @Test
    @Config(qualifiers = "notnight")
    fun aDarkThemeResolvesDarkColorsOnALightDevice() {
        assertEquals(emptyList<String>(), tokenIssues(JsonUIAppearance.DARK))
    }

    @Test
    @Config(qualifiers = "night")
    fun aLightThemeDoesNotUseDarkColorsOnADarkDevice() {
        assertEquals(listOf("invalidProp@body.props.color"), tokenIssues(JsonUIAppearance.LIGHT).distinct())
    }
}
