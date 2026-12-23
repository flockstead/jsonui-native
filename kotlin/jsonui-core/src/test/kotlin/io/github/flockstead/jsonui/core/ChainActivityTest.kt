package io.github.flockstead.jsonui.core

import io.github.flockstead.jsonui.core.action.JsonUIActionRunner
import io.github.flockstead.jsonui.core.action.JsonUIChainActivity
import io.github.flockstead.jsonui.core.document.JsonUIActionList
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeout
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail

/** `schema/samples/events/activity.json`。Swift 側（`ChainActivityTests`）と同じ表・同じ判定。 */
class ChainActivityTest {
    /** 表のパスは `.` で区切る（表の中のパスに `.` を含む名前は無い）。 */
    private fun path(step: JsonValue, name: String): JsonPath = JsonPath((step["path"]?.stringValue ?: fail("$name: path")).split("."))

    @Test
    fun chainActivityTable() {
        val table = Samples.load(File(Samples.root, "events/activity.json"))
        val cases = table["cases"]?.arrayValue.orEmpty()
        assertTrue(cases.isNotEmpty())
        for (c in cases) {
            val name = c["name"]?.stringValue ?: "?"
            val activity = JsonUIChainActivity()
            var mark = activity.mark
            c["steps"]?.arrayValue.orEmpty().forEachIndexed { i, step ->
                val record = step["record"]?.stringValue
                val own = step["outside"]?.stringValue
                when {
                    record != null -> repeat(step["repeat"]?.numberValue?.toInt() ?: 1) { activity.record(record, path(step, name)) }
                    step["mark"] != null -> mark = activity.mark
                    own != null -> assertEquals(step["expected"]?.boolValue, activity.outside(mark, own, path(step, name)), "$name step $i")
                    else -> fail("$name: unknown step $step")
                }
            }
        }
    }

    /** ランナーの setState が、付けた書き手のキーと書いたパスで残る。書き手を付けない実行・失敗した書き込みは残らない。 */
    @Test
    fun runnerRecordsStateWritesWithTheWriter() = runBlocking {
        val list = JsonUIActionList.parse(
            JsonValue.parse(
                """[{"type": "setState", "path": "draft", "value": ""}, {"type": "setState", "path": "draft.x.y", "value": 1}]""",
            ),
            "run",
            mutableListOf(),
        )
        val store = JsonUIStore(JsonValue.parse("""{"draft": "あ"}"""))
        val runner = JsonUIActionRunner(store)
        val activity = JsonUIChainActivity()
        runner.run(list, "run")
        assertEquals(0L, activity.mark)
        val mark = activity.mark
        withTimeout(5_000) { withContext(JsonUIChainActivity.Writer(activity, "body#onTap")) { runner.run(list, "run") } }
        // 2 つ目は文字列の下に書けないので失敗し、残らない。
        assertEquals(mark + 1, activity.mark)
        assertTrue(activity.outside(mark, "field#onChange", JsonPath.of("state", "draft")))
        assertEquals(false, activity.outside(mark, "body#onTap", JsonPath.of("state", "draft")))
    }
}
