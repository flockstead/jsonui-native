package io.github.flockstead.sdui.core

import io.github.flockstead.sdui.core.action.SduiActionHandler
import io.github.flockstead.sdui.core.action.SduiActionResult
import io.github.flockstead.sdui.core.action.SduiActionRunner
import io.github.flockstead.sdui.core.action.SduiRunOutcome
import io.github.flockstead.sdui.core.document.SduiAction
import io.github.flockstead.sdui.core.document.SduiActionList
import io.github.flockstead.sdui.core.document.SduiAppDocument
import io.github.flockstead.sdui.core.document.SduiAppDocumentException
import io.github.flockstead.sdui.core.document.SduiPresentation
import io.github.flockstead.sdui.core.document.SduiSheet
import io.github.flockstead.sdui.core.document.SduiTabNavigation
import io.github.flockstead.sdui.core.expression.SduiScope
import io.github.flockstead.sdui.core.style.SduiColorScheme
import io.github.flockstead.sdui.core.style.SduiTheme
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
                    SduiAppDocument.parse(input)
                    fail("$name: expected $error")
                } catch (e: SduiAppDocumentException.RootIsNotAnObject) {
                    assertEquals("rootIsNotAnObject", error, name)
                    assertEquals(emptyList(), expectedIssues, name)
                } catch (e: SduiAppDocumentException.NoTabs) {
                    assertEquals("noTabs", error, name)
                    assertEquals(expectedIssues, e.issues.map { it.key }, name)
                }
                continue
            }
            val app = SduiAppDocument.parse(input)
            val reported = mutableListOf<SduiIssue>()
            val scope = SduiScope(mapOf("env" to (c["env"] ?: JsonValue.Object(emptyMap()))))
            val tabs = app.resolve(scope) { reported += it }
            // バーの色のトークンは、表の theme（無ければテーマなし）の scheme（無ければ light）の見た目で引く。
            val theme = c["theme"]?.let { SduiTheme.parse(it, report = null) }
            val scheme = SduiColorScheme.entries.firstOrNull { it.rawValue == c["scheme"]?.stringValue } ?: SduiColorScheme.LIGHT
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
                                "iconImage" to (
                                    t.iconImage?.let { image ->
                                        JsonValue.Object(
                                            mapOf(
                                                "url" to JsonValue.Str(image.url),
                                                "selectedUrl" to (image.selectedUrl?.let(JsonValue::Str) ?: JsonValue.Null),
                                            ),
                                        )
                                    } ?: JsonValue.Null
                                    ),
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
                    SduiTabNavigation.Root(r["route"]?.stringValue ?: "", r["params"] ?: JsonValue.Null)
                }
            var tabs = SduiTabNavigation.of(roots, c["selected"]?.numberValue?.toInt() ?: 0) ?: fail("$name: of")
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
        assertNull(SduiTabNavigation.of(emptyList()))
        val roots = listOf(SduiTabNavigation.Root("a"), SduiTabNavigation.Root("b"))
        val tabs = SduiTabNavigation.of(roots)?.navigate("x")?.select(1) ?: fail("of")
        assertEquals(tabs, SduiTabNavigation.restore(roots, tabs.stacks, 1))
        assertNull(SduiTabNavigation.restore(roots, listOf(tabs.stacks[0]), 0))
        assertNull(SduiTabNavigation.restore(roots, tabs.stacks, 2))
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
            SduiAppDocument.parse(
                """{"initialTab":"b","tabs":[{"id":"a","label":"A","route":"a"},{"id":"b","label":"B","route":"b"}]}""",
            )
        assertEquals(1, SduiTabNavigation.of(app).selected)
        assertEquals(1, app.tabIndex(forRoot = "b"))
        assertNull(app.tabIndex(forRoot = "c"))
    }

    /** タブの移動になる `navigate` は、`root` でタブの最初の画面を指したときだけ（route は正規化せずに比べる）。Swift と同じ。 */
    @Test
    fun switchesTab() {
        val tabs = SduiTabNavigation.of(listOf(SduiTabNavigation.Root("home"), SduiTabNavigation.Root("が"))) ?: fail("of")
        assertTrue(tabs.switchesTab("home", SduiPresentation.Root))
        assertTrue(tabs.switchesTab("が", SduiPresentation.Root))
        assertFalse(tabs.switchesTab("\u304B\u3099", SduiPresentation.Root))
        assertFalse(tabs.switchesTab("home", SduiPresentation.Push()))
        assertFalse(tabs.switchesTab("home", SduiPresentation.Modal()))
        assertFalse(tabs.switchesTab("other", SduiPresentation.Root))
        assertFalse(tabs.switchesTab("", SduiPresentation.Root))
    }

    /**
     * JSON の `navigate`（`presentation: "root"`）で `params` を書かなくても、移った先のタブは最初の画面に「戻る」
     * （作り直さない。最初の画面の `id` とタブの `params` を残す。18.1 節）。ホスト（`SduiTabHost`）と同じく、
     * ランナーが渡した値をそのままタブの履歴に当てる。Swift と同じ。
     */
    @Test
    fun jsonRootNavigateWithoutParamsReturnsToTheTabRoot() = runBlocking {
        val roots =
            listOf(
                SduiTabNavigation.Root("home"),
                SduiTabNavigation.Root("search", JsonValue.Object(mapOf("q" to JsonValue.Str("")))),
                SduiTabNavigation.Root("me"),
            )
        var tabs = SduiTabNavigation.of(roots) ?: fail("of")
        val changed = mutableListOf<Boolean>()
        // ホスト（`SduiTabHost`）と同じく、評価し終えた `navigate` をそのままタブの履歴に当てるハンドラ。
        val handler =
            SduiActionHandler { action ->
                val route = (action as? SduiAction.Navigate)?.route?.stringValue
                if (action is SduiAction.Navigate && route != null) {
                    val next = tabs.navigate(route, action.params, action.presentation)
                    changed += next != null
                    if (next != null) tabs = next
                    SduiActionResult.Handled()
                } else {
                    SduiActionResult.NotHandled
                }
            }
        val issues = mutableListOf<SduiIssue>()
        val list = SduiActionList.parse(JsonValue.parse("""{"type":"navigate","route":"search","presentation":"root"}"""), "run", issues)
        assertEquals(emptyList(), issues.map { it.key })
        val runner = SduiActionRunner(store = SduiStore(state = JsonValue.Object(emptyMap())), handler = handler)
        assertEquals(SduiRunOutcome.COMPLETED, withTimeout(5_000) { runner.run(list, "run") })
        assertEquals(1, tabs.selected)
        // 表（tabs.json）の「root でタブの最初の画面を指すと、そのタブに移る」と同じ形: id 0 とタブの params のまま。
        assertEquals(listOf(listOf("0 home"), listOf("""0 search {"q":""}"""), listOf("0 me")), describe(tabs))
        // 同じアクションをもう一度実行しても、何も変わらない（表の「同じ root をもう一度」）。
        assertEquals(SduiRunOutcome.COMPLETED, withTimeout(5_000) { runner.run(list, "run") })
        assertEquals(listOf(true, false), changed)
        assertEquals(listOf(listOf("0 home"), listOf("""0 search {"q":""}"""), listOf("0 me")), describe(tabs))
    }

    /**
     * `params` の無いタブ（見本のアプリの形）でも同じ。JSON の `root` で移った後に同じタブをもう一度押しても、
     * 最初の画面は作り直さない（`id` と `state` を残す。18.1 節）。Swift と同じ。
     */
    @Test
    fun jsonRootNavigateWithoutParamsKeepsTheRootForReselect() = runBlocking {
        val roots = listOf(SduiTabNavigation.Root("home"), SduiTabNavigation.Root("me"))
        var tabs = SduiTabNavigation.of(roots)?.navigate("cart") ?: fail("of")
        // ホスト（`SduiTabHost`）と同じく、評価し終えた `navigate` をそのままタブの履歴に当てるハンドラ。
        val handler =
            SduiActionHandler { action ->
                val route = (action as? SduiAction.Navigate)?.route?.stringValue
                if (action is SduiAction.Navigate && route != null) {
                    tabs.navigate(route, action.params, action.presentation)?.let { tabs = it }
                    SduiActionResult.Handled()
                } else {
                    SduiActionResult.NotHandled
                }
            }
        val issues = mutableListOf<SduiIssue>()
        val list = SduiActionList.parse(JsonValue.parse("""{"type":"navigate","route":"me","presentation":"root"}"""), "run", issues)
        assertEquals(emptyList(), issues.map { it.key })
        val runner = SduiActionRunner(store = SduiStore(state = JsonValue.Object(emptyMap())), handler = handler)
        assertEquals(SduiRunOutcome.COMPLETED, withTimeout(5_000) { runner.run(list, "run") })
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
            SduiAppDocument.parse(
                """{"tabs":[{"id":"a","label":"A","route":"a","icon":"home"},""" +
                    """{"id":"b","label":"B","route":"b","icon":"star","selectedIcon":"heart"},""" +
                    """{"id":"c","label":"C","route":"c","icon":"mine"},{"id":"d","label":"D","route":"d"}]}""",
            )
        val tabs = app.resolve(SduiScope(emptyMap())) { }
        val exists = { name: String -> name == "home.fill" }
        assertEquals(listOf("home.fill", "heart", "mine", null), tabs.map { it.iconName(true, exists) })
        assertEquals(listOf("home", "star", "mine", null), tabs.map { it.iconName(false, exists) })
    }

    /** 描く画像: 選んでいれば selectedUrl → url → 名前の絵。読めたものだけを使う。Swift と同じ。 */
    @Test
    fun tabIconImageUrl() {
        val app =
            SduiAppDocument.parse(
                """{"tabs":[{"id":"x","label":"X"},{"id":"a","label":"A","route":"a","iconImage":{"url":"u","selectedUrl":"s"}},""" +
                    """{"id":"b","label":"B","route":"b","iconImage":{"url":"u","selectedUrl":"u"}},{"id":"c","label":"C","route":"c"}]}""",
            )
        val tabs = app.resolve(SduiScope(emptyMap())) { }
        assertEquals(listOf("tabs.1", "tabs.2", "tabs.3"), tabs.map { it.location })
        assertEquals(listOf(listOf("u", "s"), listOf("u"), null), tabs.map { it.iconImage?.urls })

        fun drawn(
            selected: Boolean,
            vararg loaded: String,
        ) = tabs.map { it.iconImageUrl(selected) { url -> url in loaded } }
        assertEquals(listOf("s", "u", null), drawn(true, "u", "s"))
        assertEquals(listOf("u", "u", null), drawn(false, "u", "s"))
        assertEquals(listOf("u", "u", null), drawn(true, "u"))
        assertEquals(listOf("s", null, null), drawn(true, "s"))
        assertEquals(listOf<String?>(null, null, null), drawn(false, "s"))
        assertEquals(listOf<String?>(null, null, null), drawn(true))
    }

    private fun apply(
        tabs: SduiTabNavigation,
        event: List<JsonValue>,
    ): SduiTabNavigation? =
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
                            val detents = event.getOrNull(4)?.arrayValue.orEmpty().mapNotNull { it.stringValue?.let(SduiSheet.Detent::of) }
                            SduiPresentation.Sheet(SduiSheet.of(detents))
                        }

                        else -> {
                            // 履歴の規則では知らない値は push（仕様 1.5 節。JSON では読む所で断る）。
                            SduiPresentation.of(name) ?: SduiPresentation.Push()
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
        tabs: SduiTabNavigation,
        expected: JsonValue,
    ) {
        assertEquals(expected["selected"]?.numberValue?.toInt(), tabs.selected, "$name: selected")
        val rows = expected["stacks"]?.arrayValue.orEmpty().map { row -> row.arrayValue.orEmpty().mapNotNull { it.stringValue } }
        assertEquals(rows, describe(tabs), "$name: stacks")
    }

    /** タブごとの履歴を表（tabs.json）の形で書く（`id route`。モーダルは `+`、`params` は正規化した JSON）。 */
    private fun describe(tabs: SduiTabNavigation): List<List<String>> =
        tabs.stacks.map { stack ->
            stack.entries.map { e ->
                "${e.id} ${if (e.modal) "+" else ""}${e.route}" +
                    (if (e.params == JsonValue.Null) "" else " ${e.params.canonicalJson}") +
                    (e.sheet?.let { sheet -> " sheet:" + sheet.detents.joinToString(",") { it.rawValue } } ?: "")
            }
        }
}
