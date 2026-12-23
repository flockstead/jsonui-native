package io.github.flockstead.sdui.compose

import io.github.flockstead.sdui.core.component.SduiAxis
import org.junit.Assert.assertEquals
import org.junit.Test

/** `list`・`grid` を Lazy の並びで描けるか（大きさの上限のある・なしの 4 通り。上限が無い向きに Lazy を置くと例外で落ちる）。 */
class SduiCollectionTest {
    private fun lazyCases(layout: SduiCollectionLayout): List<Boolean> =
        listOf(true to true, true to false, false to true, false to false).map { (w, h) -> layout.canBeLazy(w, h) }

    @Test
    fun verticalListNeedsBoundedHeight() {
        assertEquals(listOf(true, false, true, false), lazyCases(SduiCollectionLayout.List(SduiAxis.VERTICAL, 0.0)))
    }

    @Test
    fun horizontalListNeedsBoundedWidth() {
        assertEquals(listOf(true, true, false, false), lazyCases(SduiCollectionLayout.List(SduiAxis.HORIZONTAL, 0.0)))
    }

    /** grid は縦にスクロールし、列を幅で割るので、両方の向きに上限が要る。 */
    @Test
    fun gridNeedsBothBounds() {
        assertEquals(listOf(true, false, false, false), lazyCases(SduiCollectionLayout.Grid(2, 0.0)))
    }
}
