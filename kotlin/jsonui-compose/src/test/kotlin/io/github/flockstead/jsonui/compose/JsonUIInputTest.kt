package io.github.flockstead.jsonui.compose

import io.github.flockstead.jsonui.core.JsonPath
import io.github.flockstead.jsonui.core.JsonUIIssue
import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.action.JsonUIActionRunner
import io.github.flockstead.jsonui.core.component.JsonUIComponent
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** 入力（`textField`・`toggle`）の、受け付けの判定と Store への書き込み（仕様 13.1 節。SwiftUI の `JsonUIInputTests` と同じ項目）。 */
class JsonUIInputTest {
    private val field = JsonUIComponent.TextField(bind = JsonPath.of("state", "text"), maxLength = 3)

    /** 受け付けたら書き、表示はそのまま（null）。受け付けなければ書かず、表示を今の値に戻す。 */
    private fun accept(input: String, current: String, composing: Boolean = false): Pair<String?, List<String>> {
        val written = mutableListOf<String>()
        return acceptInput(input, field, current, composing) { written += it } to written
    }

    @Test
    fun acceptsUpToMaxLengthInCodePoints() {
        // 結合文字（NFD の「か + U+3099」）は 2 コードポイント。cap-1。
        assertEquals(null to listOf("が"), accept("が", ""))
        // cap ちょうど（異体字セレクタ付きの絵文字 ❤️ は 2 コードポイント）。
        assertEquals(null to listOf("あ❤️"), accept("あ❤️", "あ"))
        assertEquals(null to listOf("あいう"), accept("あいう", "あい"))
    }

    @Test
    fun rejectsOverMaxLengthAndRevertsTheDisplay() {
        // cap+1 は書かず、表示を今の値に戻す。
        assertEquals("あいう" to emptyList<String>(), accept("あいうえ", "あいう"))
        assertEquals("あ" to emptyList<String>(), accept("あい❤️", "あ"))
    }

    /** サロゲートペアの絵文字（UTF-16 では 2、コードポイントでは 1）も 1 つと数える。 */
    @Test
    fun countsSurrogatePairsAsOne() {
        assertEquals(null to listOf("😀😀😀"), accept("😀😀😀", "😀😀"))
        assertEquals("😀😀😀" to emptyList<String>(), accept("😀😀😀😀", "😀😀😀"))
    }

    /** 変換中も受け付けた入力は書く（Android は英字でも変換中になる）。受け付けない入力は書かず、表示も戻さない。 */
    @Test
    fun composingInputIsWrittenButNeverReverted() {
        assertEquals(null to listOf("abc"), accept("abc", "ab", composing = true))
        assertEquals(null to emptyList<String>(), accept("あいうえ", "あいう", composing = true))
        // 確定したら確かめ直し、受け付けなければ戻す。
        assertEquals("あいう" to emptyList<String>(), accept("あいうえ", "あいう", composing = false))
    }

    @Test
    fun acceptsShorterInputEvenWhenAlreadyOverTheLimit() {
        // 全角。値がすでに上限を超えていても、消す入力は受け付ける。
        assertEquals(null to listOf("ＡＢＣＤ"), accept("ＡＢＣＤ", "ＡＢＣＤＥ"))
        assertEquals(null to listOf(""), accept("", "あ"))
    }

    @Test
    fun sameInputIsNotWritten() {
        assertEquals(null to emptyList<String>(), accept("あ", "あ"))
        assertEquals(null to emptyList<String>(), accept("", ""))
    }

    /** 入力を bind に書いてから onChange を実行する（onChange は書いた後の値を読む）。 */
    @Test
    fun commitWritesThenRunsOnChange() = screen { document, model, issues ->
        model.commitInput(
            JsonValue.Str("が"), JsonPath.of("state", "text"), document.body.events["onChange"],
            "body", "body#onChange", "body.props", emptyMap(), JsonUIActionRunner(model.store, document.actions), issues::add,
        )
        assertEquals(JsonValue.Str("が"), model.store.value(JsonPath.of("state", "text")))
        waitUntil { model.store.value(JsonPath.of("state", "copy")) == JsonValue.Str("が") }
        assertTrue(issues.isEmpty())
    }

    /** 書けないパス（state の外・途中が値）は bind に報告し、onChange は実行しない。 */
    @Test
    fun failedWriteIsReportedAndSkipsOnChange() = screen { document, model, issues ->
        val runner = JsonUIActionRunner(model.store, document.actions)
        for (path in listOf(JsonPath.of("data", "x"), JsonPath.of("state", "a", "b"))) {
            model.commitInput(
                JsonValue.Str("x"), path, document.body.events["onChange"],
                "body", "body#onChange", "body.props", emptyMap(), runner, issues::add,
            )
        }
        assertEquals(listOf("body.props.bind", "body.props.bind"), issues.map { it.location })
        assertTrue(issues.all { it.code == JsonUIIssue.Code.INVALID_PROP })
        delay(50)
        assertEquals(0, model.runningCount)
        assertNull(model.store.value(JsonPath.of("state", "copy")).stringValue)
    }

    private fun screen(body: suspend (JsonUIDocument, JsonUIScreenModel, MutableList<JsonUIIssue>) -> Unit) = runBlocking {
        val job = Job()
        val document = JsonUIDocument.parse(INPUT)
        val model = JsonUIScreenModel(document, JsonValue.Object(emptyMap()), CoroutineScope(coroutineContext + job))
        try {
            body(document, model, mutableListOf())
        } finally {
            job.cancel()
        }
    }

    /** 条件が満たされるまで待つ。2 秒で時間切れにする。 */
    private suspend fun waitUntil(condition: () -> Boolean) {
        withTimeout(2_000) {
            while (!condition()) delay(10)
        }
    }

    private companion object {
        const val INPUT =
            """{"state":{"text":"","copy":null,"a":1},"body":{"type":"textField","props":{"bind":"text"},""" +
                """"onChange":{"type":"setState","path":"copy","value":"${'$'}{state.text}"}}}"""
    }
}
