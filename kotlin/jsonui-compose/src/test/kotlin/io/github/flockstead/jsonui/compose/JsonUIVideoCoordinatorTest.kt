package io.github.flockstead.jsonui.compose

import io.github.flockstead.jsonui.core.component.JsonUIVideoPlayback.Event
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/**
 * 同じコマに届いた見え方は、届いた順でなく仕様 13 節の順で選ぶ（#498）。動画ごとの見え方の届く順は決まらないので、
 * 予約した番を手で回して、順を固定して確かめる（Swift の `JsonUIVideoCoordinatorTests` と同じ項目）。
 */
class JsonUIVideoCoordinatorTest {
    private val posted = mutableListOf<Runnable>()
    private val videos = JsonUIVideoCoordinator(post = { posted += it })

    /** 予約された番を回す（コマの終わり）。 */
    private fun endFrame() {
        val runs = posted.toList()
        posted.clear()
        runs.forEach { it.run() }
    }

    private fun visible(id: String, top: Double) = Event.Visible(id, 1.0, top, 0.0, true)

    @Test
    fun videosAppearingInTheSameFramePlayTheUpperOneWhateverTheOrder() {
        videos.setActive(true)
        videos.send(visible("b", 100.0))
        videos.send(visible("a", 0.0))
        // コマの終わりまでは選ばない。
        assertNull(videos.playing)
        endFrame()
        assertEquals("a", videos.playing)
        // 番は 1 コマに 1 度だけ予約する。
        assertEquals(0, posted.size)
    }

    @Test
    fun anotherEventHandsOverTheFrameSoFarFirst() {
        videos.setActive(true)
        videos.send(visible("b", 100.0))
        videos.send(visible("a", 0.0))
        // ためた見え方を先に渡す（a を選んだ後に a を除くので b）。
        videos.send(Event.Removed("a"))
        assertEquals("b", videos.playing)
        // 予約した番は、ためた物が無ければ何もしない。
        endFrame()
        assertEquals("b", videos.playing)
    }

    @Test
    fun onlyTheLastVisibilityOfAVideoInAFrameCounts() {
        videos.setActive(true)
        videos.send(visible("a", 0.0))
        videos.send(Event.Visible("a", 0.2, 0.0, 0.0, true))
        videos.send(visible("b", 100.0))
        endFrame()
        assertEquals("b", videos.playing)
    }

    /** 止められた a に、同じコマで 0.3・1.0 が届く。最後の 1.0 だけを使うので、止めた印は残り何も再生しない（コマの途中の揺れは拾わない）。 */
    @Test
    fun aDipInsideOneFrameDoesNotClearAHold() {
        videos.setActive(true)
        videos.send(visible("a", 0.0))
        endFrame()
        videos.send(Event.Play("b"))
        videos.send(Event.Pause("b"))
        assertNull(videos.playing)
        videos.send(Event.Visible("a", 0.3, 0.0, 0.0, true))
        videos.send(visible("a", 0.0))
        endFrame()
        assertNull(videos.playing)
    }

    /** 一時停止の前に、ためた見え方を渡す（a を選んでから止めるので、止めた a が一番で何も再生しない）。 */
    @Test
    fun pauseHandsOverTheFrameSoFarFirst() {
        videos.setActive(true)
        videos.send(visible("b", 100.0))
        videos.send(visible("a", 0.0))
        videos.send(Event.Pause("a"))
        assertNull(videos.playing)
        endFrame()
        assertNull(videos.playing)
    }

    /** 失敗の前に、ためた見え方を渡す（a を選んでから失敗するので、すぐに b）。 */
    @Test
    fun failedHandsOverTheFrameSoFarFirst() {
        videos.setActive(true)
        videos.send(visible("b", 100.0))
        videos.send(visible("a", 0.0))
        videos.send(Event.Failed("a"))
        assertEquals("b", videos.playing)
        endFrame()
        assertEquals("b", videos.playing)
    }

    /** 裏に回る前に、ためた見え方を渡す（裏では何も再生せず、戻ると a を選ぶ）。 */
    @Test
    fun inactiveHandsOverTheFrameSoFarFirst() {
        videos.setActive(true)
        videos.send(visible("b", 100.0))
        videos.send(visible("a", 0.0))
        videos.setActive(false)
        assertNull(videos.playing)
        endFrame()
        assertNull(videos.playing)
        videos.setActive(true)
        assertEquals("a", videos.playing)
    }
}
