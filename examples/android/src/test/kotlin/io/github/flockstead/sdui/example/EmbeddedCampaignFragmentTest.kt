package io.github.flockstead.sdui.example

import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.AndroidComposeTestRule
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * 既存の Fragment のアプリに sdui-json-native の画面を 1 つ入れる見本（[EmbeddedCampaignActivity]。#893）を、本物の Fragment の履歴で確かめる。
 * iOS は `UIKitHostingTests` が同じ JSON（`embedded-campaign.json`）で見る。
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
// ← の読み上げ（「戻る」）を日本語の文字列で引くため、ja で動かす。
@Config(sdk = [34], qualifiers = "ja-w360dp-h800dp-port-hdpi")
class EmbeddedCampaignFragmentTest {
    @get:Rule
    val rule = createAndroidComposeRule<EmbeddedCampaignActivity>()

    /**
     * 積んだ JSON の画面の `navigation` のタイトルとボタンが Material 3 のトップバーに出て、バーのボタンを押すと JSON の `onTap` が走る。
     * 画面の中のボタンの `back`（`result` 付き）で、Fragment の履歴が 1 つ戻り、開いた画面に結果が届く。
     */
    @Test
    fun jsonScreenInFragmentShowsItsBarAndReturnsTheResult() {
        rule.onNodeWithText("まだ応募していません").assertExists()
        rule.onNodeWithText("キャンペーンを開く").performClick()
        waitFor { rule.onAllNodesWithTextCount("キャンペーン") > 0 }
        assertEquals(1, rule.activity.supportFragmentManager.backStackEntryCount)
        rule.onNodeWithContentDescription("共有").performClick()
        waitFor { rule.onAllNodesWithTextCount("共有しました") > 0 }

        rule.onNodeWithText("応募する").performClick()
        waitFor { rule.onAllNodesWithTextCount("応募しました（winter）") > 0 }
        assertEquals(0, rule.activity.supportFragmentManager.backStackEntryCount)
    }

    /** ← は結果を返さずに戻る（仕様 1.5 節。`result` の無い戻り方では返さない）。 */
    @Test
    fun backArrowReturnsWithoutResult() {
        rule.onNodeWithText("キャンペーンを開く").performClick()
        waitFor { rule.onAllNodesWithTextCount("キャンペーン") > 0 }
        rule.onNodeWithContentDescription("戻る").performClick()
        waitFor { rule.onAllNodesWithTextCount("まだ応募していません") > 0 }
        assertEquals(0, rule.activity.supportFragmentManager.backStackEntryCount)
    }

    /** 作り直し（回転など）でも、返った結果と、開いた JSON の画面とその state が残る。 */
    @Test
    fun recreationKeepsTheResultAndTheOpenScreen() {
        rule.onNodeWithText("キャンペーンを開く").performClick()
        waitFor { rule.onAllNodesWithTextCount("キャンペーン") > 0 }
        rule.onNodeWithContentDescription("共有").performClick()
        waitFor { rule.onAllNodesWithTextCount("共有しました") > 0 }
        rule.activityRule.scenario.recreate()
        waitFor { rule.onAllNodesWithTextCount("共有しました") > 0 }
        rule.onNodeWithText("応募する").performClick()
        waitFor { rule.onAllNodesWithTextCount("応募しました（winter）") > 0 }
        rule.activityRule.scenario.recreate()
        waitFor { rule.onAllNodesWithTextCount("応募しました（winter）") > 0 }
    }

    private fun AndroidComposeTestRule<*, *>.onAllNodesWithTextCount(text: String): Int = onAllNodes(hasText(text)).fetchSemanticsNodes().size

    /** Fragment の入れ替えはメインの Looper で走るので、毎回 idle にしてから見る（.claude/rules/ui-tests.md）。 */
    private fun waitFor(condition: () -> Boolean) {
        val deadline = System.currentTimeMillis() + 5_000
        while (System.currentTimeMillis() < deadline) {
            rule.waitForIdle()
            if (condition()) return
            Thread.sleep(20)
        }
        rule.waitForIdle()
        assertTrue("時間切れ", condition())
    }
}
