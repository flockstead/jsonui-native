package io.github.flockstead.sdui.compose

import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.action.SduiActionHandler
import io.github.flockstead.sdui.core.action.SduiActionResult
import io.github.flockstead.sdui.core.action.SduiDataFetcher
import io.github.flockstead.sdui.core.action.SduiError
import io.github.flockstead.sdui.core.component.SduiComponent
import io.github.flockstead.sdui.core.document.SduiAction
import io.github.flockstead.sdui.core.document.SduiDocument
import io.github.flockstead.sdui.core.document.SduiNavigationStack
import kotlinx.coroutines.awaitCancellation

/**
 * 画面のテスト（`docs/spec/screen-tests.md`）の 1 件を、本物の描画で開いた画面。`given` の返事はアプリのハンドラ・取得・画面の履歴の役で返し、
 * 渡ったアクションと今の `state` を覚える（[SduiScreenTestRenderTest] が実行器の結果と比べる）。
 */
internal class ScreenTestStage(private val screen: JsonValue, private val given: JsonValue?) {
    private val document = SduiDocument.parse(staged(screen, given))
    private val recorder = SduiLayoutRecorder()
    private val used = HashMap<String, Int>()
    private val loaded = HashSet<String>()
    private val fetches = ArrayDeque(given?.get("fetch")?.arrayValue.orEmpty())
    private val returned = mutableStateListOf<SduiNavigationStack.ResultDelivery>()

    /** アプリに渡ったアクション（実行器の `actions` と同じ形。比べる主なキーだけ）。データソースの読み直しは `reload`。 */
    val calls = mutableListOf<JsonValue>()

    /** 描いた時点の `state`。 */
    var state: JsonValue = JsonValue.Null
        private set

    var env by mutableStateOf(given?.get("env") ?: JsonValue.Object(emptyMap()))

    @Composable
    fun Content() {
        val probe: SduiComponentBuilder = { node -> state = node.props.values["state"] ?: JsonValue.Null }
        val results = object : SduiNavigationResults {
            override val hasPending get() = returned.isNotEmpty()

            override fun take() = returned.removeFirstOrNull()
        }
        SduiConfiguration(dataFetcher = SduiDataFetcher(::fetch), actionHandler = SduiActionHandler(::handle), components = SduiComponents(mapOf(PROBE to probe))) {
            CompositionLocalProvider(LocalSduiNavigationResults provides results) {
                SduiLayoutRecording(recorder) { SduiView(document, env = env) }
            }
        }
    }

    private fun handle(action: SduiAction): SduiActionResult {
        val fields = when (action) {
            is SduiAction.Custom -> mapOf("name" to JsonValue.Str(action.name), "params" to action.params)
            is SduiAction.Navigate -> mapOf("route" to action.route, "params" to action.params)
            is SduiAction.Toast -> mapOf("message" to action.message)
            else -> emptyMap()
        }
        calls += JsonValue.Object(mapOf("type" to JsonValue.Str(action.typeName)) + fields)
        val key = if (action is SduiAction.Custom) "custom:${action.name}" else action.typeName
        val written = given?.get("actions")?.get(key)
        val turn = used.getOrDefault(key, 0)
        used[key] = turn + 1
        val response = if (written is JsonValue.Array) written.items.getOrNull(turn) else written
        val handled = response?.get("handled")
        if (action is SduiAction.Navigate && handled != null && handled != JsonValue.Null) returned += SduiNavigationStack.ResultDelivery(0, action.onResult, handled)
        return when {
            response == null -> if (action is SduiAction.Alert) SduiActionResult.NotHandled else SduiActionResult.Handled()
            handled != null -> SduiActionResult.Handled(handled)
            else -> response["failed"]?.stringValue?.let { SduiActionResult.Failed(SduiError(it, response["data"] ?: JsonValue.Null)) } ?: SduiActionResult.NotHandled
        }
    }

