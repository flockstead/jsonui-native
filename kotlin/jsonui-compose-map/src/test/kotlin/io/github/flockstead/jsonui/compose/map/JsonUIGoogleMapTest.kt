package io.github.flockstead.jsonui.compose.map

import androidx.compose.ui.graphics.Color
import io.github.flockstead.jsonui.core.component.JsonUIMapPin
import io.github.flockstead.jsonui.core.style.JsonUIColor
import org.junit.Assert.assertEquals
import org.junit.Test

class JsonUIGoogleMapTest {
    @Test
    fun pinColorKeepsEveryChannel() {
        // 灰・半透明も色相に畳まず、そのまま描く（iOS の印と同じ色）。
        assertEquals(Color(0x80, 0x80, 0x80), pinColor(JsonUIColor(0x80, 0x80, 0x80)))
        assertEquals(Color(0x11, 0x22, 0x33, 0x44), pinColor(JsonUIColor(0x11, 0x22, 0x33, 0x44)))
    }

    @Test
    fun defaultPinTint() {
        assertEquals(Color(0xFFEA4335), pinColor(JsonUIMapPin.DEFAULT_TINT))
    }
}
