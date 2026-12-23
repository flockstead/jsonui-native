package io.github.flockstead.jsonui.compose

import io.github.flockstead.jsonui.core.component.JsonUIComponent
import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * 繰り返す動き（`skeleton` の明滅・`progress` の終わりの見えない形）の数え始め（仕様 13 節）。両 OS とも時計で数え、出た時刻の違う
 * 部品もそろって動く。明るさの式そのものはコアの表（`skeleton/pulse.json`）で確かめる。
 */
class JsonUIClockPhaseTest {
    private fun opacity(uptimeMillis: Long): Double =
        JsonUIComponent.Skeleton.pulseOpacity(jsonUIClockPhaseMillis(uptimeMillis, 1_600) / 1000.0, reduceMotion = false)

    /** 時計は 1 周の中に収め、周の境目で明るさが跳ばない。 */
    @Test
    fun theClockWrapsWithinOnePeriod() {
        assertEquals(0.0, jsonUIClockPhaseMillis(0, 1_600), 0.0)
        assertEquals(1_599.0, jsonUIClockPhaseMillis(1_599, 1_600), 0.0)
        assertEquals(0.0, jsonUIClockPhaseMillis(1_600, 1_600), 0.0)
        assertEquals(1_199.0, jsonUIClockPhaseMillis(2_399, 1_200), 0.0)
        assertEquals(opacity(1_599), opacity(1_601), 1e-4)
    }

    /** 長く動いた端末（起動から 100 日）でも、同じ位相なら起動直後と同じ明るさ（倍精度の桁を落とさない）。 */
    @Test
    fun aLongUptimeKeepsThePhase() {
        val days = 100L * 24 * 60 * 60 * 1000
        val aligned = days - days % 1_600
        for (offset in listOf(0L, 400L, 800L, 1_200L)) {
            assertEquals(opacity(offset), opacity(aligned + offset), 1e-12)
        }
    }

    /** 明るさは時計の位相だけで決まる（0.8 秒で一番暗く、1.6 秒で戻る）。 */
    @Test
    fun theOpacityFollowsTheClock() {
        assertEquals(1.0, opacity(0), 1e-12)
        assertEquals(0.4, opacity(800), 1e-12)
        assertEquals(1.0, opacity(1_600), 1e-12)
    }

    /** 1 周が 0 以下なら動かさない（0 で割らない）。 */
    @Test
    fun aNonPositivePeriodStaysStill() {
        assertEquals(0.0, jsonUIClockPhaseMillis(12_345, 0), 0.0)
        assertEquals(0.0, jsonUIClockPhaseMillis(12_345, -1), 0.0)
    }
}
