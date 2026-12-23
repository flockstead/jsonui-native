package io.github.flockstead.jsonui.compose

import androidx.compose.foundation.text.BasicText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import io.github.flockstead.jsonui.core.document.JsonUINowClock
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlinx.coroutines.yield
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * `env.now` だけが進んだときは、`env.now` を読むノードだけを描き直す（仕様 5.4 節。#368。SwiftUI の `JsonUINowRedrawTests` と同じ項目）。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class JsonUINowRedrawTest {
    @get:Rule
    val rule = createComposeRule()

    private fun envAt(now: Int, locale: String = "ja") =
        JsonValue.Object(mapOf("now" to JsonValue.Number(now.toDouble()), "locale" to JsonValue.Str(locale)))

    /** 時刻だけが変わると [JsonUIScreenModel.nowRevision] だけが進み、ほかも変わるとそのキーの [JsonUIScreenModel.envRevisions] が進む。 */
    @Test
    fun onlyNowMovesNowRevision() = runBlocking {
        val job = Job()
        val scope = CoroutineScope(coroutineContext + job)
        val document = JsonUIDocument.parse("""{"body":{"type":"text","props":{"text":"残り ${'$'}{1000 - env.now} 秒・⏰"}}}""")
        val model = JsonUIScreenModel(document, envAt(2), scope)
        scope.launch { model.observe() }
        yield()
        try {
            waitUntil { model.revision > 0 }
            val revision = model.revision
            val tick = model.nowRevision
            model.updateEnv(envAt(3))
            waitUntil { model.nowRevision == tick + 1 }
            model.updateEnv(envAt(4))
            waitUntil { model.nowRevision == tick + 2 }
            assertEquals(revision, model.revision)
            // 時刻のほかも変わった: 変わったキー（locale）を読むノードの合図だけを進める（画面ごとには描き直さない）。
            val readsLocale = JsonUIDocument.parse("""{"body":{"type":"text","props":{"text":"${'$'}{env.locale}"}}}""").body.envReads
            val locale = model.envRevisions.read(readsLocale)
            model.updateEnv(envAt(4, "en"))
            waitUntil { model.envRevisions.read(readsLocale) == locale + 1 }
            assertEquals(tick + 2, model.nowRevision)
            assertEquals(revision, model.revision)
        } finally {
            job.cancel()
        }
    }

    /**
     * ライブラリが `env.now` を進める画面で、時刻を読む部品は新しい時刻で描き直し、時刻を読まない部品は描き直さない。
     * 子の `visible` が時刻を読むと並べる親も描き直すので、ここでは `row` で包み、`column` の子は描き直さない。
     */
    @Test
    fun tickRedrawsOnlyNowReaders() {
        val document = JsonUIDocument.parse(
            """
            {"body":{"type":"column","children":[
              {"type":"clock","props":{"at":"${'$'}{env.now}"}},
              {"type":"row","children":[{"type":"text","visible":"${'$'}{env.now > 0}","props":{"text":"あと少し"}}]},
              {"type":"counter"}
            ]}}
            """.trimIndent(),
        )
        val seen = mutableListOf<Double>()
        var draws = 0
        val clock: JsonUIComponentBuilder = { node -> node.props.number("at")?.let { seen += it } }
        val counter: JsonUIComponentBuilder = {
            draws += 1
            BasicText("数える")
        }
        rule.mainClock.autoAdvance = false
        rule.setContent {
            JsonUIConfiguration(components = JsonUIComponents(mapOf("clock" to clock, "counter" to counter))) { JsonUIView(document) }
        }
        rule.mainClock.advanceTimeByFrame()
        rule.waitForIdle()
        val before = draws
        val first: Double = seen.lastOrNull() ?: throw AssertionError("clock was not drawn")
        // 時計の秒の切れ目ごとに進む。刻みの値は壁の時計の秒の切れ目にそろえる（JsonUINowClock.tick）ので、
        // 壁の時計が次の秒の切れ目を越えるまで実際に待ってから進める（5 回で打ち切る）。
        var ticks = 0
        while (seen.last() == first && ticks < 5) {
            Thread.sleep(JsonUINowClock.delay(System.currentTimeMillis().toDouble()).toLong() + 5)
            rule.mainClock.advanceTimeBy(1_000)
            rule.waitForIdle()
            ticks += 1
        }
        assertTrue("env.now did not move", seen.last() > first)
        rule.onNodeWithText("あと少し").assertExists()
        assertEquals(before, draws)
    }

    /** 条件が満たされるまで待つ。2 秒で時間切れにする（待ち続けるテストは壊れた実装で止まるだけになる）。 */
    private suspend fun waitUntil(condition: () -> Boolean) {
        withTimeout(2_000) {
            while (!condition()) delay(10)
        }
    }
}
