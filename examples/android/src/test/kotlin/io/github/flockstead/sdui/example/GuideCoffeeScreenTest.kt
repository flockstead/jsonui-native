package io.github.flockstead.sdui.example

import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowToast

/** 利用ガイドの「1 画面の完成形」（`docs/guide/complete-example.md`）のコードが、そのまま動くこと。iOS は `GuideCoffeeScreenTests`。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w360dp-h800dp-port-mdpi")
class GuideCoffeeScreenTest {
    @get:Rule
    val rule = createComposeRule()

    @Test
    fun showsTheProductAndAddsItToTheCart() {
        rule.setContent { GuideCoffeeScreen(productId = "p-1") }
        // 取ってきた値が出る。
        for (text in listOf("深煎りブレンド", "¥680")) {
            waitUntil({ "「$text」が出ない" }) { rule.onAllNodes(hasText(text)).fetchSemanticsNodes().isNotEmpty() }
        }
        // 押すと request が走り、その結果がアプリの知らせに届く。
        rule.onNodeWithText("カートに入れる").performClick()
        waitForToast("カートに入れました（1 点）")
        rule.onNodeWithText("レビューを見る").performClick()
        waitForToast("reviews を開きます")
    }

    private fun waitForToast(text: String) =
        waitUntil({ "知らせ「$text」が出ない（最後の知らせ: ${ShadowToast.getTextOfLatestToast()}）" }) { ShadowToast.getTextOfLatestToast() == text }

    /** `rule.waitUntil` は意味の木を読まない条件だとアクションの列を進めないので、毎回 `waitForIdle` で Looper を回す（`SampleFlowTest` と同じ）。 */
    private fun waitUntil(message: () -> String, condition: () -> Boolean) {
        val deadline = System.currentTimeMillis() + TIMEOUT_MILLIS
        while (true) {
            rule.waitForIdle()
            if (condition()) return
            if (System.currentTimeMillis() > deadline) throw AssertionError(message())
            Thread.sleep(STEP_MILLIS)
        }
    }

    private companion object {
        const val TIMEOUT_MILLIS = 20_000L
        const val STEP_MILLIS = 20L
    }
}
