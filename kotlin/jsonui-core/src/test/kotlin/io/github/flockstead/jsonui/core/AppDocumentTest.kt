package io.github.flockstead.jsonui.core

import io.github.flockstead.jsonui.core.action.JsonUIActionHandler
import io.github.flockstead.jsonui.core.action.JsonUIActionResult
import io.github.flockstead.jsonui.core.action.JsonUIActionRunner
import io.github.flockstead.jsonui.core.action.JsonUIRunOutcome
import io.github.flockstead.jsonui.core.document.JsonUIAction
import io.github.flockstead.jsonui.core.document.JsonUIActionList
import io.github.flockstead.jsonui.core.document.JsonUIAppDocument
import io.github.flockstead.jsonui.core.document.JsonUIAppDocumentException
import io.github.flockstead.jsonui.core.document.JsonUIPresentation
import io.github.flockstead.jsonui.core.document.JsonUISheet
import io.github.flockstead.jsonui.core.document.JsonUITabNavigation
import io.github.flockstead.jsonui.core.expression.JsonUIScope
import io.github.flockstead.jsonui.core.style.JsonUIColorScheme
import io.github.flockstead.jsonui.core.style.JsonUITheme
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.test.fail

/** `schema/samples/app/`。Swift 側（`AppDocumentTests`）と同じ表・同じ判定。 */
class AppDocumentTest {
    @Test
    fun appTable() {
        val cases = Samples.load(File(Samples.root, "app/app.json"))["cases"]?.arrayValue ?: fail("cases")
        assertTrue(cases.size > 15)
        for (c in cases) {
            val name = c["name"]?.stringValue ?: "?"
            val input = c["app"] ?: fail("$name: app")
            val expectedIssues = c["issues"]?.arrayValue.orEmpty().mapNotNull { it.stringValue }
            val error = c["error"]?.stringValue
            if (error != null) {
                try {
                    JsonUIAppDocument.parse(input)
                    fail("$name: expected $error")
                } catch (e: JsonUIAppDocumentException.RootIsNotAnObject) {
                    assertEquals("rootIsNotAnObject", error, name)
                    assertEquals(emptyList(), expectedIssues, name)
                } catch (e: JsonUIAppDocumentException.NoTabs) {
                    assertEquals("noTabs", error, name)
                    assertEquals(expectedIssues, e.issues.map { it.key }, name)
                }
                continue
            }
            val app = JsonUIAppDocument.parse(input)
            val reported = mutableListOf<JsonUIIssue>()
            val scope = JsonUIScope(mapOf("env" to (c["env"] ?: JsonValue.Object(emptyMap()))))
            val tabs = app.resolve(scope) { reported += it }
            // バーの色のトークンは、表の theme（無ければテーマなし）の scheme（無ければ light）の見た目で引く。
            val theme = c["theme"]?.let { JsonUITheme.parse(it, report = null) }
            val scheme = JsonUIColorScheme.entries.firstOrNull { it.rawValue == c["scheme"]?.stringValue } ?: JsonUIColorScheme.LIGHT
            val resolvedBar = app.tabBar?.resolved(theme, scheme) { reported += it }
            val resolvedNavigationBar = app.navigationBar?.resolved(theme, scheme) { reported += it }
            assertEquals(expectedIssues, app.issues.map { it.key } + reported.map { it.key }, name)
            val expect = c["expect"] ?: fail("$name: expect")
            assertEquals(expect["version"]?.numberValue?.toInt(), app.version, name)
            expect["links"]?.arrayValue?.let { links ->
                assertEquals(links.mapNotNull { it.stringValue }, app.links.links.map { it.pattern }, name)
            }
            assertEquals(expect["initialTab"]?.numberValue?.toInt(), app.initialTab, name)
            assertEquals(expect["appearance"]?.stringValue, app.appearance?.rawValue, name)
            assertEquals(expect["theme"]?.stringValue, app.theme, name)
            assertEquals(expect["tabTransition"]?.stringValue ?: "standard", app.tabTransition.rawValue, name)
            val tabBar = expect["tabBar"]?.objectValue
            assertEquals(tabBar?.get("tint")?.stringValue, resolvedBar?.tint?.toString(), name)
            assertEquals(tabBar?.get("background")?.stringValue, resolvedBar?.background?.toString(), name)
            assertEquals(tabBar == null, resolvedBar == null, name)
            val navigationBar = expect["navigationBar"]?.objectValue
            assertEquals(navigationBar?.get("background")?.stringValue, resolvedNavigationBar?.background?.toString(), name)
            assertEquals(navigationBar?.get("tint")?.stringValue, resolvedNavigationBar?.tint?.toString(), name)
            assertEquals(navigationBar?.get("title")?.stringValue, resolvedNavigationBar?.title?.toString(), name)
            assertEquals(navigationBar == null, resolvedNavigationBar == null, name)
            val described =
                JsonValue.Array(
                    tabs.map { t ->
                        JsonValue.Object(
                            mapOf(
                                "id" to JsonValue.Str(t.id),
                                "label" to JsonValue.Str(t.label),
                                "icon" to (t.icon?.let(JsonValue::Str) ?: JsonValue.Null),
                                "selectedIcon" to (t.selectedIcon?.let(JsonValue::Str) ?: JsonValue.Null),
                                "route" to JsonValue.Str(t.route),
                                "params" to t.params,
                                "badge" to (t.badge?.let(JsonValue::Str) ?: JsonValue.Null),
                            ),
                        )
                    },
                )
            assertEquals((expect["tabs"] ?: JsonValue.Null).canonicalJson, described.canonicalJson, name)
        }
    }

