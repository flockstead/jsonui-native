package io.github.flockstead.sdui.core.data

import kotlinx.coroutines.delay
import kotlin.time.Duration.Companion.seconds
import kotlin.time.TimeSource

/** `refreshInterval`（11.3 節）の時を測る時計。[SduiDataSources] が使う（テストでは差し替える）。 */
internal interface SduiRefreshClock {
    /** 今の時刻（秒）。戻らない時計で測る（端末の時刻を変えても変わらない）。端末が眠っている間は進めない（iOS の `SuspendingClock` と同じ）。 */
    fun now(): Double

    /** [seconds] 秒待つ。取り消されたら `CancellationException` で抜ける。 */
    suspend fun sleep(seconds: Double)
}

/** 端末の戻らない時計（`TimeSource.Monotonic`。Android では眠っている間を数えない `System.nanoTime` と、`delay` の uptime）。 */
internal class SduiSystemRefreshClock : SduiRefreshClock {
    private val origin = TimeSource.Monotonic.markNow()

    override fun now(): Double = origin.elapsedNow().inWholeNanoseconds / 1e9

    override suspend fun sleep(seconds: Double) {
        delay(seconds.coerceAtLeast(0.0).seconds)
    }
}
