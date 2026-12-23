package io.github.flockstead.jsonui.example

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ImageFormatTest {
    private fun bytes(vararg parts: Any): ByteArray =
        parts
            .flatMap { part ->
                when (part) {
                    is String -> part.map { it.code.toByte() }
                    is Int -> listOf(part.toByte())
                    else -> emptyList()
                }
            }.toByteArray()

    /** RIFF・大きさ（4 バイト）・WEBP・最初の箱の名前・箱の大きさ（4 バイト）・印（1 バイト）。 */
    private fun webp(
        chunk: String,
        flags: Int,
    ) = bytes("RIFF", 0, 0, 0, 0, "WEBP", chunk, 10, 0, 0, 0, flags, 0, 0, 0)

    @Test
    fun gifIsTreatedAsAnimated() {
        assertTrue(isAnimated(bytes("GIF89a", 1, 0, 1, 0)))
        assertTrue(isAnimated(bytes("GIF87a")))
    }

    @Test
    fun webpIsAnimatedOnlyWithTheAnimationFlag() {
        assertTrue(isAnimated(webp("VP8X", 0x02)))
        assertTrue(isAnimated(webp("VP8X", 0x12)))
        // 透過の印（0x10）だけ・印なし・VP8X でない（1 コマの VP8 / VP8L）は静止画
        assertFalse(isAnimated(webp("VP8X", 0x10)))
        assertFalse(isAnimated(webp("VP8X", 0x00)))
        assertFalse(isAnimated(webp("VP8 ", 0x02)))
        assertFalse(isAnimated(webp("VP8L", 0x02)))
    }

    @Test
    fun shortOrOtherBytesAreStill() {
        assertFalse(isAnimated(ByteArray(0)))
        assertFalse(isAnimated(bytes("GIF")))
        // 印の手前（20 バイト目）で切れた WebP
        assertFalse(isAnimated(webp("VP8X", 0x02).copyOf(20)))
        // 印までちょうど入っている長さ（21 バイト）なら読める
        assertTrue(isAnimated(webp("VP8X", 0x02).copyOf(21)))
        assertFalse(isAnimated(bytes(0x89, "PNG", 13, 10, 26, 10)))
        assertFalse(isAnimated(bytes(0xFF, 0xD8, 0xFF)))
        assertFalse(isAnimated(bytes("RIFF", 0, 0, 0, 0, "WAVE")))
    }
}
