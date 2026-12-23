package io.github.flockstead.jsonui.example

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** スクショの比べ方（[ScreenshotTolerance]）の境目。許す画素の数の前後。 */
class ScreenshotToleranceTest {
    @Test
    fun acceptsUpToAllowedPixels() {
        val cap = ScreenshotTolerance.ALLOWED_PIXELS
        assertTrue(ScreenshotTolerance.accepts(0))
        assertTrue(ScreenshotTolerance.accepts(cap - 1))
        assertTrue(ScreenshotTolerance.accepts(cap))
        assertFalse(ScreenshotTolerance.accepts(cap + 1))
    }
}
