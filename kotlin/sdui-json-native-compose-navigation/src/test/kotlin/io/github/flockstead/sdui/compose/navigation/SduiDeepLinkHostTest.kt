package io.github.flockstead.sdui.compose.navigation

import androidx.activity.ComponentActivity
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.StateRestorationTester
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithText
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.document.SduiAppDocument
import io.github.flockstead.sdui.core.document.SduiDeepLinks
import io.github.flockstead.sdui.core.document.SduiNavigationStack
import io.github.flockstead.sdui.core.document.SduiTabNavigation
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * ホストの `link`・`onLink`（仕様 18.2 節）。URL の読み方はコアの表で確かめるので、ここでは当てた行き先をホストの履歴に
 * JSON の `navigate` と同じく当てること、`onLink` に開けたかを返すことを見る。Swift の `SduiDeepLinkHostTests` と同じこと。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "en")
class SduiDeepLinkHostTest {
    @get:Rule
    val rule = createAndroidComposeRule<ComponentActivity>()

    private val app = SduiAppDocument.parse(
        """
        {"tabs":[{"id":"home","label":"ホーム","route":"home"},{"id":"inbox","label":"受信","route":"受信"}],
         "links":[
          {"pattern":"/items/{id}","route":"item","params":{"id":"{id}"}},
          {"pattern":"/inbox","route":"受信","presentation":"root"},
          {"pattern":"/news","route":"news","presentation":"modal"},
          {"pattern":"/secret","route":"secret"}]}
        """.trimIndent(),
    )

    private val canOpen: (String) -> Boolean = { it != "secret" }

    private fun routes(stack: SduiNavigationStack) = stack.entries.map { it.route }

    @Test
    fun tabNavigatorOpensLinksLikeNavigate() {
        val state = mutableStateOf(SduiTabNavigation.of(app))
        fun open(url: String) = tabNavigator(state, state.value.selected).open(url, app.links, canOpen)

        // 当たれば、選んでいるタブに積む（params はひな形を埋めたもの）。
        assertTrue(open("sdui-example://items/が❤️"))
        assertEquals(0, state.value.selected)
        assertEquals(listOf("home", "item"), routes(state.value.stacks[0]))
        assertEquals(JsonValue.Object(mapOf("id" to JsonValue.Str("が❤️"))), state.value.stacks[0].entries.last().params)
        // root でタブの最初の画面ならそのタブに移り、元のタブは最初の画面に戻る（18.1 節）。
        assertTrue(open("https://example.com/inbox"))
        assertEquals(1, state.value.selected)
        assertEquals(listOf("home"), routes(state.value.stacks[0]))
        // もう一度同じ root でも開けたことにする（JSON の navigate と同じ。何も変わらなくても引き受ける）。
        assertTrue(open("https://example.com/inbox"))
        assertEquals(1, state.value.selected)
        // modal は選んでいるタブの履歴に。
        assertTrue(open("/news"))
        assertEquals(listOf("受信", "news"), routes(state.value.stacks[1]))
        assertTrue(state.value.stacks[1].entries.last().modal)
        // 当たらない・canOpen が断ったときは開かない（履歴は変えない）。
        assertFalse(open("sdui-example://nowhere"))
        assertFalse(open("sdui-example://secret"))
        assertEquals(listOf("受信", "news"), routes(state.value.stacks[1]))
    }

    @Test
    fun navigatorOpenFailsAtTheCap() {
        val links = SduiDeepLinks.parse("""[{"pattern":"/items/{id}","route":"item"}]""")
        var stack = SduiNavigationStack("home")
        val navigator = SduiNavigator({ stack }, { stack = it })
        repeat(SduiNavigationStack.MAX_ENTRIES - 2) { assertTrue(navigator.navigate("filler")) }
        // 上限の 1 つ手前（cap-1）なら開ける。上限（cap）に届いたら開かない。
        assertEquals(SduiNavigationStack.MAX_ENTRIES - 1, stack.entries.size)
        assertTrue(navigator.open("/items/1", links) { true })
        assertEquals(SduiNavigationStack.MAX_ENTRIES, stack.entries.size)
        assertEquals("item", stack.entries.last().route)
        assertFalse(navigator.open("/items/1", links) { true })
        assertEquals(SduiNavigationStack.MAX_ENTRIES, stack.entries.size)
    }

