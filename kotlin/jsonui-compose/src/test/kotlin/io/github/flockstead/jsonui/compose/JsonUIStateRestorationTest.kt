package io.github.flockstead.jsonui.compose

import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.junit4.StateRestorationTester
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.lifecycle.ViewModelStore
import androidx.lifecycle.ViewModelStoreOwner
import androidx.lifecycle.viewmodel.compose.LocalViewModelStoreOwner
import io.github.flockstead.jsonui.core.JsonUIIssue
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * プロセスの作り直しで `state` を戻す（仕様 2.1 節、#78）。ViewModel（画面のモデル）も消えた後に、保存した状態から作り直す。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class JsonUIStateRestorationTest {
    @get:Rule
    val rule = createComposeRule()

    private fun document(initial: Int, label: String = "n=", extra: String = "") = JsonUIDocument.parse(
        """
        {"version": 1, "state": {"n": $initial, "name": "たろう❤️"$extra}, "body": {"type": "column", "children": [
          {"type": "text", "props": {"text": "$label${'$'}{state.n} ${'$'}{state.name}"}},
          {"type": "button", "props": {"title": "add"}, "onTap": {"type": "setState", "path": "n", "value": "${'$'}{state.n + 1}"}}
        ]}}
        """,
    )

    private class Owner : ViewModelStoreOwner {
        override val viewModelStore = ViewModelStore()
    }

    @Test
    fun stateComesBackAfterTheProcessIsRecreated() {
        val tester = StateRestorationTester(rule)
        var owner = Owner()
        tester.setContent {
            CompositionLocalProvider(LocalViewModelStoreOwner provides owner) {
                JsonUIConfiguration { JsonUIView(document(0)) }
            }
        }
        rule.onNodeWithText("add").performClick()
        rule.onNodeWithText("add").performClick()
        rule.onNodeWithText("n=2 たろう❤️").assertExists()
        // プロセスが消えた: ViewModel も消え、保存した状態だけが残る。
        rule.runOnIdle {
            owner.viewModelStore.clear()
            owner = Owner()
        }
        tester.emulateSavedInstanceStateRestore()
        rule.onNodeWithText("n=2 たろう❤️").assertExists()
    }

    /** サーバが画面を変えた（初めの state が違う）ときは、前の値を戻さず、初めから描く（報告しない）。 */
    @Test
    fun aChangedDocumentStartsFromItsInitialState() {
        val tester = StateRestorationTester(rule)
        val issues = mutableListOf<JsonUIIssue>()
        var owner = Owner()
        var initial = 0
        tester.setContent {
            CompositionLocalProvider(LocalViewModelStoreOwner provides owner) {
                JsonUIConfiguration(issueReporter = { issues += it }) { JsonUIView(document(initial)) }
            }
        }
        rule.onNodeWithText("add").performClick()
        rule.onNodeWithText("n=1 たろう❤️").assertExists()
        rule.runOnIdle {
            owner.viewModelStore.clear()
            owner = Owner()
            initial = 10
        }
        tester.emulateSavedInstanceStateRestore()
        rule.onNodeWithText("n=10 たろう❤️").assertExists()
        assertEquals(emptyList<JsonUIIssue>(), issues)
    }

    /**
     * 上に画面を積んだ（前の画面は外れて保存された）後でプロセスが消えても、戻ると state が戻る。
     * 外れるときの保存は、`JsonUIView` の後始末より後に走るので、保存の登録を外すのを遅らせている。
     */
    @Test
    fun stateComesBackWhenTheProcessDiesWhileAnotherScreenIsOnTop() {
        val tester = StateRestorationTester(rule)
        var owner = Owner()
        var screen by mutableStateOf("first")
        tester.setContent {
            val saveable = rememberSaveableStateHolder()
            CompositionLocalProvider(LocalViewModelStoreOwner provides owner) {
                JsonUIConfiguration {
                    saveable.SaveableStateProvider(screen) {
                        if (screen == "first") JsonUIView(document(0)) else BasicText("second")
                    }
                }
            }
        }
        rule.onNodeWithText("add").performClick()
        rule.onNodeWithText("n=1 たろう❤️").assertExists()
        rule.runOnIdle { screen = "second" }
        rule.onNodeWithText("second").assertExists()
        rule.runOnIdle {
            owner.viewModelStore.clear()
            owner = Owner()
        }
        tester.emulateSavedInstanceStateRestore()
        rule.onNodeWithText("second").assertExists()
        rule.runOnIdle { screen = "first" }
        rule.onNodeWithText("n=1 たろう❤️").assertExists()
    }

    /** 回転（ViewModel は残る）でドキュメントが替わったら、初めの state が同じでも前の値を戻さない（仕様 2.1 節）。 */
    @Test
    fun aDocumentReplacedOnRotationStartsFromItsInitialState() {
        val tester = StateRestorationTester(rule)
        val owner = Owner()
        var label = "n="
        tester.setContent {
            CompositionLocalProvider(LocalViewModelStoreOwner provides owner) {
                JsonUIConfiguration { JsonUIView(document(0, label)) }
            }
        }
        rule.onNodeWithText("add").performClick()
        rule.onNodeWithText("n=1 たろう❤️").assertExists()
        rule.runOnIdle { label = "count=" }
        tester.emulateSavedInstanceStateRestore()
        rule.onNodeWithText("count=0 たろう❤️").assertExists()
    }

    /** 保存の上限（65,536 バイト）を超える state は保存せず、報告する（保存のたびに重ねず、画面ごとに 1 回）。 */
    @Test
    fun aTooLargeStateIsReportedOnce() {
        val tester = StateRestorationTester(rule)
        val issues = mutableListOf<JsonUIIssue>()
        val owner = Owner()
        // "あ" は UTF-8 で 3 バイト。22,000 字で上限を超える。
        val big = ", \"big\": \"" + "あ".repeat(22_000) + "\""
        tester.setContent {
            CompositionLocalProvider(LocalViewModelStoreOwner provides owner) {
                JsonUIConfiguration(issueReporter = { issues += it }) { JsonUIView(document(0, extra = big)) }
            }
        }
        rule.onNodeWithText("add").performClick()
        rule.onNodeWithText("n=1 たろう❤️").assertExists()
        tester.emulateSavedInstanceStateRestore()
        tester.emulateSavedInstanceStateRestore()
        rule.onNodeWithText("n=1 たろう❤️").assertExists()
        rule.waitForIdle()
        assertEquals(listOf("invalidState@state"), issues.map { it.key })
    }
}
