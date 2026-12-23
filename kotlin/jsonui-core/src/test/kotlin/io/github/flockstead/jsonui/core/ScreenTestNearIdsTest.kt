package io.github.flockstead.jsonui.core

import io.github.flockstead.jsonui.core.testing.screenTestNearIds
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail

/**
 * 画面のテストで id が無いときに添える近い id（#1405）を、共有の表 `schema/samples/screen-test-ids/near.json` で確かめる。
 * Swift（`ScreenTestTableTests`）・エディタの実行器と同じ表。
 */
class ScreenTestNearIdsTest {
    @Test
    fun nearIdsTable() {
        val cases = Samples.load(Samples.files("screen-test-ids").single())["cases"]?.arrayValue ?: fail("no cases")
        assertTrue(cases.isNotEmpty())
        val failures = cases.mapNotNull { c ->
            val target = c["target"]?.stringValue ?: fail("target")
            val ids = c["ids"]?.arrayValue.orEmpty().mapNotNull { it.stringValue }
            val expected = c["near"]?.arrayValue.orEmpty().mapNotNull { it.stringValue }
            val actual = screenTestNearIds(target, ids)
            if (actual == expected) null else "${c["name"]?.stringValue}: $actual, expected $expected"
        }
        assertEquals(emptyList(), failures)
    }
}
