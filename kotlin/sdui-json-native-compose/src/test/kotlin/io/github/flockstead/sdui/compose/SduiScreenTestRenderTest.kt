package io.github.flockstead.sdui.compose

import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsNode
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.state.ToggleableState
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.TouchInjectionScope
import androidx.compose.ui.test.click
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.longClick
import androidx.compose.ui.test.onLast
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performTextInputSelection
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.requestFocus
import androidx.compose.ui.text.TextRange
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.document.SduiDocument
import io.github.flockstead.sdui.core.testing.SduiScreenTest
import io.github.flockstead.sdui.core.testing.SduiScreenTestFailure
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

/**
 * 画面のテストの実行器（`SduiScreenTest`）は描かずに答えを出すので、レンダラと食い違っても自分では気づけない。共有の表
 * （`schema/samples/screen-tests/`）の画面を本物の描画で開き、同じ手順を指と文字の入力で行って、出ているノード・文字・`state`・
 * アプリに渡ったアクションが実行器と同じか、実行器が断る手順は描画でも何も起こさないかを比べる（iOS は `ScreenTestRenderTests`）。
 *
 * 角の丸みが角ごとに違う枠の中を押すには、本物の `Path` が要る（既定の描画の写しでは押した所が枠の外になる）。
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], qualifiers = "w900dp-h3000dp-mdpi")
class SduiScreenTestRenderTest {
    @get:Rule
    val rule = createComposeRule()

    private val differences = mutableListOf<String>()
    private var compared = 0

    /** まねずに止めた手順の種類。 */
    private val unmimicked = sortedSetOf<String>()

    @Test
    fun theRunnerAnswersLikeTheRenderer() {
        val dir = checkNotNull(System.getProperty("sdui.samplesDir")) { "sdui.samplesDir is not set" }
        val cases = JsonValue.parse(File(dir, "screen-tests/basic.json").readText())["cases"]?.arrayValue.orEmpty()
        var stage by mutableStateOf<ScreenTestStage?>(null)
        rule.setContent { stage?.let { key(it) { it.Content() } } }
        for (case in cases) {
            val name = case["name"]?.stringValue.orEmpty()
            val screen = checkNotNull(case["screen"]) { name }
            val test = checkNotNull(case["test"]) { name }
            if (NOT_DRAWN.any { name.startsWith(it) }) continue
            val result = runBlocking { SduiScreenTest.run(SduiDocument.parse(screen), test) }
            // 書き方の誤りで走らせないテストは比べない。
            if (result.failures.any { it.step < 0 }) continue
            val opened = ScreenTestStage(screen, test["given"])
            stage = opened
            settle()
            val steps = test["steps"]?.arrayValue.orEmpty()
            val states = play(opened, steps, result.failures) { step, message -> differences += "$name #$step $message" }
            compareStates(name, SduiDocument.parse(screen), test, steps, states)
        }
        assertEquals("", differences.joinToString("\n"))
        assertEquals("まねない手順の種類が変わった", UNMIMICKED, unmimicked)
        assertTrue("比べた所が少ない: $compared", compared >= MIN_COMPARED)
    }

    /** 描画の [states]（手順ごとの `state`）を確かめとして手順の間に挟み、実行器の `state` が手順ごとに同じかを見る。 */
    private fun compareStates(name: String, document: SduiDocument, test: JsonValue, steps: List<JsonValue>, states: List<JsonValue>) {
        val checked = states.flatMapIndexed { index, state ->
            listOf(steps[index], JsonValue.Object(mapOf("expect" to JsonValue.Object(mapOf("state" to state)))))
        }
        val result = runBlocking { SduiScreenTest.run(document, JsonValue.Object(test.objectValue.orEmpty() + ("steps" to JsonValue.Array(checked)))) }
        compared += states.size
        differences += result.failures.filter { it.step % 2 == 1 }.map { "$name #${it.step / 2} の後の state が描画と違う: ${it.message}" }
    }

    /**
     * 手順を順に行って比べ、手順ごとの後の `state` を返す。描画でまねられない手順が来たら、そこで止める（後の様子が揃わないため）。
     * 指す所が描かれていないのは違いとして出す。
     */
    private fun play(stage: ScreenTestStage, steps: List<JsonValue>, failures: List<SduiScreenTestFailure>, differ: (Int, String) -> Unit): List<JsonValue> {
        val states = mutableListOf<JsonValue>()
        var seen = 0
        for ((index, step) in steps.withIndex()) {
            val (kind, value) = step.objectValue?.entries?.singleOrNull() ?: return states
            val failed = failures.filter { it.step == index }
            val refused = failed.firstOrNull { it.check == SduiScreenTestFailure.Check.STEP }
            when (kind) {
                "expect" -> {
                    expect(stage, value, failed, seen) { differ(index, it) }
                    if (value["actions"] != null) seen = stage.calls.size
                }
                "env" -> {
                    stage.env = JsonValue.Object(stage.env.objectValue.orEmpty() + value.objectValue.orEmpty())
                    settle()
                }
                "data" -> return states
                else -> {
                    // 払い終えた山は何も描かず、下のノードが上がってくるので、払う所が無い。
                    if (refused?.message?.endsWith("残りのカードが無い") == true) return states
                    val before = stage.calls.size to stage.state
                    val done = operate(stage, kind, value)
                    settle()
                    if (refused == null && done != Done.YES) {
                        if (done == Done.NO_PLACE) differ(index, "実行器は動かしたが、描画では指す所が無い: ${step.canonicalJson}")
                        return states
                    }
                    if (refused != null && done == Done.YES) {
                        compared++
                        if (before != stage.calls.size to stage.state) {
                            differ(index, "実行器は断るが、描画では動いた: ${refused.message}")
                            return states
                        }
                    }
                }
            }
            states += stage.state
        }
        return states
    }

    /** 手順を指・文字の入力で行えたか。 */
    private enum class Done {
        YES,

        /** 指す先が描かれていない・その部品に打つ所が無い。 */
        NO_PLACE,

        /** このテストがまねない種類の手順（[unmimicked] に残す）。 */
        UNMIMICKED,
    }

    /** 手順を指・文字の入力で行う。 */
    private fun operate(stage: ScreenTestStage, kind: String, value: JsonValue): Done {
        val name = if (kind == "event") value["name"]?.stringValue.orEmpty() else kind
        val id = value.stringValue ?: value["id"]?.stringValue.orEmpty()
        val frame = stage.find(id)
        val what = if (name == "input") "input ${frame?.type ?: id}" else name
        if (what !in MIMICKED) {
            unmimicked += what
            return Done.UNMIMICKED
        }
        if (frame == null) return Done.NO_PLACE
        if (frame.bounds.isEmpty) {
            unmimicked += "大きさの無い ${frame.type}"
            return Done.UNMIMICKED
        }
        val at = frame.bounds.center
        val done = when (what) {
            "tap", "onTap" -> touch { click(at) }
            "onLongPress" -> touch { longClick(at) }
            "onSubmit" -> submit(frame.bounds)
            "swipe" -> touch {
                down(at)
                val dx = if (value["direction"]?.stringValue == "left") -1 else 1
                repeat(SWIPE_MOVES) { moveBy(Offset(dx * frame.bounds.width / SWIPE_MOVES, 0f)) }
                up()
            }
            "input textField" -> type(frame.bounds, value["value"])
            // 今と同じ値は、押さないのと同じ。
            else -> value["value"] is JsonValue.Bool && (value["value"] == on(at) || touch { click(at) })
        }
        return if (done) Done.YES else Done.NO_PLACE
    }

    private fun touch(block: TouchInjectionScope.() -> Unit): Boolean {
        // パネルなどの窓が出ていれば、いちばん上の窓を押す。
        rule.onAllNodes(isRoot()).onLast().performTouchInput(block)
        return true
    }

    /** toggle が今オンか。 */
    private fun on(at: Offset): JsonValue? = rule.onAllNodes(within(at)).fetchSemanticsNodes()
        .firstNotNullOfOrNull { it.config.getOrNull(SemanticsProperties.ToggleableState) }
        ?.let { JsonValue.Bool(it == ToggleableState.On) }

    private fun type(frame: Rect, value: JsonValue?): Boolean {
        val text = value?.stringValue ?: return false
        val fields = rule.onAllNodes(hasSetTextAction() and inside(frame))
        if (fields.fetchSemanticsNodes().size != 1) return false
        val shown = fields.fetchSemanticsNodes().single().config.getOrNull(SemanticsProperties.EditableText)?.text.orEmpty()
        // 違う所だけを選んで打つ（丸ごと入れ替えると、途中に打った改行が確定キーに見えない）。
        val head = text.commonPrefixWith(shown)
        val tail = text.drop(head.length).commonSuffixWith(shown.drop(head.length))
        val field = fields.onLast()
        field.requestFocus()
        field.performTextInputSelection(TextRange(head.length, shown.length - tail.length))
        field.performTextInput(text.substring(head.length, text.length - tail.length))
        return true
    }

    private fun submit(frame: Rect): Boolean {
        val field = rule.onAllNodes(hasSetTextAction() and inside(frame)).fetchSemanticsNodes().singleOrNull() ?: return false
        val action = field.config.getOrNull(SemanticsActions.OnImeAction)?.action ?: return false
        rule.runOnIdle { action() }
        return true
    }

    private fun expect(stage: ScreenTestStage, value: JsonValue, failed: List<SduiScreenTestFailure>, seen: Int, differ: (String) -> Unit) {
        fun failure(check: SduiScreenTestFailure.Check, target: String? = null) = failed.firstOrNull { it.check == check && (target == null || it.target == target) }
        for (check in listOf(SduiScreenTestFailure.Check.VISIBLE, SduiScreenTestFailure.Check.HIDDEN)) {
            for (id in value[check.rawValue]?.arrayValue.orEmpty().mapNotNull { it.stringValue }) {
                val failure = failure(check, id)
                if (failure != null && !failure.message.endsWith("出ていない") && !failure.message.endsWith("出ている")) continue
                compared++
                val shown = (check == SduiScreenTestFailure.Check.VISIBLE) == (failure == null)
                if ((stage.find(id) != null) != shown) differ("$id は、実行器では出て${if (shown) "いる" else "いない"}が、描画では違う")
            }
        }
        for ((id, want) in value["text"]?.objectValue.orEmpty()) {
            val text = want.stringValue
            val frame = stage.find(id)
            if (text == null || frame == null || failure(SduiScreenTestFailure.Check.TEXT, id) != null) continue
            compared++
            val drawn = rule.onAllNodes(hasText(text), useUnmergedTree = true).fetchSemanticsNodes().any { frame.bounds.covers(it) }
            if (!drawn) differ("$id の文字「$text」が描かれていない（${frame.text}）")
        }
        value["state"]?.takeIf { failure(SduiScreenTestFailure.Check.STATE) == null }?.let { want ->
            compared++
            if (!contains(stage.state, want)) differ("state が違う: ${want.canonicalJson} のはずが ${stage.state.canonicalJson}")
        }
        value["actions"]?.arrayValue?.takeIf { failure(SduiScreenTestFailure.Check.ACTIONS) == null }?.let { want ->
            compared++
            val got = stage.calls.drop(seen)
            // ページ送りの続きも、取得としては読み直しと同じに見える。
            val types = want.map { action -> action["type"]?.stringValue?.replace("loadMore", "reload") }
            if (got.map { it["type"]?.stringValue } != types) differ("アクションが違う: $types のはずが ${got.map { it.canonicalJson }}")
        }
    }

    /** アクションの列・値の動き・ゲートの待ちが終わるまで進める。 */
    private fun settle() {
        repeat(SETTLE_ROUNDS) {
            rule.waitForIdle()
            rule.mainClock.advanceTimeBy(SETTLE_MS)
        }
        rule.waitForIdle()
    }

    private fun within(at: Offset) = SemanticsMatcher("contains $at") { it.boundsInRoot.contains(at) }

    private fun inside(frame: Rect) = SemanticsMatcher("is inside $frame") { frame.covers(it) }

    private fun Rect.covers(node: SemanticsNode) = inflate(1f).contains(node.boundsInRoot.center)

    private fun contains(got: JsonValue?, want: JsonValue): Boolean =
        if (want is JsonValue.Object) want.fields.all { (key, value) -> contains(got?.get(key), value) } else (got ?: JsonValue.Null).strictlyEquals(want)

    private companion object {
        /** 比べる所の数の下限（まねる所を減らして、何も比べずに緑になるのを防ぐ）。 */
        const val MIN_COMPARED = 330

        /** 指と文字でまねる手順。 */
        val MIMICKED = setOf("tap", "onTap", "onLongPress", "onSubmit", "swipe", "input textField", "input toggle")

        /**
         * まねない手順。最初に出た所でその事例を止める。選ぶ・動かす入力は、値が入るかを描画と同じコアの関数
         * （`Picker.select`・`Slider.snap`・`Pager.settle`・`Calendar.isSelectable` など）で決めるので、ここでは比べない。
         */
        val UNMIMICKED = sortedSetOf(
            "input button", "input calendar", "input datePicker", "input navigation.search", "input pager", "input picker", "input slider",
            "menu", "onBlur", "onChange", "onDismiss", "onRefresh", "onReorder", "reorder", "swipeAction", "大きさの無い image",
        )
        const val SWIPE_MOVES = 10
        const val SETTLE_ROUNDS = 3
        const val SETTLE_MS = 600L

        /** 描画で比べないテスト。 */
        val NOT_DRAWN = listOf(
            // 結果を返し続ける遷移は、描画では止まらない（人が画面を閉じるたびに 1 回進む）。
            "onResult の中の navigate が結果を返し続けるなら",
            // given.state を正規等価なキーに重ねるのは実行器の書式の決まり。
            "id と state のキーはコードポイントで比べる",
            // id の指し方（つないだ名前・`[0]` で終わる id）の決まり。描画のノードの名前とは 1 対 1 に対応しない。
            "同じ部品を 2 回使う画面",
            "項目の番号の読み方の端",
            // バーはアプリの骨格が描く（SduiView は描かない）。
            "ナビゲーションのバーのボタンは id で",
            // 描画は開いてすぐ読み込み中になる。読み直しも、ハンドラを通さず本当に取得する。
            "event と env の手順。画面の data は読み込む前",
            "reload・loadMore は取得をせず",
        )
    }
}
