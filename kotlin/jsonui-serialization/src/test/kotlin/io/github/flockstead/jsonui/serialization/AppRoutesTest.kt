package io.github.flockstead.jsonui.serialization

import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.document.JsonUINavigationStack
import io.github.flockstead.jsonui.core.document.JsonUIPresentation
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertTrue
import kotlin.test.fail

/** 表の型（Swift の `AppRoutesTests` と同じ宣言）。 */
@Serializable
private sealed interface TableRoute : JsonUIAppRoute {
    @Serializable
    data object Settings : TableRoute

    @Serializable
    data class Product(val id: String) : TableRoute

    @Serializable
    data class Search(val query: String? = null) : TableRoute

    @Serializable
    data class Page(val number: Int) : TableRoute

    /** JVM のクラス名に日本語を使わず、JSON の名前を @SerialName で書く（Swift は case マイページ）。 */
    @Serializable
    @SerialName("マイページ")
    data object MyPage : TableRoute
}

/** `@SerialName` で書いた `.` を含む名前の行き先（そのまま使う）。 */
@Serializable
private sealed interface DottedRoute : JsonUIAppRoute {
    @Serializable
    @SerialName("shop.item")
    data class Item(val id: String) : DottedRoute

    @Serializable
    data object Home : DottedRoute
}

/** sealed でない型（読めない）。 */
@Serializable
private data class RawRoute(val name: String) : JsonUIAppRoute

/** 名前が重なる子のある型（読めない）。 */
@Serializable
private sealed interface DuplicatedRoute : JsonUIAppRoute {
    @Serializable
    data object Settings : DuplicatedRoute

    @Serializable
    @SerialName("settings")
    data object Other : DuplicatedRoute
}

/** `= null` を書いていない null 可のプロパティを持つ行き先（`= null` を書かなくてもキーを省ける。`null` も書ける。#569）。 */
@Serializable
private sealed interface RequiredNullableRoute : JsonUIAppRoute {
    @Serializable
    data class Find(val query: String?) : RequiredNullableRoute
}

/** `schema/samples/app-types/routes.json`。Swift 側（`AppRoutesTests`）と同じ表・同じ判定。 */
class AppRoutesTest {
    private fun cases(): List<JsonValue> {
        val root = File(System.getProperty("jsonui.samplesDir") ?: fail("jsonui.samplesDir is not set"))
        val table = JsonValue.parse(File(root, "app-types/routes.json").readBytes())
        return table["cases"]?.arrayValue ?: fail("cases are missing")
    }

    @Test
    fun matchesTheTable() {
        val cases = cases()
        assertTrue(cases.size > 20)
        val issues = mutableListOf<String>()
        val routes = jsonUIAppRoutes<TableRoute> { issues += it.key }
        for (c in cases) {
            val name = c["name"]?.stringValue ?: "?"
            val route = c["route"]?.stringValue ?: fail("$name: route is missing")
            val params = c["params"] ?: JsonValue.Null
            val expect = c["expect"] ?: JsonValue.Null
            val before = issues.size
            assertEquals(expect != JsonValue.Str("other"), routes.contains(route), "$name: contains")
            when (val match = routes.match(route, params)) {
                is JsonUIAppRouteMatch.Route -> {
                    val target = routes.target(match.route)
                    val expected = expect["target"] ?: fail("$name: got ${match.route}")
                    assertEquals(expected["route"]?.stringValue, target.route, name)
                    assertTrue(expected["params"]?.strictlyEquals(target.params) == true, "$name: got ${target.params}")
                    assertEquals(before, issues.size, "$name: reported")
                }
                is JsonUIAppRouteMatch.Invalid -> {
                    assertEquals(JsonValue.Str("invalid"), expect, "$name: ${match.reason}")
                    assertTrue(match.reason.startsWith("$route: params do not match: "), "$name: ${match.reason}")
                    assertEquals(listOf("invalidNavigation@route:$route"), issues.drop(before), name)
                }
                JsonUIAppRouteMatch.Other -> {
                    assertEquals(JsonValue.Str("other"), expect, name)
                    assertEquals(before, issues.size, "$name: reported")
                }
            }
        }
    }