    private suspend fun fetch(request: JsonValue): JsonValue {
        val source = request[SOURCE]?.stringValue
        if (source == null) {
            val reply = fetches.removeFirstOrNull() ?: throw SduiError("given.fetch に返事が残っていない")
            return reply["ok"] ?: throw SduiError(reply["fail"]?.stringValue.orEmpty(), reply["data"] ?: JsonValue.Null)
        }
        if (!loaded.add(source)) calls += JsonValue.Object(mapOf("type" to JsonValue.Str("reload"), "source" to JsonValue.Str(source)))
        val value = given?.get("data")?.get(source)
        return when (value?.get("status")?.stringValue) {
            "success" -> value["value"] ?: JsonValue.Null
            "error" -> throw SduiError(value["error"]?.get("message")?.stringValue.orEmpty(), value["error"]?.get("data") ?: JsonValue.Null)
            else -> awaitCancellation()
        }
    }

    /** [id]（`id[番号]`・`使う側/id` も）の、描いてあるノードの記録。描いていなければ `null`。 */
    fun find(id: String): SduiLayoutRecorder.Frame? {
        val name = id.replace(INDICES, "")
        val want = INDEX.findAll(id.removePrefix(name)).map { it.groupValues[1].toIntOrNull() }.toList()
        return recorder.frames.filter { it.id == name.substringAfterLast('/') && indices(it) == want }.singleOrNull()
    }

    /** ノードを囲む項目の、`items` の中の番号（外側から順）。 */
    private fun indices(frame: SduiLayoutRecorder.Frame): List<Int?> = TEMPLATE.findAll(frame.location).toList().mapIndexed { depth, cut ->
        val location = frame.location.substring(0, cut.range.first)
        val owner = recorder.frames.firstOrNull { it.location == location && it.itemKeys == frame.itemKeys.take(depth) }
        val entries = when (val c = owner?.let { SduiComponent.resolve(it.type, it.props, "", report = null) }) {
            is SduiComponent.List -> c.entries
            is SduiComponent.Grid -> c.entries
            is SduiComponent.Pager -> c.entries
            is SduiComponent.SwipeCards -> c.entries
            is SduiComponent.Row -> c.entries
            is SduiComponent.Column -> c.entries
            else -> emptyList()
        }
        entries.indexOfFirst { it.key == frame.itemKeys.getOrNull(depth) }.takeIf { it >= 0 }
    }

    private companion object {
        const val PROBE = "stateProbe"

        /** `data` の取得を、テストの `given.data` の名前で見分けるキー。 */
        const val SOURCE = "givenSource"
        val INDICES = Regex("""(\[\d+])+$""")
        val INDEX = Regex("""\[(\d+)]""")
        val TEMPLATE = Regex("""\.template(?=\.|$)""")

        /** `given.state` を重ね、`given.data` を取得で返すようにし、`state` を覗く部品を重ねた画面。 */
        fun staged(screen: JsonValue, given: JsonValue?): JsonValue {
            val fields = LinkedHashMap(screen.objectValue.orEmpty())
            given?.get("state")?.let { fields["state"] = merge(fields["state"], it) }
            val declared = fields["data"]?.objectValue.orEmpty()
            val names = declared.keys + given?.get("data")?.objectValue.orEmpty().keys
            fields["data"] = JsonValue.Object(
                names.associateWith { JsonValue.Object(declared[it]?.objectValue.orEmpty() + ("request" to JsonValue.Object(mapOf(SOURCE to JsonValue.Str(it))))) },
            )
            val probe = JsonValue.parse("""{"type": "$PROBE", "props": {"state": "${'$'}{state}"}}""")
            fields["body"] = JsonValue.Object(mapOf("type" to JsonValue.Str("stack"), "children" to JsonValue.Array(listOfNotNull(fields["body"], probe))))
            return JsonValue.Object(fields)
        }

        private fun merge(base: JsonValue?, over: JsonValue): JsonValue =
            if (base is JsonValue.Object && over is JsonValue.Object) {
                JsonValue.Object(base.fields + over.fields.mapValues { (key, value) -> merge(base.fields[key], value) })
            } else {
                over
            }
    }
}
