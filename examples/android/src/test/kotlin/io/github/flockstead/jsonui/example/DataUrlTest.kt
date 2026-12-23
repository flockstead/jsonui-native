package io.github.flockstead.jsonui.example

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class DataUrlTest {
    @Test
    fun percentEncodedSvgIsDecodedAsUtf8() {
        val svg = "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"1+1\"><title>あ❤️</title></svg>"
        val url = "data:image/svg+xml;charset=utf-8," + java.net.URLEncoder.encode(svg, "UTF-8").replace("+", "%20")
        assertEquals(svg, String(dataUrlBytes(url)!!, Charsets.UTF_8))
        // 符号にしていない文字（+ を含む）はそのまま。+ を空白にしない。
        assertEquals("<svg a=\"1+1\">が</svg>", String(dataUrlBytes("data:image/svg+xml,<svg a=\"1+1\">が</svg>")!!, Charsets.UTF_8))
    }

    @Test
    fun base64IsDecoded() {
        assertArrayEquals(byteArrayOf(0x89.toByte(), 0x50, 0x4E, 0x47), dataUrlBytes("data:image/png;base64,iVBORw=="))
        assertArrayEquals(ByteArray(0), dataUrlBytes("DATA:image/png;base64,@@@"))
    }

    @Test
    fun brokenOrOtherUrls() {
        assertNull(dataUrlBytes("https://example.com/a.png"))
        assertNull(dataUrlBytes(""))
        assertArrayEquals(ByteArray(0), dataUrlBytes("data:image/png"))
        // 壊れた % はそのまま残す（終わりの 1 文字・2 文字も）。
        assertEquals("%zz%4", String(dataUrlBytes("data:,%zz%4")!!, Charsets.UTF_8))
        assertEquals("A%", String(dataUrlBytes("data:,%41%")!!, Charsets.UTF_8))
    }
}
