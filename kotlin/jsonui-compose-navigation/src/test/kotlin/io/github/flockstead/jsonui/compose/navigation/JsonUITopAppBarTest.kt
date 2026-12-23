package io.github.flockstead.jsonui.compose.navigation

import androidx.compose.foundation.layout.Column
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import io.github.flockstead.jsonui.compose.JsonUIView
import io.github.flockstead.jsonui.compose.LocalJsonUINavigationBarState
import io.github.flockstead.jsonui.compose.rememberJsonUINavigationBarState
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** 画面ドキュメントの `navigation`（仕様 1.4 節）を Material 3 の TopAppBar で描く。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "en")
class JsonUITopAppBarTest {
    @get:Rule
    val rule = createComposeRule()

    private fun show(json: String, icon: JsonUINavigationIcon = JsonUINavigationIcon.BACK, onIcon: () -> Unit = {}, fallback: String? = null) {
        val document = JsonUIDocument.parse(json)
        rule.setContent {
            val state = rememberJsonUINavigationBarState()
            Column {
                JsonUITopAppBar(state, navigationIcon = icon, onNavigationIcon = onIcon, fallbackTitle = fallback)
                CompositionLocalProvider(LocalJsonUINavigationBarState provides state) { JsonUIView(document) }
            }
        }
    }

    /** タイトルと右側のボタン。ボタンを押すと画面の state が変わり、タイトルも描き直す。← は押すとアプリに知らせる。 */
    @Test
    fun drawsTitleAndActions() {
        var backs = 0
        show(
            """
            {"state": {"n": 0},
             "navigation": {"title": "カート（${'$'}{state.n}）", "actions": [{"id": "add", "label": "追加 ➕", "onTap": {"type": "setState", "path": "n", "value": "${'$'}{state.n + 1}"}}]},
             "body": {"type": "text", "props": {"text": "n=${'$'}{state.n}"}}}
            """.trimIndent(),
            onIcon = { backs += 1 },
        )
        rule.onNodeWithText("カート（0）").assertExists()
        rule.onNodeWithText("追加 ➕").performClick()
        rule.onNodeWithText("カート（1）").assertExists()
        rule.onNodeWithText("n=1").assertExists()
        rule.onNodeWithContentDescription("Back").performClick()
        rule.runOnIdle { assertEquals(1, backs) }
    }

    /** `bar: hidden` は何も描かない。 */
    @Test
    fun hiddenBarDrawsNothing() {
        show("""{"navigation": {"title": "見えない", "bar": "hidden"}, "body": {"type": "text", "props": {"text": "本文"}}}""")
        rule.onNodeWithText("本文").assertExists()
        rule.onNodeWithText("見えない").assertDoesNotExist()
        rule.onNodeWithContentDescription("Back").assertDoesNotExist()
    }

    /** `back: hidden` は ← を出さない。× はモーダルの最初の画面で出す。 */
    @Test
    fun backHiddenAndClose() {
        show("""{"navigation": {"title": "t", "back": "hidden"}, "body": {"type": "column"}}""", icon = JsonUINavigationIcon.CLOSE)
        rule.onNodeWithText("t").assertExists()
        rule.onNodeWithContentDescription("Close").assertDoesNotExist()
    }

    /** 日本語の端末では、読み上げの名前が日本語。 */
    @Test
    @Config(qualifiers = "ja")
    fun japaneseDescriptions() {
        show("""{"navigation": {"title": "t"}, "body": {"type": "column"}}""")
        rule.onNodeWithContentDescription("戻る").assertExists()
    }

    @Test
    fun closeIcon() {
        show("""{"navigation": {"title": "t"}, "body": {"type": "column"}}""", icon = JsonUINavigationIcon.CLOSE)
        rule.onNodeWithContentDescription("Close").assertExists()
    }

    /** `navigation` の無い画面は、アプリが渡したタイトルを出す。`title` が無い画面は出さない。 */
    @Test
    fun fallbackTitleOnlyWithoutNavigation() {
        show("""{"body": {"type": "column"}}""", fallback = "画面名")
        rule.onNodeWithText("画面名").assertExists()
    }

    @Test
    fun noFallbackWhenNavigationHasNoTitle() {
        show("""{"navigation": {}, "body": {"type": "column"}}""", fallback = "画面名")
        rule.onNodeWithText("画面名").assertDoesNotExist()
    }

    /** 背景は、渡した色 → 骨格の `navigationBar`（[JsonUITabHost] が渡す）→ テーマの背景の順で決める。 */
    @Test
    fun containerColorOrder() {
        val given = Color.Red
        val app = Color.Green
        val theme = Color.Blue
        assertEquals(given, topAppBarContainer(given, app, theme))
        assertEquals(app, topAppBarContainer(Color.Unspecified, app, theme))
        assertEquals(theme, topAppBarContainer(Color.Unspecified, Color.Unspecified, theme))
    }
}
