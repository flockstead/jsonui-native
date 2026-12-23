package io.github.flockstead.jsonui.core

import io.github.flockstead.jsonui.core.document.JsonUIDocument
import io.github.flockstead.jsonui.core.testing.JsonUIScreenExploreLimits
import io.github.flockstead.jsonui.core.testing.JsonUIScreenExplorer
import io.github.flockstead.jsonui.core.testing.JsonUIScreenTest
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail

/**
 * 画面の状態をたどる検査（`JsonUIScreenExplorer`、#1085）を、共有の表 `schema/samples/screen-explore/` で確かめる。
 * 見つけたものは種類・コード・場所・手順・テストで比べる（文言は比べない）。
 */
class ScreenExploreTableTest {
    @Test
    fun screenExploreTables() = runBlocking {
        val files = Samples.files("screen-explore")
        assertTrue(files.isNotEmpty(), "screen-explore tables are missing")
        var total = 0
        val failures = mutableListOf<String>()
        for (file in files) {
            for (c in Samples.load(file)["cases"]?.arrayValue ?: fail("${file.name}: no cases")) {
                total++
                val name = "${file.name}: ${c["name"]?.stringValue}"
                val document = JsonUIDocument.parse(c["screen"] ?: fail("$name: screen"))
                val limits = c["limits"]?.objectValue.orEmpty().let { l ->
                    val d = JsonUIScreenExploreLimits()
                    JsonUIScreenExploreLimits(
                        maxDepth = l["maxDepth"]?.numberValue?.toInt() ?: d.maxDepth,
                        maxStates = l["maxStates"]?.numberValue?.toInt() ?: d.maxStates,
                        maxRuns = l["maxRuns"]?.numberValue?.toInt() ?: d.maxRuns,
                    )
                }
                val responses = c["responses"]?.objectValue.orEmpty().mapValues { it.value.arrayValue.orEmpty() }
                val requests = c["requests"]?.arrayValue.orEmpty()
                val results = c["results"]?.objectValue.orEmpty().mapValues { it.value.arrayValue.orEmpty() }
                val result = withTimeout(10_000) {
                    JsonUIScreenExplorer.explore(document, c["given"], limits, responses = responses, requests = requests, results = results)
                }
                val actual = JsonValue.Array(
                    result.findings.map { f ->
                        JsonValue.Object(
                            linkedMapOf(
                                "kind" to JsonValue.Str(f.kind.rawValue),
                                "code" to JsonValue.Str(f.code),
                                "location" to JsonValue.Str(f.location),
                                "steps" to JsonValue.Array(
                                    f.steps.map { s ->
                                        JsonValue.Object(
                                            linkedMapOf(
                                                "node" to (s.node?.let { JsonValue.Str(it) } ?: JsonValue.Null),
                                                "location" to JsonValue.Str(s.location),
                                                "event" to JsonValue.Str(s.event),
                                                "outcomes" to JsonValue.Array(s.outcomes.map { JsonValue.Str(it) }),
                                                "value" to (s.value ?: JsonValue.Null),
                                            ),
                                        )
                                    },
                                ),
                                "test" to (f.test ?: JsonValue.Null),
                            ),
                        )
                    },
                )
                val expect = c["expect"] ?: fail("$name: expect")
                val want = expect["findings"] ?: fail("$name: findings")
                if (!actual.strictlyEquals(want)) {
                    failures += "$name: findings ${actual.canonicalJson} (${result.findings.map { it.message }}), expected ${want.canonicalJson}"
                }
                // 出したテストは、画面のユニットテストの実行器でそのまま手順を走らせられる（手順の失敗が無い）。報告を確かめるテスト
                // （expect.issues）は、直す前のこの画面では報告の確かめだけで落ちる（#1484）。
                for (f in result.findings) {
                    val test = f.test ?: continue
                    val replay = withTimeout(10_000) { JsonUIScreenTest.run(document, test) }
                    val checksIssues = test["steps"]?.arrayValue?.lastOrNull()?.get("expect")?.get("issues") != null
                    val failed = replay.failures.map { it.check.rawValue }
                    if (checksIssues && failed != listOf("issues")) failures += "$name: the test for ${f.code} should fail only on issues: ${replay.failures}"
                    if (!checksIssues && !replay.passed) failures += "$name: the test for ${f.code} does not replay: ${replay.failures}"
                }
                val states = expect["states"]?.numberValue?.toInt()
                if (states != result.states) failures += "$name: states ${result.states}, expected $states"
                if (expect["truncated"] != JsonValue.Bool(result.truncated)) failures += "$name: truncated ${result.truncated}"
                val by = expect["truncatedBy"]?.arrayValue?.mapNotNull { it.stringValue }
                if (by != result.truncatedBy.map { it.rawValue }) failures += "$name: truncatedBy ${result.truncatedBy}, expected $by"
                val skipped = JsonValue.Array(
                    result.notExplored.map { s ->
                        JsonValue.Object(
                            mapOf("node" to (s.node?.let { JsonValue.Str(it) } ?: JsonValue.Null), "location" to JsonValue.Str(s.location), "reason" to JsonValue.Str(s.reason.rawValue)),
                        )
                    },
                )
                val wantSkipped = expect["notExplored"] ?: fail("$name: notExplored")
                if (!skipped.strictlyEquals(wantSkipped)) failures += "$name: notExplored ${skipped.canonicalJson}, expected ${wantSkipped.canonicalJson}"
                val returns = JsonValue.Array(result.returns)
                val wantReturns = expect["returns"] ?: fail("$name: returns")
                if (!returns.strictlyEquals(wantReturns)) failures += "$name: returns ${returns.canonicalJson}, expected ${wantReturns.canonicalJson}"
            }
        }
        assertEquals(emptyList(), failures)
        assertTrue(total >= 10)
    }
}