    @Test
    fun tabsTable() {
        var total = 0
        // tabs-model-random.json は Lean の模型（formal/navigation）が決めた表。
        val cases =
            listOf("app/tabs.json", "app/tabs-model-random.json").flatMap {
                Samples.load(File(Samples.root, it))["cases"]?.arrayValue ?: fail("$it: cases")
            }
        for (c in cases) {
            val name = c["name"]?.stringValue ?: "?"
            val roots =
                (c["roots"]?.arrayValue ?: fail("$name: roots")).map { r ->
                    JsonUITabNavigation.Root(r["route"]?.stringValue ?: "", r["params"] ?: JsonValue.Null)
                }
            var tabs = JsonUITabNavigation.of(roots, c["selected"]?.numberValue?.toInt() ?: 0) ?: fail("$name: of")
            check(name, tabs, c["initial"] ?: fail("$name: initial"))
            for ((i, step) in (c["steps"]?.arrayValue ?: fail("$name: steps")).withIndex()) {
                total += 1
                val event = step["event"]?.arrayValue ?: fail("$name: event")
                val next = apply(tabs, event)
                assertEquals(step["changed"]?.boolValue, next != null, "$name: step $i ${event.map { it.canonicalJson }}")
                if (next != null) tabs = next
                check("$name: step $i", tabs, step)
            }
        }
        assertTrue(total > 30)
    }

    /** 空のタブでは作れない。保存した値から作り直せる（数が合わなければ作らない）。 */
    @Test
    fun tabNavigationConstruction() {
        assertNull(JsonUITabNavigation.of(emptyList()))
        val roots = listOf(JsonUITabNavigation.Root("a"), JsonUITabNavigation.Root("b"))
        val tabs = JsonUITabNavigation.of(roots)?.navigate("x")?.select(1) ?: fail("of")
        assertEquals(tabs, JsonUITabNavigation.restore(roots, tabs.stacks, 1))
        assertNull(JsonUITabNavigation.restore(roots, listOf(tabs.stacks[0]), 0))
        assertNull(JsonUITabNavigation.restore(roots, tabs.stacks, 2))
        assertNull(tabs.change(2) { it.back() })
        assertEquals(
            1,
            tabs
                .change(0) { it.back() }
                ?.stacks
                ?.get(0)
                ?.entries
                ?.size,
        )
        val app =
            JsonUIAppDocument.parse(
                """{"initialTab":"b","tabs":[{"id":"a","label":"A","route":"a"},{"id":"b","label":"B","route":"b"}]}""",
            )
        assertEquals(1, JsonUITabNavigation.of(app).selected)
        assertEquals(1, app.tabIndex(forRoot = "b"))
        assertNull(app.tabIndex(forRoot = "c"))
    }

