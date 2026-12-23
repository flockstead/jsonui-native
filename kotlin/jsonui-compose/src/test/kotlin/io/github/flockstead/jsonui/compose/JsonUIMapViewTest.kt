package io.github.flockstead.jsonui.compose

import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.test.getBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.LayoutDirection
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * `map` の代わりの絵（プロバイダが無いとき・時計を止めた所）のピンと `onPinTap`（仕様 13 節「地図」）。
 * `createComposeRule` は効果の文脈に `InfiniteAnimationPolicy` を置くので、プロバイダを渡しても代わりの絵を描く（スクショのテストと同じ）。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class JsonUIMapViewTest {
    @get:Rule
    val rule = createComposeRule()

    /** 真ん中 (0, 0)・zoom 10・200×200 の枠。読めない要素が先にあっても index は詰めない。座標が枠の外のピンは描かない。 */
    private val document = JsonUIDocument.parse(
        """
        {"state": {"hit": ""},
         "body": {"type": "column", "children": [
           {"type": "map", "props": {"latitude": 0, "longitude": 0, "zoom": 10, "width": 200, "height": 200, "alt": "港の地図",
             "pins": [
               {"longitude": 0},
               {"latitude": 0, "longitude": 0, "title": "東の港", "id": "a"},
               {"latitude": 0.05, "longitude": 0.05, "title": "🍎", "id": "b"},
               {"latitude": 10, "longitude": 10, "title": "遠く", "id": "c"}
             ]},
            "onPinTap": {"type": "setState", "path": "hit", "value": "${'$'}{item.id}:${'$'}{index}"}},
           {"type": "text", "props": {"text": "hit=${'$'}{state.hit}"}}
         ]}}
        """.trimIndent(),
    )

    @Test
    fun aPinRunsOnPinTapWithItsItemAndIndex() {
        rule.setContent { JsonUIView(document) }
        rule.onNodeWithText("hit=").assertExists()
        rule.onNodeWithContentDescription("東の港").performClick()
        rule.onNodeWithText("hit=a:1").assertExists()
        rule.onNodeWithContentDescription("🍎").performClick()
        rule.onNodeWithText("hit=b:2").assertExists()
        rule.onNodeWithContentDescription("遠く").assertDoesNotExist()
        rule.onNodeWithContentDescription("港の地図").assertExists()
    }

    /** ピンの先が座標を指す（一辺 28 の丸の下の真ん中が座標）。 */
    @Test
    fun pinsPointAtTheirCoordinate() = assertPinPlaced(LayoutDirection.Ltr)

    /** 右から左の言語でも、ピンは左から置く（裏返さない）。 */
    @Test
    fun pinsArePlacedFromTheLeftEvenRightToLeft() = assertPinPlaced(LayoutDirection.Rtl)

    private fun assertPinPlaced(direction: LayoutDirection) {
        rule.setContent {
            CompositionLocalProvider(LocalLayoutDirection provides direction) { JsonUIView(document) }
        }
        val map = rule.onNodeWithContentDescription("港の地図").getBoundsInRoot()
        val pin = rule.onNodeWithContentDescription("東の港").getBoundsInRoot()
        assertEquals(100f - 14f, (pin.left - map.left).value, 0.5f)
        assertEquals(100f - 28f, (pin.top - map.top).value, 0.5f)
        assertEquals(28f, (pin.right - pin.left).value, 0.5f)
    }

    /** 時計を止めた所では、アプリのプロバイダを渡しても代わりの絵を描く（スクショのテストで地図の絵を取りに行かない）。 */
    @Test
    fun aProviderIsNotUsedWhileTheClockIsStopped() {
        rule.setContent {
            JsonUIConfiguration(mapProvider = { BasicText("provider") }) { JsonUIView(document) }
        }
        rule.onNodeWithText("provider").assertDoesNotExist()
        rule.onNodeWithContentDescription("東の港").assertExists()
    }
}
