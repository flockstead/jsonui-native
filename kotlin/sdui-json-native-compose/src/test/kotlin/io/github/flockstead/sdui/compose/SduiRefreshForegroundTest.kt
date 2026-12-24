package io.github.flockstead.sdui.compose

import android.os.Looper
import androidx.activity.ComponentActivity
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.ComposeView
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.lifecycle.Lifecycle
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.action.SduiDataFetcher
import io.github.flockstead.sdui.core.document.SduiDocument
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import java.time.Duration

/**
 * 画面が別の Activity の下にいる間・アプリが裏にいる間は、`refreshInterval` で取得し直さない（仕様 11.3 節）。
 * コンポジションは残ったままなので、前の Android は裏でサーバを叩き続けていた（iOS は消えたことになるか、OS が止める）。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class SduiRefreshForegroundTest {
    @get:Rule
    val rule = createAndroidComposeRule<ComponentActivity>()

    /** 画面の data とノードの data を、どちらも 5 秒ごとに取得し直す。 */
    private val document = SduiDocument.parse(
        """
        {"version": 1, "data": {"screen": {"request": "screen", "refreshInterval": 5}},
         "body": {"type": "column", "data": {"node": {"request": "node", "refreshInterval": 5}},
          "children": [{"type": "text", "props": {"text": "${'$'}{data.screen.value} ${'$'}{data.node.value}"}}]}}
        """,
    )

    private class Counter : SduiDataFetcher {
        val counts = mutableMapOf<String, Int>()

        override suspend fun fetch(request: JsonValue): JsonValue {
            val name = request.stringValue.orEmpty()
            counts[name] = (counts[name] ?: 0) + 1
            return JsonValue.Str(name)
        }
    }

    /** 端末の時計を [seconds] 秒進める。 */
    private fun advance(seconds: Long) {
        repeat(seconds.toInt()) {
            shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(1))
            rule.waitForIdle()
        }
    }

    /** 履歴の下の画面。[covered] の間はコンポジションから外す（状態は残す）。 */
    @Composable
    private fun Below(covered: Boolean, cover: SduiScreenCover, fetcher: Counter) {
        val states = rememberSaveableStateHolder()
        if (covered) return
        states.SaveableStateProvider("below") {
            CompositionLocalProvider(LocalSduiScreenCover provides cover) {
                SduiConfiguration(dataFetcher = fetcher) { SduiView(document) }
            }
        }
    }

    /** [content] を Activity に置く。 */
    private fun show(content: @Composable () -> Unit) {
        rule.activityRule.scenario.onActivity { it.setContentView(ComposeView(it).apply { setContent(content) }) }
        rule.waitForIdle()
    }

    /** 前面では取得し直し、裏では取得し直さず、戻るとまた取得し直す。 */
    private fun assertRefreshesOnlyInFront(fetcher: Counter) {
        val first = fetcher.counts.toMap()
        advance(12)
        assertTrue("前面にいるのに取得し直さない: ${fetcher.counts}", first.all { (name, count) -> fetcher.counts.getValue(name) > count })

        rule.activityRule.scenario.moveToState(Lifecycle.State.CREATED)
        val left = fetcher.counts.toMap()
        advance(30)
        assertEquals("裏にいる間に取得し直した", left, fetcher.counts.toMap())

        rule.activityRule.scenario.moveToState(Lifecycle.State.RESUMED)
        advance(1)
        assertEquals("時が来ていたので、戻ったらすぐ 1 回だけ取得し直す", left.mapValues { it.value + 1 }, fetcher.counts.toMap())
        advance(5)
        assertEquals("その後も続ける", left.mapValues { it.value + 2 }, fetcher.counts.toMap())
    }

    @Test
    fun doesNotRefreshUnderAnotherActivity() {
        val fetcher = Counter()
        show { SduiConfiguration(dataFetcher = fetcher) { SduiView(document) } }
        assertEquals(setOf("screen", "node"), fetcher.counts.keys)
        assertRefreshesOnlyInFront(fetcher)
    }

    /** 作り直した Activity でも、裏では止まり、戻ると続ける。 */
    @Test
    fun followsTheRecreatedActivity() {
        val fetcher = Counter()
        val content = @Composable { SduiConfiguration(dataFetcher = fetcher) { SduiView(document) } }
        show(content)
        rule.activityRule.scenario.recreate()
        show(content)
        assertRefreshesOnlyInFront(fetcher)
    }

    /** モーダルに覆われたまま Activity を作り直し、閉じて戻っても、続ける。 */
    @Test
    fun coveredScreenResumesAfterTheActivityIsRecreated() {
        val fetcher = Counter()
        var covered by mutableStateOf(false)
        val cover = SduiScreenCover { covered }
        val content = @Composable { Below(covered, cover, fetcher) }
        show(content)
        rule.runOnUiThread { covered = true }
        rule.waitForIdle()
        rule.activityRule.scenario.recreate()
        show(content)
        rule.runOnUiThread { covered = false }
        rule.waitForIdle()
        assertRefreshesOnlyInFront(fetcher)
    }

    /** モーダルに覆われてコンポジションから外れた画面（前面では取得し直す）も、裏では止める。 */
    @Test
    fun coveredScreenDoesNotRefreshUnderAnotherActivity() {
        val fetcher = Counter()
        var covered by mutableStateOf(false)
        val cover = SduiScreenCover { covered }
        show { Below(covered, cover, fetcher) }
        rule.runOnUiThread { covered = true }
        rule.waitForIdle()
        assertRefreshesOnlyInFront(fetcher)
    }
}