    @Test
    fun tabHostOpensOnFirstCompositionAndOnChange() {
        // 最初に出たときの URL も開く（冷えた起動）。
        val link = mutableStateOf<String?>("sdui-example://inbox")
        val results = mutableListOf<String>()
        val shown = mutableListOf<String>()
        rule.setContent {
            SduiTabHost(app, canOpen = canOpen, link = link.value, onLink = { url, opened ->
                results += "$url $opened"
                link.value = null
            }) { entry, navigator ->
                shown += entry.route
                Screen(entry, navigator)
            }
        }
        rule.waitForIdle()
        assertEquals(listOf("sdui-example://inbox true"), results)
        assertEquals(null, link.value)
        assertTrue(shown.contains("受信"))

        // 当たらない・canOpen が断った URL は false。同じ URL を 2 回送っても、消してあるので 2 回とも届く。
        for (url in listOf("sdui-example://nowhere", "sdui-example://secret", "sdui-example://items/1", "sdui-example://items/1")) {
            rule.runOnIdle { link.value = url }
            rule.waitForIdle()
        }
        assertEquals(
            listOf(
                "sdui-example://inbox true",
                "sdui-example://nowhere false",
                "sdui-example://secret false",
                "sdui-example://items/1 true",
                "sdui-example://items/1 true",
            ),
            results,
        )
        // 選んでいるタブ（受信）に積んだので、画面に出ている（選んでいないタブに積むと出ない）。2 回とも積む。
        rule.onNodeWithText("item").assertIsDisplayed()
        assertEquals(listOf("受信", "item", "item"), stackOf("受信"))
    }

    @Test
    fun navigationHostOpensLinks() {
        val link = mutableStateOf<String?>("/items/42")
        val results = mutableListOf<String>()
        val shown = mutableListOf<String>()
        rule.setContent {
            SduiNavigationHost(root = "home", canOpen = canOpen, links = app.links, link = link.value, onLink = { url, opened ->
                results += "$url $opened"
                link.value = null
            }) { entry, navigator ->
                shown += entry.route
                Screen(entry, navigator)
            }
        }
        rule.waitForIdle()
        assertEquals(listOf("/items/42 true"), results)
        assertTrue(shown.contains("item"))
        rule.onNodeWithText("item").assertIsDisplayed()

        // 同じ URL を 2 回（消してから）送ると 2 回積む。
        for (url in listOf("/secret", "/nowhere", "/items/42")) {
            rule.runOnIdle { link.value = url }
            rule.waitForIdle()
        }
        assertEquals(listOf("/items/42 true", "/secret false", "/nowhere false", "/items/42 true"), results)
        assertEquals(listOf("home", "item", "item"), stackOf("home"))
    }

    /** 最初の画面の route ごとの navigator（履歴を確かめる）。描き直しのたびに今のものに置き換える。 */
    private val navigators = mutableMapOf<String, SduiNavigator>()

    private fun stackOf(root: String): List<String> = rule.runOnIdle { navigators[root]?.let { routes(it.stack) }.orEmpty() }

    @Composable
    private fun Screen(entry: SduiNavigationStack.Entry, navigator: SduiNavigator) {
        navigators[navigator.stack.entries.first().route] = navigator
        Text(entry.route)
    }

    private val otherApp = SduiAppDocument.parse(
        """
        {"tabs":[{"id":"home","label":"ホーム","route":"home"},{"id":"more","label":"ほか","route":"more"}],
         "links":[{"pattern":"/items/{id}","route":"item","params":{"id":"{id}"}}]}
        """.trimIndent(),
    )

    @Test
    fun tabHostDoesNotReopenAnUnclearedLink() {
        // アプリが onLink で消さなくても、同じ値のままなら 2 回は開かない。
        val link = mutableStateOf<String?>("/items/1")
        val tick = mutableStateOf(0)
        val current = mutableStateOf(app)
        val results = mutableListOf<String>()
        rule.setContent {
            val t = tick.value
            SduiTabHost(current.value, canOpen = { it != "secret" && t >= 0 }, link = link.value, onLink = { url, opened ->
                results += "$url $opened"
            }) { entry, navigator -> Screen(entry, navigator) }
        }
        rule.waitForIdle()
        assertEquals(listOf("/items/1 true"), results)
        assertEquals(listOf("home", "item"), stackOf("home"))

        // 描き直し・ほかの引数（canOpen）の変化では開き直さない。
        rule.runOnIdle { tick.value++ }
        rule.waitForIdle()
        assertEquals(listOf("/items/1 true"), results)
        assertEquals(listOf("home", "item"), stackOf("home"))

        // タブの並びが変わって履歴を初めからにしても、消していない URL は開き直さない。
        rule.runOnIdle { current.value = otherApp }
        rule.waitForIdle()
        assertEquals(listOf("/items/1 true"), results)
        assertEquals(listOf("home"), stackOf("home"))

        // null にして忘れさせたら、同じ URL をまた開く。
        rule.runOnIdle { link.value = null }
        rule.waitForIdle()
        rule.runOnIdle { link.value = "/items/1" }
        rule.waitForIdle()
        assertEquals(listOf("/items/1 true", "/items/1 true"), results)
        assertEquals(listOf("home", "item"), stackOf("home"))
    }

