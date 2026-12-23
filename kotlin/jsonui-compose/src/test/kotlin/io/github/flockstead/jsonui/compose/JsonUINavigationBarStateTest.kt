package io.github.flockstead.jsonui.compose

import androidx.compose.foundation.layout.Column
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.input.nestedscroll.NestedScrollSource
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import io.github.flockstead.jsonui.core.JsonUIIssue
import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import io.github.flockstead.jsonui.core.document.JsonUINavigation
import io.github.flockstead.jsonui.core.expression.JsonUIScope
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** `JsonUIView` が画面の `navigation`（仕様 1.4 節）を [LocalJsonUINavigationBarState] に書き込み、ボタンの onTap を実行する。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class JsonUINavigationBarStateTest {
    @get:Rule
    val rule = createComposeRule()

    private val document = JsonUIDocument.parse(
        """
        {"state": {"n": 0},
         "navigation": {"title": "注文 ${'$'}{state.n} 件 ☕️", "back": "hidden",
           "actions": [{"id": "add", "label": "追加", "onTap": {"type": "setState", "path": "n", "value": "${'$'}{state.n + 1}"}},
                       {"id": "bad", "label": "${'$'}{state}"}]},
         "body": {"type": "text", "props": {"text": "n=${'$'}{state.n}"}}}
        """.trimIndent(),
    )

    /** 評価したバーを書き込み、ボタンを押すと画面の state が変わってバーも評価し直す。評価の誤りは描画の報告に流す。 */
    @Test
    fun publishesTheBarAndRunsTaps() {
        val state = JsonUINavigationBarState()
        val issues = mutableListOf<JsonUIIssue>()
        rule.setContent {
            JsonUIConfiguration(issueReporter = { issues += it }) {
                CompositionLocalProvider(LocalJsonUINavigationBarState provides state) { JsonUIView(document) }
            }
        }
        rule.waitForIdle()
        val first = state.bar ?: error("bar is missing")
        assertEquals("注文 0 件 ☕️", first.title)
        assertEquals(JsonUINavigation.Back.HIDDEN, first.back)
        assertEquals(listOf("add", "bad"), first.items.map { it.id })
        assertEquals("navigation.actions.0.onTap", first.items[0].onTapLocation)
        assertEquals(listOf("invalidNavigation@navigation.actions.1.label"), issues.map { it.key }.distinct())

        rule.runOnIdle { state.tap(first.items[0]) }
        rule.onNodeWithText("n=1").assertExists()
        rule.runOnIdle { assertEquals("注文 1 件 ☕️", state.bar?.title) }
    }

    /** アプリが `env` のキーを変えると、画面全体は描き直さなくても、そのキーを読むバーは評価し直す（仕様 2.2 節）。 */
    @Test
    fun reevaluatesWhenEnvChanges() {
        val state = JsonUINavigationBarState()
        val doc = JsonUIDocument.parse(
            """{"navigation": {"title": "${'$'}{env.userName} さん"}, "body": {"type": "text", "props": {"text": "本文"}}}""",
        )
        var env by mutableStateOf<JsonValue>(JsonValue.Object(mapOf("userName" to JsonValue.Str("さくら"))))
        rule.setContent {
            CompositionLocalProvider(LocalJsonUINavigationBarState provides state) { JsonUIView(doc, env = env) }
        }
        rule.runOnIdle { assertEquals("さくら さん", state.bar?.title) }
        rule.runOnIdle { env = JsonValue.Object(mapOf("userName" to JsonValue.Str("❤️ か\u3099"))) }
        rule.waitForIdle()
        rule.runOnIdle { assertEquals("❤️ か\u3099 さん", state.bar?.title) }
    }

    /** 画面が外れると消す。`navigation` の無い画面は `null` を書く。 */
    @Test
    fun clearsWhenTheScreenLeaves() {
        val state = JsonUINavigationBarState()
        var shown by mutableStateOf(true)
        var current by mutableStateOf(document)
        rule.setContent {
            CompositionLocalProvider(LocalJsonUINavigationBarState provides state) {
                if (shown) JsonUIView(current)
            }
        }
        rule.runOnIdle { assertEquals("注文 0 件 ☕️", state.bar?.title) }
        rule.runOnIdle { current = JsonUIDocument.parse("""{"body": {"type": "text", "props": {"text": "plain"}}}""") }
        rule.onNodeWithText("plain").assertExists()
        rule.runOnIdle { assertNull(state.bar) }
        rule.runOnIdle { current = document }
        rule.runOnIdle { assertEquals("注文 0 件 ☕️", state.bar?.title) }
        rule.runOnIdle { shown = false }
        rule.runOnIdle { assertNull(state.bar) }
        // 外れた後に押しても何もしない（落ちない）。
        rule.runOnIdle { state.tap(document.navigation?.resolve(JsonUIScope(emptyMap()))?.items?.first() ?: error("no item")) }
    }

    /** 1 つの入れ物を 2 つの画面で共有すると、後に入った画面を出す。前の画面を描き直しても、前の画面が外れても変わらない。 */
    @Test
    fun theLastScreenToEnterWins() {
        val state = JsonUINavigationBarState()
        val a = JsonUIDocument.parse(
            """{"state": {"n": 0}, "navigation": {"title": "A${'$'}{state.n}"}, "body": {"type": "text", "props": {"text": "a=${'$'}{state.n}"}, "onTap": {"type": "setState", "path": "n", "value": "${'$'}{state.n + 1}"}}}""",
        )
        val b = JsonUIDocument.parse("""{"navigation": {"title": "B"}, "body": {"type": "text", "props": {"text": "b"}}}""")
        var showA by mutableStateOf(true)
        var showB by mutableStateOf(false)
        rule.setContent {
            CompositionLocalProvider(LocalJsonUINavigationBarState provides state) {
                Column {
                    if (showA) JsonUIView(a)
                    if (showB) JsonUIView(b)
                }
            }
        }
        rule.runOnIdle { assertEquals("A0", state.bar?.title) }
        rule.runOnIdle { showB = true }
        rule.runOnIdle { assertEquals("B", state.bar?.title) }
        // 前の画面を描き直しても、後に入った画面のまま。
        rule.onNodeWithText("a=0").performClick()
        rule.onNodeWithText("a=1").assertExists()
        rule.runOnIdle { assertEquals("B", state.bar?.title) }
        // 前の画面が外れても残る。後の画面が外れると空になる。
        rule.runOnIdle { showA = false }
        rule.runOnIdle { assertEquals("B", state.bar?.title) }
        rule.runOnIdle { showB = false }
        rule.runOnIdle { assertNull(state.bar) }
    }

    /** 画面の中に入れ子で描いた画面は、外のバーに書き込まない。 */
    @Test
    fun nestedScreensDoNotPublish() {
        val state = JsonUINavigationBarState()
        val inner = JsonUIDocument.parse("""{"navigation": {"title": "inner"}, "body": {"type": "text", "props": {"text": "in"}}}""")
        val outer = JsonUIDocument.parse("""{"navigation": {"title": "outer"}, "body": {"type": "nested"}}""")
        val components = JsonUIComponents().with("nested") { JsonUIView(inner) }
        rule.setContent {
            JsonUIConfiguration(components = components) {
                CompositionLocalProvider(LocalJsonUINavigationBarState provides state) { JsonUIView(outer) }
            }
        }
        rule.onNodeWithText("in").assertExists()
        rule.runOnIdle { assertEquals("outer", state.bar?.title) }
    }

    /** `scrollEdge` のスクロールの判定（仕様 1.4 節）。0.5px より多く潜ったら true、戻すか先頭で引いたら false。 */
    @Test
    fun tracksScrollForScrollEdge() {
        val state = JsonUINavigationBarState()
        val connection = state.nestedScrollConnection
        fun scroll(consumed: Float, available: Float = 0f) {
            connection.onPostScroll(Offset(0f, consumed), Offset(0f, available), NestedScrollSource.UserInput)
        }
        scroll(-0.5f)
        assertFalse(state.isScrolled)
        scroll(-0.1f)
        assertTrue(state.isScrolled)
        scroll(0.6f)
        assertFalse(state.isScrolled)
        // 先頭より上へは数えない（引いた量は捨てる）。
        scroll(40f)
        scroll(-0.6f)
        assertTrue(state.isScrolled)
        // 子が使い切れなかった上向きの量があれば、先頭にいるとみなす（中身が詰められて先頭に戻ったとき）。
        scroll(0f, available = 10f)
        assertFalse(state.isScrolled)
    }

    /** バーを出す画面が替わったら、スクロールの量を数え直す。 */
    @Test
    fun resetsScrollWhenTheScreenChanges() {
        val state = JsonUINavigationBarState()
        val first = Any()
        state.publish(first, null) {}
        state.nestedScrollConnection.onPostScroll(Offset(0f, -100f), Offset.Zero, NestedScrollSource.UserInput)
        assertTrue(state.isScrolled)
        // 同じ画面の描き直しでは戻さない。
        state.publish(first, null) {}
        assertTrue(state.isScrolled)
        state.publish(Any(), null) {}
        assertFalse(state.isScrolled)
    }
}
