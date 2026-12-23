package io.github.flockstead.jsonui.compose

import androidx.compose.runtime.ProvidableCompositionLocal
import androidx.compose.runtime.Stable
import androidx.compose.runtime.staticCompositionLocalOf
import io.github.flockstead.jsonui.core.document.JsonUINavigationStack

/**
 * 画面の遷移のホストの 1 項目の画面が、開いた画面から返った結果を受け取る口（仕様 1.5 節）。
 * `JsonUIView` が [LocalJsonUINavigationResults] から読み、届いたら `navigate` の `onResult` をその画面のモデルで実行する。
 * 画面の遷移を自前で描くアプリが、自分の履歴（[JsonUINavigationStack]）の結果を渡すのにも使える。
 */
@Stable
public interface JsonUINavigationResults {
    /** この画面への受け取っていない結果があるか。Compose の状態として読む（変わったら読み直す）。 */
    public val hasPending: Boolean

    /** この画面への受け取っていない結果を受け取る（履歴から消す）。無ければ `null`。 */
    public fun take(): JsonUINavigationStack.ResultDelivery?
}

/** `JsonUIView` が結果を受け取る口。既定は `null`（受け取らない）。入れ子の `JsonUIView` には渡さない。 */
public val LocalJsonUINavigationResults: ProvidableCompositionLocal<JsonUINavigationResults?> =
    staticCompositionLocalOf { null }
