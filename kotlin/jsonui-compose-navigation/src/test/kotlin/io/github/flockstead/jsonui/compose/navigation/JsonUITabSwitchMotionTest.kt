package io.github.flockstead.jsonui.compose.navigation

import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** タブの切り替えのフェードスルー（仕様 18 節の `tabTransition`）の、進み具合ごとの見え方と、途中で押されたときの続け方。 */
class JsonUITabSwitchMotionTest {
    private val split = FADE_THROUGH_SPLIT
    private val fromA = TabSwitchStart.from("a")

    @Test
    fun startsWithOnlyTheLeavingTab() {
        val f = fadeThroughFrame(fromA, 0f)
        assertEquals("a", f.leavingId)
        assertEquals(1f, f.leavingAlpha, 0f)
        assertEquals(0f, f.enteringAlpha, 0f)
        assertEquals(FADE_THROUGH_INITIAL_SCALE, f.enteringScale, 0f)
    }

    /** 前のタブが消えきるまで、選んだタブは出さない（重ねて透かさない。フェードスルーとクロスフェードの違い）。 */
    @Test
    fun theLeavingTabIsGoneBeforeTheEnteringTabAppears() {
        val justBefore = fadeThroughFrame(fromA, split - 0.001f)
        assertEquals("a", justBefore.leavingId)
        assertTrue(justBefore.leavingAlpha > 0f)
        assertEquals(0f, justBefore.enteringAlpha, 0f)

        val atSplit = fadeThroughFrame(fromA, split)
        assertNull(atSplit.leavingId)
        assertEquals(0f, atSplit.leavingAlpha, 0f)
        assertEquals(0f, atSplit.enteringAlpha, 0f)

        val justAfter = fadeThroughFrame(fromA, split + 0.001f)
        assertNull(justAfter.leavingId)
        assertTrue(justAfter.enteringAlpha > 0f)
        assertTrue(justAfter.enteringScale > FADE_THROUGH_INITIAL_SCALE)
    }

    @Test
    fun endsWithTheEnteringTabAtFullSize() {
        assertEquals(TabSwitchFrame.SETTLED, fadeThroughFrame(fromA, 1f))
    }

    /** 不透明度と大きさは、進むほど増え、前のタブは減る（戻らない）。 */
    @Test
    fun theMotionIsMonotonic() {
        var alpha = -1f
        var scale = 0f
        var leaving = 2f
        for (i in 0..300) {
            val f = fadeThroughFrame(fromA, i / 300f)
            assertTrue("alpha at $i", f.enteringAlpha >= alpha)
            assertTrue("scale at $i", f.enteringScale >= scale)
            assertTrue("leaving at $i", f.leavingAlpha <= leaving && f.leavingAlpha >= 0f)
            alpha = f.enteringAlpha
            scale = f.enteringScale
            leaving = f.leavingAlpha
        }
    }

    /** 範囲の外は丸め、NaN は動き終えたものとみなす（落とさない）。 */
    @Test
    fun outOfRangeProgressIsClamped() {
        assertEquals(fadeThroughFrame(fromA, 0f), fadeThroughFrame(fromA, -1f))
        assertEquals(fadeThroughFrame(fromA, 1f), fadeThroughFrame(fromA, 2f))
        assertEquals(fadeThroughFrame(fromA, 1f), fadeThroughFrame(fromA, Float.NaN))
    }

    /** 止まっているときに押したら、選んでいたタブを不透明度 1・等倍から薄れさせる。 */
    @Test
    fun switchingFromRestFadesTheShownTab() {
        assertEquals(TabSwitchStart.from("a"), tabSwitchStart(TabSwitchFrame.SETTLED, shown = "a", next = "b"))
    }

    /**
     * a → b の、a が薄れている途中で c を押したら、a を今の不透明度から薄れさせ続ける（まだ見えていない b を急に出さない）。
     * a を押し直したら（a → b → a）、a を置かずに浮かび上がりから始める。
     */
    @Test
    fun switchingWhileTheLeavingTabFades() {
        val now = fadeThroughFrame(fromA, split / 2)
        val toC = tabSwitchStart(now, shown = "b", next = "c")
        assertEquals("a", toC.leavingId)
        assertEquals(now.leavingAlpha, toC.leavingAlpha, 0f)
        assertEquals(0f, toC.progress, 0f)
        assertEquals(now.leavingAlpha, fadeThroughFrame(toC, 0f).leavingAlpha, 0f)

        val backToA = tabSwitchStart(now, shown = "b", next = "a")
        assertNull(backToA.leavingId)
        assertEquals(split, backToA.progress, 0f)
    }

    /** b が浮かび上がる途中で c を押したら、b を今の不透明度と大きさから薄れさせる（等倍・不透明に跳ねない）。 */
    @Test
    fun switchingWhileTheEnteringTabAppears() {
        val now = fadeThroughFrame(fromA, (split + 1f) / 2)
        val toC = tabSwitchStart(now, shown = "b", next = "c")
        assertEquals("b", toC.leavingId)
        assertEquals(now.enteringAlpha, toC.leavingAlpha, 0f)
        assertEquals(now.enteringScale, toC.leavingScale, 0f)
        val first = fadeThroughFrame(toC, 0f)
        assertEquals(now.enteringAlpha, first.leavingAlpha, 0f)
        assertEquals(now.enteringScale, first.leavingScale, 0f)
    }

    /** 選んだタブが変わってから動きを始めるまでの 1 フレームも、始まりの見え方で描く（選んだタブを先に出さない）。 */
    @Test
    fun theFrameBeforeTheEffectRunsShowsTheStart() {
        val motion = TabSwitchMotion("a")
        val f = motion.frame(selected = "b", enabled = true)
        assertEquals("a", f.leavingId)
        assertEquals(1f, f.leavingAlpha, 0f)
        assertEquals(0f, f.enteringAlpha, 0f)
    }

    /** 途中で押されたときも、効果が動く前の 1 フレームは今の見え方から続ける。 */
    @Test
    fun theFrameBeforeTheEffectRunsContinuesAnInterruptedSwitch() {
        val motion = TabSwitchMotion("a")
        motion.shown = "b"
        motion.start = fromA
        runBlocking { motion.progress.snapTo((split + 1f) / 2) }
        val now = motion.frame(selected = "b", enabled = true)
        val next = motion.frame(selected = "c", enabled = true)
        assertEquals("b", next.leavingId)
        assertEquals(now.enteringAlpha, next.leavingAlpha, 0f)
        assertEquals(0f, next.enteringAlpha, 0f)
    }

    /** `tabTransition` が `none` なら、いつも選んだタブだけを描く。 */
    @Test
    fun disabledMotionIsAlwaysSettled() {
        val motion = TabSwitchMotion("a")
        assertEquals(TabSwitchFrame.SETTLED, motion.frame(selected = "b", enabled = false))
        assertEquals(TabSwitchFrame.SETTLED, motion.frame(selected = "a", enabled = false))
    }

    @Test
    fun settledMotionShowsOnlyTheSelectedTab() {
        assertEquals(TabSwitchFrame.SETTLED, TabSwitchMotion("a").frame(selected = "a", enabled = true))
    }
}
