package io.github.flockstead.sdui.compose

import androidx.compose.ui.test.junit4.createComposeRule
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.document.SduiDocument
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** 画面の `body` が最初は何も描かなくても、画面の `data` の取得が始まること。Swift の `SduiHiddenRootTests` と同じ画面。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class SduiHiddenRootTest {
    @get:Rule
    val rule = createComposeRule()

    @Test
    fun aScreenWhoseBodyWaitsForItsDataStillFetches() = drawsAfterFetch(
        """{"data":{"s":{"request":{"path":"/s"}}},
            "body":{"type":"probe","visible":"${'$'}{data.s.status == 'success'}"}}""",
    )

    @Test
    fun aComponentThatWaitsForTheDataStillFetches() = drawsAfterFetch(
        """{"data":{"s":{"request":{"path":"/s"}}},
            "components":{"card":{"body":{"type":"probe"}}},
            "body":{"type":"@component/card","visible":"${'$'}{data.s.status == 'success'}"}}""",
    )

    @Test
    fun anAsyncWithNothingToDrawWhileLoadingStillFetches() = drawsAfterFetch(
        """{"data":{"s":{"request":{"path":"/s"}}},
            "body":{"type":"async","source":"s","loading":{"type":"probe","visible":false},"content":{"type":"probe"}}}""",
    )

    @Test
    fun aListWithNoItemsYetStillFetches() = drawsAfterFetch(
        """{"data":{"s":{"request":{"items":["a"]}}},
            "body":{"type":"list","props":{"items":"${'$'}{data.s.value.items}"},"template":{"type":"probe"}}}""",
    )

    private fun drawsAfterFetch(json: String) {
        val document = SduiDocument.parse(JsonValue.parse(json))
        assertEquals(emptyList<Any>(), document.issues)
        var drawn = 0
        val probe: SduiComponentBuilder = { drawn++ }
        rule.setContent {
            SduiConfiguration(dataFetcher = { it }, components = SduiComponents(mapOf("probe" to probe))) { SduiView(document) }
        }
        rule.waitForIdle()
        assertTrue("the data was never fetched", drawn > 0)
    }
}
