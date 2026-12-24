package io.github.flockstead.sdui.compose

import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import io.github.flockstead.sdui.core.component.SduiAxis
import io.github.flockstead.sdui.core.component.SduiFlowLayout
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

    /** 列の数は、画素に丸める前の間隔で決める（コア・スクロールしない `grid` と同じ数。丸めた間隔で数えると、この幅では 4 列になる）。 */
    @Test
    fun gridCountsColumnsWithTheWrittenSpacing() {
        val density = Density(2.625f)
        val spacing = with(density) { 15.dp.roundToPx() }
        val expected = SduiFlowLayout.columns(745 / 2.625, 15.0, 60.0)?.count
        assertEquals(3, expected)
        assertEquals(expected, with(SduiMinWidthCells(60.0, 15.0)) { density.calculateCrossAxisCellSizes(745, spacing) }.size)
    }
}