    /** タブの移動になる `navigate` は、`root` でタブの最初の画面を指したときだけ（route は正規化せずに比べる）。Swift と同じ。 */
    @Test
    fun switchesTab() {
        val tabs = JsonUITabNavigation.of(listOf(JsonUITabNavigation.Root("home"), JsonUITabNavigation.Root("が"))) ?: fail("of")
        assertTrue(tabs.switchesTab("home", JsonUIPresentation.Root))
        assertTrue(tabs.switchesTab("が", JsonUIPresentation.Root))
        assertFalse(tabs.switchesTab("\u304B\u3099", JsonUIPresentation.Root))
        assertFalse(tabs.switchesTab("home", JsonUIPresentation.Push()))
        assertFalse(tabs.switchesTab("home", JsonUIPresentation.Modal()))
        assertFalse(tabs.switchesTab("other", JsonUIPresentation.Root))
        assertFalse(tabs.switchesTab("", JsonUIPresentation.Root))
    }

    /**
     * JSON の `navigate`（`presentation: "root"`）で `params` を書かなくても、移った先のタブは最初の画面に「戻る」
     * （作り直さない。最初の画面の `id` とタブの `params` を残す。18.1 節）。ホスト（`JsonUITabHost`）と同じく、
     * ランナーが渡した値をそのままタブの履歴に当てる。Swift と同じ。
     */
    @Test
    fun jsonRootNavigateWithoutParamsReturnsToTheTabRoot() = runBlocking {
        val roots =
            listOf(
                JsonUITabNavigation.Root("home"),
                JsonUITabNavigation.Root("search", JsonValue.Object(mapOf("q" to JsonValue.Str("")))),
                JsonUITabNavigation.Root("me"),
            )
        var tabs = JsonUITabNavigation.of(roots) ?: fail("of")
        val changed = mutableListOf<Boolean>()
        // ホスト（`JsonUITabHost`）と同じく、評価し終えた `navigate` をそのままタブの履歴に当てるハンドラ。
        val handler =
            JsonUIActionHandler { action ->
                val route = (action as? JsonUIAction.Navigate)?.route?.stringValue
                if (action is JsonUIAction.Navigate && route != null) {
                    val next = tabs.navigate(route, action.params, action.presentation)
                    changed += next != null
                    if (next != null) tabs = next
                    JsonUIActionResult.Handled()
                } else {
                    JsonUIActionResult.NotHandled
                }
            }
        val issues = mutableListOf<JsonUIIssue>()
        val list = JsonUIActionList.parse(JsonValue.parse("""{"type":"navigate","route":"search","presentation":"root"}"""), "run", issues)
        assertEquals(emptyList(), issues.map { it.key })
        val runner = JsonUIActionRunner(store = JsonUIStore(state = JsonValue.Object(emptyMap())), handler = handler)
        assertEquals(JsonUIRunOutcome.COMPLETED, withTimeout(5_000) { runner.run(list, "run") })
        assertEquals(1, tabs.selected)
        // 表（tabs.json）の「root でタブの最初の画面を指すと、そのタブに移る」と同じ形: id 0 とタブの params のまま。
        assertEquals(listOf(listOf("0 home"), listOf("""0 search {"q":""}"""), listOf("0 me")), describe(tabs))
        // 同じアクションをもう一度実行しても、何も変わらない（表の「同じ root をもう一度」）。
        assertEquals(JsonUIRunOutcome.COMPLETED, withTimeout(5_000) { runner.run(list, "run") })
        assertEquals(listOf(true, false), changed)
        assertEquals(listOf(listOf("0 home"), listOf("""0 search {"q":""}"""), listOf("0 me")), describe(tabs))
    }

