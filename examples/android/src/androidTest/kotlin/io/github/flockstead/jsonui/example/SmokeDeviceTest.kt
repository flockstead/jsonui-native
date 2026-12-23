package io.github.flockstead.jsonui.example

import android.app.Activity
import android.os.Build
import android.util.Log
import androidx.activity.ComponentActivity
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasScrollToNodeAction
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onLast
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollToNode
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.runner.lifecycle.ActivityLifecycleMonitorRegistry
import androidx.test.runner.lifecycle.Stage
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.RuleChain
import org.junit.runner.RunWith

/**
 * 煙テスト：エディタの見本（`tools/editor/samples`）の画面を、公開画面の一覧から 1 つずつ開いて戻る（#1143）。
 * 開いて落ちない（プロセスが死なない・止まらない）こと、画面を読めることを見る。見た目・操作は見ない（スクショのテストと端末のテストが見る）。
 *
 * apksim（Android CLI の、エミュレータを使わずに最新の Android のフレームワークを Mac の上で動かす機能）で回す
 * （`scripts/ci-android-apksim.sh`）。最新の OS の本物のフレームワークで全画面を開くのはここだけ。エミュレータの端末のテスト
 * （`scripts/ci-android-device.sh`）からは外す（同じ Mac の時間を増やさない）。
 *
 * 引数 `jsonuiExpectSdk` があれば、走っている端末の API がそれと同じかを先に確かめる（同じ Mac のほかのエミュレータで回っていないか）。
 */
@RunWith(AndroidJUnit4::class)
class SmokeDeviceTest {
    private val compose = createAndroidComposeRule<MainActivity>()

    // 見本は 100 画面を超える。1 画面に数秒かかっても収まるように。
    @get:Rule
    val rules: RuleChain = deviceTestRules(compose, timeoutMinutes = 20)

    @Test
    fun everySampleScreenOpens() {
        InstrumentationRegistry.getArguments().getString(EXPECT_SDK)?.toIntOrNull()?.let { expected ->
            assertEquals("走っている端末の API（${Build.MODEL}）", expected, Build.VERSION.SDK_INT)
        }
        val names = sampleScreenNames()
        assertTrue("見本の画面が見つからない（テストの APK のアセット）", names.size > 50)
        Log.i(TAG, "screens=${names.size} sdk=${Build.VERSION.SDK_INT} model=${Build.MODEL}")

        openSample(compose, PUBLISHED_TITLE)
        val unreadable = mutableListOf<String>()
        names.forEachIndexed { index, name ->
            Log.i(TAG, "open ${index + 1}/${names.size} $name")
            backToList()
            compose.onAllNodes(hasScrollToNodeAction()).onLast().performScrollToNode(hasText(name) and hasClickAction())
            compose.first(hasText(name) and hasClickAction()).performClick()
            val error = hasText("$name を読めませんでした", substring = true)
            compose.waitFor("「$name」を開く", timeoutMillis = 30_000) {
                compose.exists(hasTestTag(publishedScreenTag(name))) || compose.exists(error)
            }
            if (compose.exists(error)) unreadable += name
            // 開いた直後の取得・アニメーションを少し進める（Compose の時計。データソースの読み込み・appear のアクションが動く）。
            compose.mainClock.advanceTimeBy(1_000)
            compose.waitForIdle()
        }
        Log.i(TAG, "done ${names.size} screens, unreadable=$unreadable")
        assertTrue("読めなかった画面: $unreadable", unreadable.isEmpty())
    }

    /** 公開画面の一覧（「読み直す」のある画面）に戻る。画面がシート・ダイアログを出していても、戻るを何度か押す。 */
    private fun backToList() {
        val list = hasText("読み直す") and hasClickAction()
        repeat(4) {
            if (compose.exists(list)) return
            pressBack()
            runCatching { compose.waitFor("公開画面の一覧に戻る", timeoutMillis = 5_000) { compose.exists(list) } }
        }
        // 一覧の手前（最初の画面）まで戻ったら、一覧を開き直す。
        if (!compose.exists(list)) openSample(compose, PUBLISHED_TITLE)
        compose.waitFor("公開画面の一覧に戻る") { compose.exists(list) }
    }

    /** システムの戻る（予測型の戻ると同じ口）。主スレッドで、前にいる Activity の戻るを呼ぶ（空くのは待たない）。 */
    private fun pressBack() {
        InstrumentationRegistry.getInstrumentation().runOnMainSync {
            val resumed: Collection<Activity> = ActivityLifecycleMonitorRegistry.getInstance().getActivitiesInStage(Stage.RESUMED)
            (resumed.firstOrNull() as? ComponentActivity)?.onBackPressedDispatcher?.onBackPressed()
        }
    }

    /** テストの APK のアセットにある見本の画面の名前（`<アプリ>/<画面>.json`。名前順）。 */
    private fun sampleScreenNames(): List<String> {
        val assets = InstrumentationRegistry.getInstrumentation().context.assets
        return assets.list("").orEmpty()
            .flatMap { dir -> assets.list(dir).orEmpty().filter { it.endsWith(".json") }.map { it.removeSuffix(".json") } }
            .filter(::isPublishedScreenName)
            .distinct()
            .sorted()
    }

    private companion object {
        const val TAG = "JsonUISmoke"
        const val EXPECT_SDK = "jsonuiExpectSdk"
        const val PUBLISHED_TITLE = "Web エディタで公開した画面"
    }
}
