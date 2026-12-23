package io.github.flockstead.jsonui.compose

import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.lifecycle.ViewModelStore
import androidx.lifecycle.ViewModelStoreOwner
import androidx.lifecycle.viewmodel.compose.LocalViewModelStoreOwner
import io.github.flockstead.jsonui.core.action.JsonUIActionHandler
import io.github.flockstead.jsonui.core.action.JsonUIActionResult
import io.github.flockstead.jsonui.core.document.JsonUIAction
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import kotlinx.coroutines.CompletableDeferred
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * 画面の寿命（#63）: 上に画面を積んで `JsonUIView` がコンポジションから外れても、`state` と実行中のアクション列を残す
 * （iOS と同じ）。持ち主（ViewModelStoreOwner）が破棄されたら列を取り消す。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class JsonUIScreenLifetimeTest {
    @get:Rule
    val rule = createComposeRule()

    /** 押すと、アプリの処理（track "wait"）を待ってから n を 1 にし、track "after" を送る。 */
    private val document = JsonUIDocument.parse(SAME_JSON)

    /** アプリの処理（track "wait"）が待つもの。呼ばれたときのものを待つ。 */
    private var gate = CompletableDeferred<Unit>()
    private val tracked = mutableListOf<String>()
    private val handler = JsonUIActionHandler { action ->
        val name = (action as? JsonUIAction.Track)?.name?.stringValue
        if (name == "wait") {
            val waiting = gate
            waiting.await()
        }
        name?.let { tracked += it }
        JsonUIActionResult.Handled()
    }

    /** Navigation Compose と同じく、前の画面を外して（保存できる状態は残して）上の画面を出す。 */
    @Test
    fun stateAndRunningActionsSurviveLeavingTheComposition() {
        var screen by mutableStateOf("first")
        rule.setContent {
            val saveable = rememberSaveableStateHolder()
            JsonUIConfiguration(actionHandler = handler) {
                saveable.SaveableStateProvider(screen) {
                    if (screen == "first") JsonUIView(document) else BasicText("second")
                }
            }
        }
        rule.onNodeWithText("go").performClick()
        rule.waitForIdle()
        // アプリの処理を待っている間に、上に画面を積む。
        rule.runOnIdle { screen = "second" }
        rule.onNodeWithText("second").assertExists()
        // 待っていた処理が終わる。列は取り消されずに続く。
        rule.runOnIdle { gate.complete(Unit) }
        rule.waitForIdle()
        assertEquals(listOf("wait", "after"), tracked)
        // 戻ると、続きで書いた state を描く（初めの値に戻らない）。
        rule.runOnIdle { screen = "first" }
        rule.onNodeWithText("n=1").assertExists()
    }

    /** 持ち主が破棄されたら（履歴から外れた）、実行中の列を取り消す。 */
    @Test
    fun clearingTheOwnerCancelsRunningActions() {
        val owner = object : ViewModelStoreOwner {
            override val viewModelStore = ViewModelStore()
        }
        rule.setContent {
            CompositionLocalProvider(LocalViewModelStoreOwner provides owner) {
                JsonUIConfiguration(actionHandler = handler) { JsonUIView(document) }
            }
        }
        rule.onNodeWithText("go").performClick()
        rule.waitForIdle()
        rule.runOnIdle { owner.viewModelStore.clear() }
        rule.runOnIdle { gate.complete(Unit) }
        rule.waitForIdle()
        assertEquals(emptyList<String>(), tracked)
        rule.onNodeWithText("n=0").assertExists()
    }

    /** 状態を保存せずに外れたら（`if` で消した。iOS でビューが階層から外れたのと同じ）、実行中の列を取り消す。 */
    @Test
    fun removingWithoutSavingCancelsRunningActions() {
        var shown by mutableStateOf(true)
        rule.setContent {
            JsonUIConfiguration(actionHandler = handler) {
                if (shown) JsonUIView(document) else BasicText("gone")
            }
        }
        rule.onNodeWithText("go").performClick()
        rule.waitForIdle()
        rule.runOnIdle { shown = false }
        rule.onNodeWithText("gone").assertExists()
        rule.runOnIdle { gate.complete(Unit) }
        rule.waitForIdle()
        assertEquals(emptyList<String>(), tracked)
        // 出し直すと、初めから描く。
        rule.runOnIdle { shown = true }
        rule.onNodeWithText("n=0").assertExists()
    }

    /** 同じ内容のドキュメント（パースし直したもの）なら続け、別の内容に替えたら列を取り消して初めから描く。 */
    @Test
    fun equalDocumentsKeepTheModelAndOtherDocumentsReplaceIt() {
        var current by mutableStateOf(document)
        rule.setContent {
            JsonUIConfiguration(actionHandler = handler) { JsonUIView(current) }
        }
        rule.onNodeWithText("go").performClick()
        rule.waitForIdle()
        // 同じ JSON をパースし直したものに替えても、待っている列は続く。
        rule.runOnIdle { current = JsonUIDocument.parse(SAME_JSON) }
        rule.runOnIdle { gate.complete(Unit) }
        rule.waitForIdle()
        assertEquals(listOf("wait", "after"), tracked)
        rule.onNodeWithText("n=1").assertExists()

        // 待っている間に別の内容のドキュメントに替えると、列を取り消す。
        gate = CompletableDeferred()
        rule.onNodeWithText("go").performClick()
        rule.waitForIdle()
        rule.runOnIdle { current = JsonUIDocument.parse(SAME_JSON.replace("n=", "count=")) }
        rule.runOnIdle { gate.complete(Unit) }
        rule.waitForIdle()
        assertEquals(listOf("wait", "after"), tracked)
        rule.onNodeWithText("count=0").assertExists()
    }

    private companion object {
        /** [document] と同じ JSON。 */
        val SAME_JSON = """
        {"version": 1, "state": {"n": 0}, "body": {"type": "column", "children": [
          {"type": "text", "props": {"text": "n=${'$'}{state.n}"}},
          {"type": "button", "props": {"title": "go"}, "onTap": [
            {"type": "track", "name": "wait"},
            {"type": "setState", "path": "n", "value": 1},
            {"type": "track", "name": "after"}
          ]}
        ]}}
        """
    }
}
