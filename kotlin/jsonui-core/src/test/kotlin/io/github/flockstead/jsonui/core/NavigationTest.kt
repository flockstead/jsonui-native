package io.github.flockstead.jsonui.core

import io.github.flockstead.jsonui.core.document.JsonUIDocument
import io.github.flockstead.jsonui.core.document.JsonUINavigationBar
import io.github.flockstead.jsonui.core.expression.JsonUIScope
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail

/** `schema/samples/navigation/navigation.json`。Swift 側（`NavigationTests`）と同じ表・同じ判定。 */
class NavigationTest {
    @Test
    fun navigationTables() {
        val files = Samples.files("navigation")
        assertTrue(files.isNotEmpty(), "navigation tables are missing")
        var total = 0
        for (file in files) {
            val cases = Samples.load(file)["cases"]?.arrayValue ?: fail("${file.name}: cases are missing")
            assertTrue(cases.isNotEmpty(), file.name)
            for (c in cases) {
                total += 1
                val name = "${file.name}: ${c["name"]?.stringValue}"
                val document = JsonUIDocument.parse(c["document"] ?: fail("$name: document is missing"))
                val expected = c["expect"] ?: fail("$name: expect is missing")
                val issues = mutableListOf<JsonUIIssue>()
                val scope = JsonUIScope(mapOf("state" to document.state))
                val actual = document.navigation?.let { describe(it.resolve(scope) { issue -> issues += issue }) } ?: JsonValue.Null
                assertTrue(actual.strictlyEquals(expected), "$name: $actual, expected $expected")
                assertEquals(
                    (c["issues"]?.arrayValue ?: emptyList()).mapNotNull { it.stringValue }.sorted(),
                    (document.issues + issues).map { it.key }.sorted(),
                    name,
                )
            }
        }
        assertTrue(total > 30)
    }

    /** 検索欄の入力: 今の文字と同じ（コードポイントの並び）なら書かない。正規等価でも並びが違えば書く。 */
    @Test
    fun searchEditComparesCodePoints() {
        assertEquals(null, JsonUINavigationBar.Search.edit("カフェ ❤️", "カフェ ❤️"))
        assertEquals("か\u3099", JsonUINavigationBar.Search.edit("か\u3099", "が"))
        assertEquals("", JsonUINavigationBar.Search.edit("", "a"))
        assertEquals(null, JsonUINavigationBar.Search.edit("", ""))
        assertEquals("1.5", JsonUINavigationBar.Search.text(JsonValue.Number(1.5)))
        assertEquals(null, JsonUINavigationBar.Search.text(JsonValue.Array(emptyList())))
    }

    /** 報告先が無くても評価でき、描き直しのたびに同じ値になる。 */
    @Test
    fun resolvesWithoutAReporterAndIsStable() {
        val document = JsonUIDocument.parse(
            """{"state":{"n":1},"navigation":{"title":"${'$'}{state.n}","actions":[{"id":"a","label":"${'$'}{state.o}"}]},"body":{"type":"column"}}""",
        )
        val navigation = document.navigation ?: fail("navigation is missing")
        val scope = JsonUIScope(mapOf("state" to JsonValue.parse("""{"n":1,"o":{"k":1}}""")))
        val first = navigation.resolve(scope)
        assertEquals(first, navigation.resolve(scope))
        assertEquals(
            JsonUINavigationBar(title = "1", items = listOf(JsonUINavigationBar.Item("a", "", onTapLocation = "navigation.actions.0.onTap"))),
            first,
        )
    }

    /** 同じ JSON から読んだものは等しい（画面のキャッシュが変化を比べるため）。 */
    @Test
    fun equalDocumentsHaveEqualNavigation() {
        val json =
            """{"navigation":{"title":"x","actions":[{"id":"a","label":"A","icon":"share","onTap":[{"type":"back"}]}]},"body":{"type":"column"}}"""
        assertEquals(JsonUIDocument.parse(json).navigation, JsonUIDocument.parse(json).navigation)
        assertEquals(JsonUIDocument.parse(json), JsonUIDocument.parse(json))
    }

    private fun describe(bar: JsonUINavigationBar): JsonValue = JsonValue.Object(
        // 検索欄は、あるときだけ search を足す（無い行の期待値は書かない）。
        listOfNotNull(
            bar.search?.let { s ->
                "search" to JsonValue.Object(
                    mapOf(
                        "bind" to JsonValue.Str(s.bind.segments.joinToString(".")),
                        "text" to JsonValue.Str(s.text),
                        "placeholder" to JsonValue.Str(s.placeholder),
                        "onChange" to JsonValue.Str(JsonUIDocument.outlineList(s.onChange)),
                        "onSubmit" to JsonValue.Str(JsonUIDocument.outlineList(s.onSubmit)),
                        "onCancel" to JsonValue.Str(JsonUIDocument.outlineList(s.onCancel)),
                    ),
                )
            },
        ).toMap() + mapOf(
            "title" to (bar.title?.let { JsonValue.Str(it) } ?: JsonValue.Null),
            "bar" to JsonValue.Str(bar.bar.rawValue),
            "back" to JsonValue.Str(bar.back.rawValue),
            "barStyle" to JsonValue.Str(bar.barStyle.rawValue),
            "titleDisplay" to JsonValue.Str(bar.titleDisplay.rawValue),
            "appearance" to JsonValue.Str(bar.appearance.rawValue),
            "paintsStatusBarBand" to JsonValue.Bool(bar.paintsStatusBarBand),
            "items" to JsonValue.Array(
                bar.items.map { item ->
                    JsonValue.Object(
                        mapOf(
                            "id" to JsonValue.Str(item.id),
                            "label" to JsonValue.Str(item.label),
                            "icon" to (item.icon?.let { JsonValue.Str(it) } ?: JsonValue.Null),
                            "onTap" to JsonValue.Str(JsonUIDocument.outlineList(item.onTap)),
                            "onTapLocation" to JsonValue.Str(item.onTapLocation),
                            // バッジは、出すときだけ badge を足す（無い行の期待値は書かない）。
                        ) + listOfNotNull(item.badge?.let { "badge" to JsonValue.Str(it) }),
                    )
                },
            ),
        ),
    )
}
