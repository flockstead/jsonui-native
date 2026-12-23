package io.github.flockstead.sdui.compose

import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import io.github.flockstead.sdui.core.style.SduiTextStyle
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test

/** `minimumScaleFactor`（仕様 12 節）を Compose の縮め方にする所。 */
class SduiTextAutoSizeTest {
    private val size17 = TextStyle(fontSize = 17.sp)

    @Test
    fun shrinksOnlyWithMaxLinesAndAFactorBelowOne() {
        assertNotNull(SduiTextStyle(maxLines = 1, minimumScaleFactor = 0.5).autoSize(size17))
        assertNotNull(SduiTextStyle(maxLines = 1, minimumScaleFactor = 0.001).autoSize(size17))
        assertNull(SduiTextStyle(minimumScaleFactor = 0.5).autoSize(size17))
        assertNull(SduiTextStyle(maxLines = 1, minimumScaleFactor = 1.0).autoSize(size17))
        assertNull(SduiTextStyle(maxLines = 1).autoSize(size17))
        assertNull(SduiTextStyle(maxLines = 1, minimumScaleFactor = 0.5).autoSize(TextStyle(fontSize = TextUnit.Unspecified)))
        assertNull(SduiTextStyle(maxLines = 1, minimumScaleFactor = 0.5).autoSize(TextStyle(fontSize = 1.5.em)))
    }

    @Test
    fun spanSizesBecomeRatiosOfTheBase() {
        val density = Density(2f, fontScale = 1f)
        assertEquals(2.em, SpanStyle(fontSize = 34.sp).relativeTo(17.sp, density).fontSize)
        assertEquals(1.em, SpanStyle(fontSize = 17.sp).relativeTo(17.sp, density).fontSize)
        // sp でない大きさ・土台の大きさが決まらないときはそのまま。
        assertEquals(1.2.em, SpanStyle(fontSize = 1.2.em).relativeTo(17.sp, density).fontSize)
        assertEquals(34.sp, SpanStyle(fontSize = 34.sp).relativeTo(TextUnit.Unspecified, density).fontSize)
    }
}