    /**
     * `params` の無いタブ（見本のアプリの形）でも同じ。JSON の `root` で移った後に同じタブをもう一度押しても、
     * 最初の画面は作り直さない（`id` と `state` を残す。18.1 節）。Swift と同じ。
     */
    @Test
    fun jsonRootNavigateWithoutParamsKeepsTheRootForReselect() = runBlocking {
        val roots = listOf(JsonUITabNavigation.Root("home"), JsonUITabNavigation.Root("me"))
        var tabs = JsonUITabNavigation.of(roots)?.navigate("cart") ?: fail("of")
        // ホスト（`JsonUITabHost`）と同じく、評価し終えた `navigate` をそのままタブの履歴に当てるハンドラ。
        val handler =
            JsonUIActionHandler { action ->
                val route = (action as? JsonUIAction.Navigate)?.route?.stringValue
                if (action is JsonUIAction.Navigate && route != null) {
                    tabs.navigate(route, action.params, action.presentation)?.let { tabs = it }
                    JsonUIActionResult.Handled()
                } else {
                    JsonUIActionResult.NotHandled
                }
            }
        val issues = mutableListOf<JsonUIIssue>()
        val list = JsonUIActionList.parse(JsonValue.parse("""{"type":"navigate","route":"me","presentation":"root"}"""), "run", issues)
        assertEquals(emptyList(), issues.map { it.key })
        val runner = JsonUIActionRunner(store = JsonUIStore(state = JsonValue.Object(emptyMap())), handler = handler)
        assertEquals(JsonUIRunOutcome.COMPLETED, withTimeout(5_000) { runner.run(list, "run") })
        assertEquals(1, tabs.selected)
        assertEquals(listOf(listOf("0 home"), listOf("0 me")), describe(tabs))
        // 移った先のタブをもう一度押しても、最初の画面のまま（作り直さない）。
        assertNull(tabs.select(1))
        assertEquals(listOf(listOf("0 home"), listOf("0 me")), describe(tabs))
    }

    /** 選んでいるタブのアイコン: selectedIcon → icon.fill（絵があれば）→ icon。Swift と同じ。 */
    @Test
    fun tabIconName() {
        val app =
            JsonUIAppDocument.parse(
                """{"tabs":[{"id":"a","label":"A","route":"a","icon":"home"},""" +
                    """{"id":"b","label":"B","route":"b","icon":"star","selectedIcon":"heart"},""" +
                    """{"id":"c","label":"C","route":"c","icon":"mine"},{"id":"d","label":"D","route":"d"}]}""",
            )
        val tabs = app.resolve(JsonUIScope(emptyMap())) { }
        val exists = { name: String -> name == "home.fill" }
        assertEquals(listOf("home.fill", "heart", "mine", null), tabs.map { it.iconName(true, exists) })
        assertEquals(listOf("home", "star", "mine", null), tabs.map { it.iconName(false, exists) })
    }

    private fun apply(
        tabs: JsonUITabNavigation,
        event: List<JsonValue>,
    ): JsonUITabNavigation? =
        when (event[0].stringValue) {
            "select" -> {
                tabs.select(event[1].numberValue?.toInt() ?: -1)
            }

            "navigate" -> {
                tabs.navigate(
                    event[1].stringValue ?: "",
                    event.getOrNull(2) ?: JsonValue.Null,
                    when (val name = event.getOrNull(3)?.stringValue ?: "push") {
                        "sheet" -> {
                            val detents = event.getOrNull(4)?.arrayValue.orEmpty().mapNotNull { it.stringValue?.let(JsonUISheet.Detent::of) }
                            JsonUIPresentation.Sheet(JsonUISheet.of(detents))
                        }

                        else -> {
                            // 履歴の規則では知らない値は push（仕様 1.5 節。JSON では読む所で断る）。
                            JsonUIPresentation.of(name) ?: JsonUIPresentation.Push()
                        }
                    },
                )
            }

            "back" -> {
                tabs.changeCurrent { it.back() }
            }

            "dismiss" -> {
                tabs.changeCurrent { it.dismiss() }
            }

            "backToStart" -> {
                tabs.backToStart(event[1].numberValue?.toInt() ?: -1)
            }

            else -> {
                fail("unknown event $event")
            }
        }

    private fun check(
        name: String,
        tabs: JsonUITabNavigation,
        expected: JsonValue,
    ) {
        assertEquals(expected["selected"]?.numberValue?.toInt(), tabs.selected, "$name: selected")
        val rows = expected["stacks"]?.arrayValue.orEmpty().map { row -> row.arrayValue.orEmpty().mapNotNull { it.stringValue } }
        assertEquals(rows, describe(tabs), "$name: stacks")
    }

    /** タブごとの履歴を表（tabs.json）の形で書く（`id route`。モーダルは `+`、`params` は正規化した JSON）。 */
    private fun describe(tabs: JsonUITabNavigation): List<List<String>> =
        tabs.stacks.map { stack ->
            stack.entries.map { e ->
                "${e.id} ${if (e.modal) "+" else ""}${e.route}" +
                    (if (e.params == JsonValue.Null) "" else " ${e.params.canonicalJson}") +
                    (e.sheet?.let { sheet -> " sheet:" + sheet.detents.joinToString(",") { it.rawValue } } ?: "")
            }
        }
}
