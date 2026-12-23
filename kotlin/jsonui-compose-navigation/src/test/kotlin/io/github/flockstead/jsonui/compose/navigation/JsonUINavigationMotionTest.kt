package io.github.flockstead.jsonui.compose.navigation

import androidx.compose.runtime.remember
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import io.github.flockstead.jsonui.compose.JsonUIView
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * `navigate` の `transition`（仕様 1.3 節）の動き。時計を止めて、開く・JSON の `back` で戻る途中のコマを見る。
 * `none` は次のコマで入れ替わり、`fade` は 0.22 秒で薄れて入れ替わり（横へ動かない）、`standard` の push は Navigation 3 の
 * 標準（0.7 秒で薄れて入れ替わる）。モーダルを中で積んだ画面ごと閉じると、モーダルの始まりの動き（iOS と同じコアの movingEntry）。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "en")
class JsonUINavigationMotionTest {
    @get:Rule
    val rule = createComposeRule()

    /** route ごとの画面。本文の左端は画面の左端（余白なし）なので、横へ動いていれば左端が 0 からずれる。 */
    private fun document(route: String): JsonUIDocument = JsonUIDocument.parse(
        """
        {"navigation": {"title": "画面 $route"},
         "body": {"type": "column", "props": {"width": "fill"}, "children": [
           {"type": "text", "props": {"text": "本文 $route"}},
           {"type": "button", "props": {"title": "open $route none"}, "onTap": {"type": "navigate", "route": "none", "transition": "none"}},
           {"type": "button", "props": {"title": "open $route fade"}, "onTap": {"type": "navigate", "route": "fade", "transition": "fade"}},
           {"type": "button", "props": {"title": "open $route standard"}, "onTap": {"type": "navigate", "route": "standard"}},
           {"type": "button", "props": {"title": "open $route modal fade"}, "onTap": {"type": "navigate", "route": "mfade", "presentation": "modal", "transition": "fade"}},
           {"type": "button", "props": {"title": "back $route"}, "onTap": {"type": "back"}}
         ]}}
        """.trimIndent(),
    )

    private fun left(text: String): Float = rule.onNodeWithText(text).fetchSemanticsNode().boundsInRoot.left

    /**
     * ボタンを押し、[shown] の文字が出るまで 1 コマずつ進める（時計は止めたまま。押したときの列は main の列で走る）。
     * 上限のコマ数で出なければ落とす。
     */
    private fun tap(title: String, shown: String) {
        rule.onNodeWithText(title).performClick()
        framesUntilShown(shown)
    }

    /** [shown] の文字が出るまで 1 コマずつ進める。上限のコマ数で出なければ落とす。 */
    private fun framesUntilShown(shown: String) {
        var frames = 0
        while (rule.onAllNodesWithText(shown).fetchSemanticsNodes().isEmpty()) {
            check(frames++ < MAX_FRAMES) { "$shown did not appear" }
            rule.mainClock.advanceTimeByFrame()
        }
    }

    @Test
    fun movesTheChosenWayAndBackTheSameWay() {
        var navigator: JsonUINavigator? = null
        rule.setContent {
            JsonUINavigationHost(root = "home") { entry, nav ->
                navigator = nav
                val screen = remember(entry.id) { document(entry.route) }
                JsonUIView(screen)
            }
        }
        rule.waitForIdle()
        rule.mainClock.autoAdvance = false

        // none: すぐ入れ替わる（開くときも、JSON の back で戻るときも）。
        tap("open home none", shown = "本文 none")
        rule.mainClock.advanceTimeBy(FRAME_MS)
        rule.onNodeWithText("本文 home").assertDoesNotExist()
        tap("back none", shown = "本文 home")
        rule.mainClock.advanceTimeBy(FRAME_MS)
        rule.onNodeWithText("本文 none").assertDoesNotExist()

        // fade: 途中では前の画面が残り、次の画面は横へ動かずに同じ位置で浮かび上がる。0.22 秒ほどで終わる。戻るときも同じ。
        tap("open home fade", shown = "本文 fade")
        rule.mainClock.advanceTimeBy(MIDWAY_MS)
        rule.onNodeWithText("本文 home").assertExists()
        assertEquals(0f, left("本文 fade"), 0.5f)
        rule.mainClock.advanceTimeBy(AFTER_FADE_MS)
        rule.onNodeWithText("本文 home").assertDoesNotExist()
        tap("back fade", shown = "本文 home")
        rule.mainClock.advanceTimeBy(MIDWAY_MS)
        rule.onNodeWithText("本文 fade").assertExists()
        assertEquals(0f, left("本文 home"), 0.5f)
        rule.mainClock.advanceTimeBy(AFTER_FADE_MS)
        rule.onNodeWithText("本文 fade").assertDoesNotExist()

        // standard の push は Navigation 3 の標準（0.7 秒で薄れて入れ替わる）。fade が終わる頃にも前の画面が残る。
        tap("open home standard", shown = "本文 standard")
        rule.mainClock.advanceTimeBy(MIDWAY_MS + AFTER_FADE_MS)
        rule.onNodeWithText("本文 home").assertExists()
        rule.mainClock.advanceTimeBy(SETTLE_MS)
        rule.onNodeWithText("本文 home").assertDoesNotExist()
        assertEquals(0f, left("本文 standard"), 0.5f)

        // モーダル（fade）の中で none の push をしてから、モーダルごと閉じる: モーダルの始まりの fade で動く
        // （いちばん上の none ですぐ入れ替わるのではない）。閉じる画面と下の画面の文字を変えて、途中のコマで両方を見る。
        tap("open standard modal fade", shown = "本文 mfade")
        rule.mainClock.advanceTimeBy(SETTLE_MS)
        tap("open mfade none", shown = "本文 none")
        rule.mainClock.advanceTimeBy(SETTLE_MS)
        rule.onNodeWithText("本文 standard").assertDoesNotExist()
        // 外から呼んだ dismiss は、次のコマで履歴の変化が描き直しに届く（押したときと同じく、出るまで 1 コマずつ進める）。
        rule.runOnUiThread { navigator?.dismiss() }
        framesUntilShown("本文 standard")
        rule.mainClock.advanceTimeBy(MIDWAY_MS)
        rule.onNodeWithText("本文 none").assertExists()
        rule.onNodeWithText("本文 standard").assertExists()
        rule.mainClock.advanceTimeBy(AFTER_FADE_MS)
        rule.onNodeWithText("本文 none").assertDoesNotExist()
        rule.onNodeWithText("本文 mfade").assertDoesNotExist()
    }

    private companion object {
        const val FRAME_MS = 32L
        const val MIDWAY_MS = 100L
        const val AFTER_FADE_MS = 300L
        const val SETTLE_MS = 2_000L
        const val MAX_FRAMES = 60
    }
}