    /** 履歴の項目からも同じに当てる。アプリのコードから作った行き先を当て直すと、同じ値に戻る。 */
    @Test
    fun entriesAndRoundTrips() {
        val routes = jsonUIAppRoutes<TableRoute>()
        val entry = JsonUINavigationStack.Entry(id = 1, route = "product", presentation = JsonUIPresentation.Push(), params = JsonValue.Object(mapOf("id" to JsonValue.Str("が"))))
        assertEquals(JsonUIAppRouteMatch.Route(TableRoute.Product("が")), routes.match(entry))
        val all = listOf(
            TableRoute.Settings,
            TableRoute.Product("🍵"),
            TableRoute.Search(),
            TableRoute.Search("❤️"),
            TableRoute.Page(-3),
            TableRoute.MyPage,
        )
        for (route in all) {
            val target = routes.target(route)
            assertEquals(JsonUIAppRouteMatch.Route(route), routes.match(target.route, target.params), "$route")
        }
    }

    /** `.` を含む `@SerialName` は、行き先でも読むときでもそのまま使う（最後の区切りに縮めない）。 */
    @Test
    fun dottedSerialNamesRoundTrip() {
        val routes = jsonUIAppRoutes<DottedRoute>()
        val target = routes.target(DottedRoute.Item("が"))
        assertEquals("shop.item", target.route)
        assertEquals(JsonUIAppRouteMatch.Route(DottedRoute.Item("が")), routes.match(target.route, target.params))
        assertEquals("home", routes.target(DottedRoute.Home).route)
        assertTrue(routes.contains("shop.item"))
        assertFalse(routes.contains("item"))
    }

    /** 読めない形の型は、どの名前も型に無いとみなし、当てるたびに報告する。行き先も作れない。 */
    @Test
    fun unsupportedTypesReport() {
        val issues = mutableListOf<String>()
        val routes = jsonUIAppRoutes<RawRoute> { issues += it.key }
        assertFalse(routes.contains("rawRoute"))
        assertEquals(JsonUIAppRouteMatch.Other, routes.match("rawRoute"))
        assertEquals(listOf("invalidNavigation@route:rawRoute"), issues)
        assertFailsWith<IllegalArgumentException> { routes.target(RawRoute("x")) }

        val duplicated = jsonUIAppRoutes<DuplicatedRoute> { issues += it.key }
        assertFalse(duplicated.contains("settings"))
        assertEquals(JsonUIAppRouteMatch.Other, duplicated.match("settings"))
        assertEquals("invalidNavigation@route:settings", issues.last())
        assertFailsWith<IllegalArgumentException> { duplicated.target(DuplicatedRoute.Settings) }
    }

    /** `= null` を書いていない null 可のプロパティが null でも、アプリのコードから作った行き先を当て直すと同じ値に戻る。 */
    @Test
    fun nullablePropertiesWithoutADefaultRoundTrip() {
        val routes = jsonUIAppRoutes<RequiredNullableRoute>()
        val explicit = JsonValue.Object(mapOf("query" to JsonValue.Null))
        assertEquals(JsonUIAppRouteMatch.Route(RequiredNullableRoute.Find(null)), routes.match("find", explicit))
        assertEquals(JsonUIAppRouteMatch.Route(RequiredNullableRoute.Find(null)), routes.match("find", JsonValue.Object(emptyMap())))
        val failed = listOf(RequiredNullableRoute.Find("が"), RequiredNullableRoute.Find(null)).mapNotNull { route ->
            val target = routes.target(route)
            val back = routes.match(target.route, target.params)
            if (back == JsonUIAppRouteMatch.Route(route)) null else "$route -> ${target.params} -> $back"
        }
        assertEquals(emptyList(), failed)
    }
}
