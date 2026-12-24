package io.github.flockstead.sdui.compose.navigation

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import io.github.flockstead.sdui.compose.LocalSduiNavigationBarState
import io.github.flockstead.sdui.compose.SduiConfiguration
import io.github.flockstead.sdui.compose.SduiImageProvider
import io.github.flockstead.sdui.compose.SduiView
import io.github.flockstead.sdui.compose.rememberSduiNavigationBarState
import io.github.flockstead.sdui.core.component.SduiComponent
import io.github.flockstead.sdui.core.component.SduiContentMode
import io.github.flockstead.sdui.core.document.SduiDocument
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** 画面ドキュメントの `navigation`（仕様 1.4 節）を Material 3 の TopAppBar で描く。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "en")
class SduiTopAppBarTest {
    @get:Rule
    val rule = createComposeRule()

    private fun show(json: String, icon: SduiNavigationIcon = SduiNavigationIcon.BACK, onIcon: () -> Unit = {}, fallback: String? = null, images: SduiImageProvider? = null) {
        val document = SduiDocument.parse(json)
        rule.setContent {
            val state = rememberSduiNavigationBarState()
            Column {
                // 画像ローダーは画面だけに渡す（バーは外に描いても、画面のローダーを使う）。
                SduiTopAppBar(state, navigationIcon = icon, onNavigationIcon = onIcon, fallbackTitle = fallback)
                SduiConfiguration(imageProvider = images) {
                    CompositionLocalProvider(LocalSduiNavigationBarState provides state) { SduiView(document) }
                }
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

    /** 左のボタンは ← の後ろに並び、押すとその場所の onTap を実行する。右のボタンはそのまま。 */
    @Test
    fun leadingActionsFollowTheBackButton() {
        show(
            """
            {"state": {"n": 0},
             "navigation": {"title": "n=${'$'}{state.n}",
                            "leadingActions": [{"id": "menu", "label": "メニュー", "icon": "menu", "onTap": {"type": "setState", "path": "n", "value": 5}}, {"id": "b", "label": "文字"}],
                            "actions": [{"id": "cart", "label": "カート", "icon": "cart"}]},
             "body": {"type": "column"}}
            """.trimIndent(),
        )
        fun left(node: SemanticsNodeInteraction) = node.fetchSemanticsNode().boundsInRoot.left
        val order = listOf(
            left(rule.onNodeWithContentDescription("Back")), left(rule.onNodeWithContentDescription("メニュー")), left(rule.onNodeWithText("文字")),
            left(rule.onNodeWithText("n=0")), left(rule.onNodeWithContentDescription("カート")),
        )
        assertEquals(order.sorted(), order)
        assertEquals(order.size, order.toSet().size)
        rule.onNodeWithContentDescription("メニュー").performClick()
        rule.onNodeWithText("n=5").assertExists()
    }

    /** 題の画像: 高さ 32dp・幅は比で決め、真ん中に出す。読み上げは title で、題の文字は出さない。バーの高さは変えない。 */
    @Test
    fun titleImageIsCenteredInTheBar() {
        var given: SduiComponent.Image? = null
        show(
            """{"navigation": {"title": "みどり書店", "titleImage": {"url": "https://cdn.example.com/logo.png", "aspectRatio": 4}}, "body": {"type": "column"}}""",
            images = { image ->
                given = image
                Box(Modifier.fillMaxSize())
            },
        )
        val node = rule.onNodeWithContentDescription("みどり書店").fetchSemanticsNode()
        with(rule.density) {
            assertEquals(128f, node.boundsInRoot.width.toDp().value, 1f)
            assertEquals(32f, node.boundsInRoot.height.toDp().value, 1f)
            // 上の真ん中（標準の高さ 64dp のバーの中）。
            assertEquals(32f, node.boundsInRoot.center.y.toDp().value, 1f)
        }
        assertEquals(rule.onRoot().fetchSemanticsNode().boundsInRoot.center.x, node.boundsInRoot.center.x, 2f)
        rule.onNodeWithText("みどり書店").assertDoesNotExist()
        assertEquals(SduiComponent.Image("https://cdn.example.com/logo.png", SduiContentMode.FIT, "みどり書店"), given)
    }

    /** とても横長の画像は、比を保って縮める（左右のボタンに重ならない）。 */
    @Test
    fun wideTitleImageShrinks() {
        show(
            """{"navigation": {"title": "t", "titleImage": {"url": "https://cdn.example.com/w.png", "aspectRatio": 40}, "actions": [{"id": "a", "label": "カート", "icon": "cart"}]}, "body": {"type": "column"}}""",
            images = { Box(Modifier.fillMaxSize()) },
        )
        val image = rule.onNodeWithContentDescription("t").fetchSemanticsNode().boundsInRoot
        assertEquals(40f, image.width / image.height, 3f)
        assertTrue(image.right <= rule.onNodeWithContentDescription("カート").fetchSemanticsNode().boundsInRoot.left + 1f)
    }

    /** 極端な比でも落ちず、左右のボタンに重ならない（枠の大きさは `image` の比の枠と同じ決め方）。 */
    @Test
    fun extremeTitleImageRatiosDoNotCrash() {
        val ratio = mutableStateOf("1e-50")
        rule.setContent {
            val document = SduiDocument.parse(
                """{"navigation": {"title": "t", "titleImage": {"url": "https://cdn.example.com/w.png", "aspectRatio": ${ratio.value}}, "actions": [{"id": "a", "label": "カート", "icon": "cart"}]}, "body": {"type": "column"}}""",
            )
            val state = rememberSduiNavigationBarState()
            Column {
                SduiTopAppBar(state, navigationIcon = SduiNavigationIcon.BACK, onNavigationIcon = {})
                SduiConfiguration(imageProvider = { Box(Modifier.fillMaxSize()) }) {
                    CompositionLocalProvider(LocalSduiNavigationBarState provides state) { key(ratio.value) { SduiView(document) } }
                }
            }
        }
        for (value in listOf("1e-50", "0.0001", "1000", "1e300")) {
            ratio.value = value
            rule.waitForIdle()
            rule.onNodeWithContentDescription("t").assertExists()
            val image = rule.onNodeWithContentDescription("t").fetchSemanticsNode().boundsInRoot
            if (image.width == 0f) continue
            assertTrue(value, image.right <= rule.onNodeWithContentDescription("カート").fetchSemanticsNode().boundsInRoot.left + 1f)
            assertTrue(value, image.left >= rule.onNodeWithContentDescription("Back").fetchSemanticsNode().boundsInRoot.right - 1f)
        }
    }

    /** 画像ローダーが無い・url が null なら、題の文字を出す（`titleImage` のある画面は、文字になっても真ん中）。 */
    @Test
    fun titleTextWithoutAnImage() {
        show(
            """{"state": {"logo": null}, "navigation": {"title": "題", "titleImage": {"url": "${'$'}{state.logo}", "aspectRatio": 4}}, "body": {"type": "column"}}""",
            images = { Box(Modifier.fillMaxSize()) },
        )
        val title = rule.onNodeWithText("題").fetchSemanticsNode().boundsInRoot
        assertEquals(rule.onRoot().fetchSemanticsNode().boundsInRoot.center.x, title.center.x, 2f)
    }

    @Test
    fun titleTextWithoutAProvider() {
        show("""{"navigation": {"title": "題", "titleImage": {"url": "https://cdn.example.com/logo.png", "aspectRatio": 4}}, "body": {"type": "column"}}""")
        rule.onNodeWithText("題").assertExists()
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
        show("""{"navigation": {"title": "t", "back": "hidden"}, "body": {"type": "column"}}""", icon = SduiNavigationIcon.CLOSE)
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
        show("""{"navigation": {"title": "t"}, "body": {"type": "column"}}""", icon = SduiNavigationIcon.CLOSE)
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

    /** 背景は、渡した色 → 骨格の `navigationBar`（[SduiTabHost] が渡す）→ テーマの背景の順で決める。 */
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
