package io.github.flockstead.sdui.compose

import androidx.compose.runtime.ProvidableCompositionLocal
import androidx.compose.runtime.compositionLocalOf

/**
 * コンポジションに残している画面が、利用者に見えているか（仕様 1.1・11・13 節）。画面の遷移のホストが [LocalSduiScreenVisibility] で
 * `SduiView` に渡す。コンポジションから外す画面には要らない（外れれば消えたとみなす）。
 */
public enum class SduiScreenVisibility {
    /** 見えている。 */
    SHOWN,

    /** 上にシートなどの画面が乗っている（後ろに見えている）。動画だけを止める。 */
    OVERLAID,

    /**
     * 残しているだけで見えていない（選んでいないタブ）。`onDisappear` を走らせ、データソース・動画・`env.now` を止める。見えるように
     * なったら `onAppear` を走らせて続きから始める（`state` と読んだデータは残す）。iOS の `TabView` と同じ。
     */
    HIDDEN,
}

/** `SduiView` が見えているか。既定は見えている。 */
public val LocalSduiScreenVisibility: ProvidableCompositionLocal<SduiScreenVisibility> =
    compositionLocalOf { SduiScreenVisibility.SHOWN }
