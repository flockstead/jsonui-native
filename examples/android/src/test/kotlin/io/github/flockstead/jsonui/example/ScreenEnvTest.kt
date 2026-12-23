package io.github.flockstead.jsonui.example

import io.github.flockstead.jsonui.core.JsonValue
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * 公開画面の `env`（[publishedEnv]）。見本の画面の `reloadOn` が見張る `env` の値は、アプリが画面の `env` に入れていないと
 * 変わらず、取り直さない（#792：カートのタブの裏で `env.cartCount` が変わっても、カートが空のままだった）。
 */
class ScreenEnvTest {
    @Test
    fun cartCountIsInTheScreenEnv() {
        assertEquals(JsonValue.Number(2.0), publishedEnv(JsonValue.Null, AppCounts(cartCount = 2))["cartCount"])
        assertEquals(JsonValue.Number(0.0), publishedEnv(JsonValue.Null)["cartCount"])
    }
}
