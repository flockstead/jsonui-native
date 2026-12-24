package io.github.flockstead.sdui.compose

import org.junit.Assert.assertEquals
import org.junit.Test

/** 画面の中に置いたホストの画面が預けたものも、外側の画面が見えなくなった・消えたら片づける。 */
class SduiScreenCoverHoldTest {
    private val calls = mutableListOf<String>()
    private var covered = true
    private val outer = SduiScreenCover { covered }
    private val middle = SduiScreenCover(outer) { false }
    private val inner = SduiScreenCover(middle) { false }

    private fun hold() = inner.hold("a", SduiScreenCover.Held({ calls += "leave" }, { calls += "discard" }))

    @Test
    fun leavingReachesTheInnerScreens() {
        hold()
        // 外側が覆われているだけの間は、中のホストが外れても何もしない。
        inner.leave()
        assertEquals(emptyList<String>(), calls)
        covered = false
        outer.leave()
        assertEquals(listOf("leave"), calls)
    }

    @Test
    fun closingReachesTheInnerScreensOnce() {
        hold()
        outer.close()
        outer.close()
        assertEquals(listOf("discard"), calls)
    }

    @Test
    fun aResumedScreenIsForgotten() {
        hold()
        inner.resume("a")
        covered = false
        outer.leave()
        outer.close()
        assertEquals(emptyList<String>(), calls)
    }
}
