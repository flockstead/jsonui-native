package io.github.flockstead.jsonui.example

import kotlinx.coroutines.flow.MutableStateFlow

/**
 * アプリが持っていて、画面とタブの式の `env` に入れる数（iOS の `AppCounts` と同じ）。画面をまたぐ値なので、画面の JSON ではなく
 * アプリが持つ。本物のアプリでは、カートの点数・未読の件数などをサーバの答えからここに入れる。
 */
internal data class AppCounts(
    /** カートの点数（`env.cartCount`。タブのバッジと、カートの画面の `reloadOn`）。 */
    val cartCount: Int = 0,
) {
    companion object {
        /** アプリに 1 つの、今の数。 */
        val current: MutableStateFlow<AppCounts> = MutableStateFlow(AppCounts())
    }
}
