package io.github.flockstead.jsonui.compose

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.text.BasicText
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import io.github.flockstead.jsonui.core.JsonUIIssue
import io.github.flockstead.jsonui.core.action.JsonUIActionHandler
import io.github.flockstead.jsonui.core.action.JsonUIActionResult
import io.github.flockstead.jsonui.core.document.JsonUIAction
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** アプリが登録したコンポーネント（仕様 13.3 節。SwiftUI の `JsonUICustomComponentTests` と同じ項目）。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class JsonUICustomComponentTest {
    @get:Rule
    val rule = createComposeRule()

    private val nothing: JsonUIComponentBuilder = {}
    private val other: JsonUIComponentBuilder = {}

    /** 押すと onTap を実行する（描き直しを起こすのに使う）。 */
    private val tapper: JsonUIComponentBuilder = { node -> BasicText("tap", Modifier.clickable { node.fire("onTap") }) }

    /** type はコードポイントの並びで引く（NFC で登録したものは NFD では引けない）。日本語・絵文字の名前も引ける。 */
    @Test
    fun typesAreLookedUpByCodePoints() {
        val components = JsonUIComponents(mapOf("が" to nothing, "⭐️card" to nothing))
        assertNotNull(components.builder("が"))
        assertNull(components.builder("が"))
        assertNotNull(components.builder("⭐️card"))
        assertNull(components.builder("⭐card"))
        assertNull(components.builder(""))
        // 正規等価な名前の両方を登録しても、それぞれ別に引ける。
        val both = JsonUIComponents(mapOf("が" to nothing, "が" to other))
        assertSame(nothing, both.builder("が"))
        assertSame(other, both.builder("が"))
    }

    /** 足し合わせたら、同じ type は内側（後）が優先する。 */
    @Test
    fun innerRegistrationsWin() {
        val outer = JsonUIComponents(mapOf("a" to nothing, "b" to nothing))
        val merged = outer + JsonUIComponents(mapOf("b" to other))
        assertSame(nothing, merged.builder("a"))
        assertSame(other, merged.builder("b"))
        assertSame(other, outer.with("b", other).builder("b"))
    }

    /** 入れ子の JsonUIConfiguration では、外側の登録に内側を足す。 */
    @Test
    fun nestedConfigurationsMerge() {
        val seen = mutableListOf<String>()
        val outerA: JsonUIComponentBuilder = { seen += "outer a" }
        val outerB: JsonUIComponentBuilder = { seen += "outer b" }
        val innerB: JsonUIComponentBuilder = { seen += "inner b" }
        val document = JsonUIDocument.parse("""{"body":{"type":"column","children":[{"type":"a"},{"type":"b"}]}}""")
        rule.setContent {
            JsonUIConfiguration(components = JsonUIComponents(mapOf("a" to outerA, "b" to outerB))) {
                JsonUIConfiguration(components = JsonUIComponents(mapOf("b" to innerB))) { JsonUIView(document) }
            }
        }
        rule.waitForIdle()
        assertEquals(setOf("outer a", "inner b"), seen.toSet())
    }

    /** 登録の無い type は場所ごとに 1 回だけ報告する（描き直しても重ねない）。登録したもの・visible が偽のものは報告しない。 */
    @Test
    fun unregisteredTypesAreReportedOnce() {
        val issues = mutableListOf<JsonUIIssue>()
        val document = JsonUIDocument.parse(
            """{"state":{"n":0},"body":{"type":"column","children":[{"type":"fancyCard"},{"type":"known"},""" +
                """{"type":"fancyCard"},{"type":"hiddenCard","visible":false},{"type":"text","props":{"text":"n=${'$'}{state.n}"}},""" +
                """{"type":"tapper","onTap":{"type":"setState","path":"n","value":"${'$'}{state.n + 1}"}}]}}""",
        )
        rule.setContent {
            JsonUIConfiguration(
                issueReporter = { issues += it },
                components = JsonUIComponents(mapOf("known" to nothing, "tapper" to tapper)),
            ) {
                JsonUIView(document)
            }
        }
        rule.waitForIdle()
        val expected = listOf("invalidNode@body.children.0.type", "invalidNode@body.children.2.type")
        assertEquals(expected, issues.map { it.key }.sorted())
        // state を変えて描き直しても、同じ報告は重ねない。
        rule.onNodeWithText("tap").performClick()
        rule.onNodeWithText("n=1").assertExists()
        rule.waitForIdle()
        assertEquals(expected, issues.map { it.key }.sorted())
    }

    /** onAppear は登録したものだけで実行する（登録の無いもの・visible が偽のものでは実行しない）。visible が偽なら描かない。 */
    @Test
    fun onAppearRunsOnlyForDrawnRegisteredNodes() {
        val tracked = mutableListOf<String>()
        val built = mutableListOf<String>()
        val known: JsonUIComponentBuilder = { node -> built += node.id.orEmpty() }
        val document = JsonUIDocument.parse(
            """{"body":{"type":"column","children":[""" +
                """{"type":"fancyCard","onAppear":{"type":"track","name":"unregistered"}},""" +
                """{"type":"known","id":"shown","onAppear":{"type":"track","name":"registered"}},""" +
                """{"type":"known","id":"hidden","visible":false,"onAppear":{"type":"track","name":"hidden"}}]}}""",
        )
        rule.setContent {
            JsonUIConfiguration(
                actionHandler = JsonUIActionHandler { action ->
                    (action as? JsonUIAction.Track)?.name?.stringValue?.let { tracked += it }
                    JsonUIActionResult.Handled()
                },
                components = JsonUIComponents(mapOf("known" to known)),
            ) {
                JsonUIView(document)
            }
        }
        rule.waitForIdle()
        assertEquals(listOf("registered"), tracked)
        assertEquals(setOf("shown"), built.toSet())
    }

    /** 登録したコンポーネントは、子・スロットをライブラリに描かせ、イベントを実行できる。場所は `<ノード>.children.<n>`・`<ノード>.<名前>`。 */
    @Test
    fun customNodeDrawsChildrenAndFiresEvents() {
        val actions = mutableListOf<JsonUIAction>()
        val issues = mutableListOf<JsonUIIssue>()
        val seen = mutableListOf<String>()
        val card: JsonUIComponentBuilder = { node ->
            seen += "${node.type} ${node.id} ${node.childCount} ${node.slotNames} ${node.hasSlot("footer")} ${node.hasEvent("onTap")} " +
                "${node.hasEvent("onLongPress")} ${node.hasEvent("onTapが")} ${node.props.text("title")}"
            Column {
                BasicText("tap", Modifier.clickable { node.fire("onTap") })
                BasicText("nfd", Modifier.clickable { node.fire("onTapが") })
                node.Child(0)
                node.Child(5)
                node.Child(-1)
                node.Slot("footer")
                node.Slot("missing")
            }
        }
        val document = JsonUIDocument.parse(
            """{"body":{"type":"card","id":"c","props":{"title":"見出し❤️"},"onTap":{"type":"track","name":"tapped"},""" +
                """"onTapが":{"type":"track","name":"nfc"},""" +
                """"children":[{"type":"text","props":{"text":"子","width":"x"}}],""" +
                """"footer":{"type":"text","props":{"text":"脚","width":"x"}},""" +
                """"😀":{"type":"text","props":{"text":"絵"}},"｡":{"type":"text","props":{"text":"句"}},"a":{"type":"text"}}}""",
        )
        rule.setContent {
            JsonUIConfiguration(
                actionHandler = JsonUIActionHandler { action -> actions += action; JsonUIActionResult.Handled() },
                issueReporter = { issues += it },
                components = JsonUIComponents(mapOf("card" to card)),
            ) {
                JsonUIView(document)
            }
        }
        rule.onNodeWithText("子").assertExists()
        rule.onNodeWithText("脚").assertExists()
        rule.onNodeWithText("nfd").performClick()
        rule.onNodeWithText("tap").performClick()
        rule.waitForIdle()
        // スロットの名前は UTF-16 の順（😀 はサロゲートペアなので ｡ U+FF61 より前）。
        assertEquals("card c 1 [a, footer, 😀, ｡] true true false false 見出し❤️", seen.last())
        assertEquals(listOf("tapped"), actions.map { (it as? JsonUIAction.Track)?.name?.stringValue })
        assertEquals(
            listOf("invalidProp@body.children.0.props.width", "invalidProp@body.footer.props.width"),
            issues.map { it.key }.sorted(),
        )
    }

    /** list のテンプレートの中では、子に項目（item）を渡して描く。 */
    @Test
    fun customNodeInATemplateSeesTheItem() {
        val card: JsonUIComponentBuilder = { node -> node.Child(0) }
        val document = JsonUIDocument.parse(
            """{"state":{"items":[{"name":"りんご"},{"name":"🍊"}]},"body":{"type":"list","props":{"items":"${'$'}{state.items}"},""" +
                """"template":{"type":"card","children":[{"type":"text","props":{"text":"${'$'}{item.name}"}}]}}}""",
        )
        rule.setContent {
            JsonUIConfiguration(components = JsonUIComponents(mapOf("card" to card))) { JsonUIView(document) }
        }
        rule.onNodeWithText("りんご").assertExists()
        rule.onNodeWithText("🍊").assertExists()
    }
}
