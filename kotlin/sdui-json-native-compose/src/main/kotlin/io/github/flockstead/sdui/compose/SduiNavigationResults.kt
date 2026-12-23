package io.github.flockstead.sdui.compose

import androidx.compose.runtime.ProvidableCompositionLocal
import androidx.compose.runtime.Stable
import androidx.compose.runtime.staticCompositionLocalOf
import io.github.flockstead.sdui.core.document.SduiNavigationStack

/**
 * 画面の遷移のホストの 1 項目の画面が、開いた画面から返った結果を受け取る口（仕様 1.5 節）。
 * `SduiView` が [LocalSduiNavigationResults] から読み、届いたら `navigate` の `onResult` をその画面のモデルで実行する。
 * 画面の遷移を自前で描くアプリが、自分の履歴（[SduiNavigationStack]）の結果を渡すのにも使える。
 */
@Stable
public interface SduiNavigationResults {
    /** この画面への受け取っていない結果があるか。Compose の状態として読む（変わったら読み直す）。 */
    public val hasPending: Boolean

    /** この画面への受け取っていない結果を受け取る（履歴から消す）。無ければ `null`。 */
    public fun take(): SduiNavigationStack.ResultDelivery?
}

/** `SduiView` が結果を受け取る口。既定は `null`（受け取らない）。入れ子の `SduiView` には渡さない。 */
public val LocalSduiNavigationResults: ProvidableCompositionLocal<SduiNavigationResults?> =
    staticCompositionLocalOf { null }
