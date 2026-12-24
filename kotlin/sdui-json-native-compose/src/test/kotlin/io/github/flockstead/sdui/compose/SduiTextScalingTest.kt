package io.github.flockstead.sdui.compose

import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.Density
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.action.SduiActionHandler
import io.github.flockstead.sdui.core.action.SduiActionResult
import io.github.flockstead.sdui.core.document.SduiAction
import io.github.flockstead.sdui.core.document.SduiDocument
import io.github.flockstead.sdui.core.style.SduiTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** `textScaling`（仕様 12 節）：文字の大きさの設定に従う範囲を、ノードと子孫ごとに替える。 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], qualifiers = "w360dp-h640dp-mdpi", fontScale = 2f)
class SduiTextScalingTest {
    @get:Rule
    val rule = createComposeRule()

    private fun text(name: String, props: String = "") = """{"type":"text","props":{"text":"$name","fontSize":14$props}}"""

    private fun column(props: String, vararg children: String) =
        """{"type":"column","props":{$props},"children":[${children.joinToString(",")}]}"""

    private fun show(vararg children: String, density: Density? = null) {
        val document = SduiDocument.parse("""{"state":{"open":true},"body":${column("", *children)}}""")
        assertEquals(emptyList<Any>(), document.issues)
        rule.setContent {
            if (density == null) SduiView(document) else CompositionLocalProvider(LocalDensity provides density) { SduiView(document) }
        }
        rule.waitForIdle()
    }

    private fun height(text: String) = rule.onNodeWithText(text).getUnclippedBoundsInRoot().let { (it.bottom - it.top).value }

    @Test
    fun aNodeAndItsDescendantsFollowTheSettingOnlyAsFarAsWritten() {
        show(
            text("設定"),
            text("固定", ""","textScaling":"fixed""""),
            text("上限", ""","textScaling":1.3"""),
            text("届かない上限", ""","textScaling":3"""),
            text("読めない値", ""","textScaling":0.5"""),
            column(
                """"textScaling":"fixed"""",
                text("子"),
                text("戻す", ""","textScaling":"system""""),
                text("子の上限", ""","textScaling":1.3"""),
                text("空", ""","textScaling":null"""),
            ),
        )
        val system = height("設定")
        val fixed = height("固定")
        val capped = height("上限")
        assertTrue("$system は $fixed の約 2 倍", system > fixed * 1.6f)
        assertEquals(fixed * 1.3f, capped, 2f)
        assertEquals(system, height("届かない上限"), 0.5f)
        assertEquals(system, height("読めない値"), 0.5f)
        // 中の文字に効き、内側に書いたものが勝つ。上限は外側の fixed ではなく端末の設定に掛ける。
        assertEquals(fixed, height("子"), 0.5f)
        assertEquals(system, height("戻す"), 0.5f)
        assertEquals(capped, height("子の上限"), 0.5f)
        assertEquals(fixed, height("空"), 0.5f)
    }

    @Test
    fun aPanelKeepsTheScalingOfThePlaceItWasWritten() {
        show(
            text("設定"),
            text("固定", ""","textScaling":"fixed""""),
            column(
                """"textScaling":"fixed"""",
                """{"type":"panel","props":{"bind":"open"},"children":[${text("中")}]}""",
            ),
        )
        assertEquals(height("固定"), height("中"), 0.5f)
    }

    @Test
    fun aDensityGivenByTheAppIsTheSetting() {
        // アプリが LocalDensity で拡大を替えていれば、それを端末の設定とみなす（画面の密度は変えない）。
        show(text("設定"), text("固定", ""","textScaling":"fixed""""), text("上限", ""","textScaling":1.5"""), density = Density(1.5f, 1.8f))
        assertTrue(height("設定") > height("固定") * 1.5f)
        assertEquals(height("固定") * 1.5f, height("上限"), 2.5f)
    }

    @Test
    @Config(fontScale = 0.85f)
    fun aSmallerSettingIsKeptUnderALimitAndFixedGoesBackToOne() {
        show(text("設定"), text("固定", ""","textScaling":"fixed""""), text("上限", ""","textScaling":1.3"""))
        assertTrue(height("設定") < height("固定") - 1f)
        assertEquals(height("設定"), height("上限"), 0.1f)
    }

    @Test
    fun switchingTheNamedStyleOrTheValueKeepsTheNode() {
        val log = mutableListOf<String>()
        val document = SduiDocument.parse(
            """{"state":{"big":false},"components":{"part":{"args":{"scale":null},"body":{"type":"column","props":{"textScaling":"${'$'}{args.scale}"},"children":[
                 {"type":"text","props":{"text":"部品"},"onAppear":[{"type":"custom","name":"part"}]}]}}},
                "body":{"type":"column","children":[
                 {"type":"column","props":{"style":"${'$'}{state.big ? '@style/clock' : '@style/plain'}"},
                  "onAppear":[{"type":"custom","name":"named"}],"onDisappear":[{"type":"custom","name":"gone"}],
                  "children":[{"type":"text","props":{"text":"名前"},"onAppear":[{"type":"custom","name":"child"}]}]},
                 {"type":"@component/part","args":{"scale":"${'$'}{state.big ? 'fixed' : null}"}},
                 {"type":"button","props":{"title":"切り替え"},"onTap":[{"type":"setState","path":"big","value":true}]}]}}""",
        )
        assertEquals(emptyList<Any>(), document.issues)
        val theme = SduiTheme.parse(
            JsonValue.parse("""{"styles":{"clock":{"textScaling":"fixed"},"plain":{"fontSize":17}}}"""),
            report = null,
        )
        rule.setContent {
            SduiConfiguration(
                theme = theme,
                actionHandler = SduiActionHandler { action ->
                    log += (action as SduiAction.Custom).name
                    SduiActionResult.Handled()
                },
            ) { SduiView(document) }
        }
        rule.waitForIdle()
        val before = listOf(height("名前"), height("部品"))
        assertEquals(listOf("child", "named", "part"), log.sorted())
        rule.onNodeWithText("切り替え").performClick()
        rule.waitForIdle()
        // 文字は小さくなり、出た・消えたは走り直さない。
        assertTrue(height("名前") < before[0] / 1.5f)
        assertTrue(height("部品") < before[1] / 1.5f)
        assertEquals(listOf("child", "named", "part"), log.sorted())
    }
}