    @Test
    fun tabHostDoesNotReopenAfterRestore() {
        // 保存から戻ったとき、消していない URL を開き直さず、戻した履歴を保つ。
        val tester = StateRestorationTester(rule)
        val link = mutableStateOf<String?>("/items/1")
        val results = mutableListOf<String>()
        tester.setContent {
            SduiTabHost(app, canOpen = canOpen, link = link.value, onLink = { url, opened ->
                results += "$url $opened"
            }) { entry, navigator -> Screen(entry, navigator) }
        }
        rule.waitForIdle()
        assertEquals(listOf("/items/1 true"), results)
        tester.emulateSavedInstanceStateRestore()
        rule.waitForIdle()
        assertEquals(listOf("/items/1 true"), results)
        assertEquals(listOf("home", "item"), stackOf("home"))
    }

    @Test
    fun navigationHostKeepsTheRestoredStackWithAClearedLink() {
        // 開いて消した後に保存から戻っても、開き直さず、戻した履歴を保つ。
        val tester = StateRestorationTester(rule)
        val link = mutableStateOf<String?>("/items/1")
        val results = mutableListOf<String>()
        tester.setContent {
            SduiNavigationHost(root = "home", canOpen = canOpen, links = app.links, link = link.value, onLink = { url, opened ->
                results += "$url $opened"
                link.value = null
            }) { entry, navigator -> Screen(entry, navigator) }
        }
        rule.waitForIdle()
        assertEquals(null, link.value)
        tester.emulateSavedInstanceStateRestore()
        rule.waitForIdle()
        assertEquals(listOf("/items/1 true"), results)
        assertEquals(listOf("home", "item"), stackOf("home"))
    }

    @Test
    fun tabHostCallsTheLatestOnLink() {
        val link = mutableStateOf<String?>(null)
        val tag = mutableStateOf("")
        val results = mutableListOf<String>()
        rule.setContent {
            val t = tag.value
            SduiTabHost(app, canOpen = canOpen, link = link.value, onLink = { url, opened ->
                results += "$t$url $opened"
                link.value = null
            }) { entry, navigator -> Screen(entry, navigator) }
        }
        rule.waitForIdle()
        // URL が来る前に onLink を差し替えたら、新しい方が呼ばれる。
        rule.runOnIdle { tag.value = "new:" }
        rule.waitForIdle()
        rule.runOnIdle { link.value = "/items/1" }
        rule.waitForIdle()
        assertEquals(listOf("new:/items/1 true"), results)
    }

    @Test
    fun navigationHostOpensAModalOnFirstComposition() {
        val link = mutableStateOf<String?>("/news")
        val results = mutableListOf<String>()
        rule.setContent {
            SduiNavigationHost(root = "home", canOpen = canOpen, links = app.links, link = link.value, onLink = { url, opened ->
                results += "$url $opened"
                link.value = null
            }) { entry, navigator -> Screen(entry, navigator) }
        }
        rule.waitForIdle()
        assertEquals(listOf("/news true"), results)
        assertEquals(listOf("home", "news"), stackOf("home"))
        assertTrue(rule.runOnIdle { navigators.getValue("home").stack.entries.last().modal })
    }

    @Test
    fun navigationHostDoesNotReopenAnUnclearedLink() {
        val link = mutableStateOf<String?>("/items/1")
        val tick = mutableStateOf(0)
        val results = mutableListOf<String>()
        rule.setContent {
            val t = tick.value
            SduiNavigationHost(root = "home", canOpen = { it != "secret" && t >= 0 }, links = app.links, link = link.value, onLink = { url, opened ->
                results += "$url $opened"
            }) { entry, navigator -> Screen(entry, navigator) }
        }
        rule.waitForIdle()
        rule.runOnIdle { tick.value++ }
        rule.waitForIdle()
        assertEquals(listOf("/items/1 true"), results)
        assertEquals(listOf("home", "item"), stackOf("home"))
    }
}
