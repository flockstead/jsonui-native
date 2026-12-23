package io.github.flockstead.sdui.compose.navigation

import androidx.compose.runtime.saveable.SaverScope
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.document.SduiTabNavigation
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** タブの選択と履歴の保存（プロセスの作り直し）。Robolectric で回すのは、戻せないときに `android.util.Log` に書くため。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class SduiTabSaverTest {
    private val roots = listOf(SduiTabNavigation.Root("home"), SduiTabNavigation.Root("inbox", JsonValue.Object(mapOf("tab" to JsonValue.Str("未読")))))
    private val scope = SaverScope { true }

    private fun save(tabs: SduiTabNavigation, generation: Int = 7): ArrayList<Any> =
        with(tabsSaver(roots, generation)) { scope.save(tabs) } ?: throw AssertionError("save")

    private fun restore(saved: ArrayList<Any>, generation: Int = 7): SduiTabNavigation? = tabsSaver(roots, generation).restore(saved)

    @Test
    fun roundTrip() {
        val tabs = SduiTabNavigation.of(roots)?.navigate("詳細👋")?.select(1)?.navigate("が") ?: throw AssertionError("tabs")
        assertEquals(tabs, restore(save(tabs)))
    }

    /** 並びの印が違う・タブの数が違う・形が違うものは戻さない（初めからにする）。 */
    @Test
    fun rejectsOtherShapes() {
        val tabs = SduiTabNavigation.of(roots) ?: throw AssertionError("tabs")
        assertNull(restore(save(tabs, generation = 7), generation = 8))
        val saved = save(tabs)
        assertNull(restore(ArrayList(saved.dropLast(1))))
        assertNull(restore(ArrayList(listOf<Any>(7, "0") + saved.drop(2))))
        assertNull(restore(ArrayList(listOf<Any>(7, 5) + saved.drop(2))))
        assertNull(restore(arrayListOf()))
    }
}
