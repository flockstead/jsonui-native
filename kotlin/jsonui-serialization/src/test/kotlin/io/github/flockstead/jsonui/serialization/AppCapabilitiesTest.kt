package io.github.flockstead.jsonui.serialization

import io.github.flockstead.jsonui.core.JsonUI
import io.github.flockstead.jsonui.core.JsonValue
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.serializer
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

@Serializable
private sealed interface CapsAction : JsonUIAppAction {
    @Serializable
    data class Share(val id: String, val note: String? = null) : CapsAction

    @Serializable
    data class Rate(val stars: Int, val score: Double = 0.0, val tags: List<String> = emptyList(), val on: Boolean) : CapsAction

    @Serializable
    data object Logout : CapsAction

    @Serializable
    @SerialName("お気に入り")
    data class Favorite(val item: Item) : CapsAction

    /** 入れ子でも親を実装しない型は子ではない（宣言に出ない）。 */
    @Serializable
    data class Item(val id: String)
}

@Serializable
@JvmInline
private value class CapsId(val value: Long)

@Serializable
private enum class CapsColor { Red, Blue }

@Serializable
private sealed interface WideAction : JsonUIAppAction {
    @Serializable
    data class Wide(
        val note: String?,
        val id: CapsId,
        val color: CapsColor,
        val tags: Map<String, Int>,
        val count: Long,
        val letter: Char,
        val raw: kotlinx.serialization.json.JsonPrimitive,
    ) : WideAction

    @Serializable
    sealed interface Group : WideAction {
        @Serializable
        data class Leaf(val x: Int) : Group
    }
}

@Serializable
private data class CapsNotSealed(val x: Int) : JsonUIAppAction

@Serializable
private sealed interface CapsRoute : JsonUIAppRoute {
    @Serializable
    data class Product(val id: String) : CapsRoute
}

/** 能力宣言（[JsonUIAppCapabilities]、#1069）を型から作り、置いた宣言との違いを挙げる。 */
class AppCapabilitiesTest {
    private val parsed = JsonValue.parse(
        """
        {"library":"0.1.0","custom":{
          "share":{"params":{"id":{"type":"string","required":true},"note":{"type":"any"}}},
          "rate":{"params":{"stars":{"type":"integer","required":true},"score":{"type":"number"},"tags":{"type":"array"},"on":{"type":"boolean","required":true}}},
          "logout":{"params":{}},
          "お気に入り":{"params":{"item":{"type":"object","required":true}}}
        },"routes":{"product":{"params":{"id":{"type":"string","required":true}}}}}
        """,
    )

    @Test
    fun declarationFromTheTypes() {
        val made = JsonUIAppCapabilities.declaration(
            actions = serializer<CapsAction>(),
            routes = serializer<CapsRoute>(),
            functions = mapOf("price" to JsonUIFunctionArity(1, 2), "join" to JsonUIFunctionArity(0, null)),
            components = mapOf("rating" to listOf("value"), "badge" to null),
            env = listOf("locale"),
        )
        assertEquals(JsonUI.VERSION, made["library"]?.stringValue)
        assertEquals(parsed["custom"], made["custom"])
        assertEquals(parsed["routes"], made["routes"])
        assertEquals(JsonValue.Null, made["functions"]?.get("join")?.get("maxArgs"))
        assertEquals(JsonValue.Object(emptyMap()), made["components"]?.get("badge"))
        assertEquals(null, JsonUIAppCapabilities.declaration()["custom"])
        assertEquals(emptyList(), JsonUIAppCapabilities.differences(parsed, serializer<CapsAction>(), serializer<CapsRoute>()))
    }

    @Test
    fun differencesNameEachMismatch() {
        val declared = JsonValue.parse(
            """
            {"custom":{
              "share":{"params":{"id":{"type":"integer","required":true},"extra":{}}},
              "rate":{"params":{"stars":{"type":"integer"},"score":{"type":"number"},"tags":{"type":"array"},"on":{"type":"boolean","required":true}}},
              "logout":{},
              "gone":{"params":{}}
            }}
            """,
        )
        assertEquals(
            listOf(
                "custom.gone: 宣言にあるが型に無い（アプリは受けない）",
                "custom.logout.params: 宣言に無い（型から作ると キー無し）",
                "custom.rate.params.stars: 型では必須（宣言は省ける）",
                "custom.share.params.extra: 宣言にあるが型に無い",
                "custom.share.params.id: 型は string（宣言は integer）",
                "custom.share.params.note: 型にあるが宣言に無い",
                "custom.お気に入り: 型にあるが宣言に無い",
                "routes: 宣言に無い（型から作ると product）",
            ),
            JsonUIAppCapabilities.differences(declared, serializer<CapsAction>(), serializer<CapsRoute>()),
        )
        // 型を渡さない項目は比べない。
        assertTrue(JsonUIAppCapabilities.differences(declared).isEmpty())
    }

    @Test
    fun keyTypesNullableAndNestedTypes() {
        val made = JsonUIAppCapabilities.declaration(actions = serializer<WideAction>())
        val wide = made["custom"]?.get("wide")?.get("params")
        val type = { key: String -> wide?.get(key)?.get("type")?.stringValue }
        val required = { key: String -> wide?.get(key)?.get("required")?.boolValue ?: false }
        // null 可のキーは既定値が無くても省けて、null も受けるので any。
        assertEquals("any", type("note"))
        assertEquals(false, required("note"))
        assertEquals("integer", type("id"))
        assertEquals(true, required("id"))
        assertEquals("string", type("color"))
        assertEquals("object", type("tags"))
        assertEquals("integer", type("count"))
        assertEquals("string", type("letter"))
        assertEquals("any", type("raw"))
        // 入れ子の sealed の子は平らに並ぶ。
        assertEquals("integer", made["custom"]?.get("leaf")?.get("params")?.get("x")?.get("type")?.stringValue)
    }

    @Test
    fun unreadableTypesAndBadArgumentsAreNotDeclared() {
        val made = JsonUIAppCapabilities.declaration(
            actions = serializer<CapsNotSealed>(),
            functions = mapOf("bad" to JsonUIFunctionArity(-1, -5), "ok" to JsonUIFunctionArity(1, 1)),
            components = mapOf("c" to listOf("x", "x")),
            env = listOf("b", "a", "b"),
        )
        // 読めない型は custom を書かない（「custom は 1 つも無い」と読まれない）。
        assertEquals(null, made["custom"])
        assertEquals(setOf("ok"), made["functions"]?.objectValue?.keys)
        assertEquals(JsonValue.Array(listOf(JsonValue.Str("x"))), made["components"]?.get("c")?.get("props"))
        assertEquals(JsonValue.Array(listOf(JsonValue.Str("a"), JsonValue.Str("b"))), made["env"])
        val diff = JsonUIAppCapabilities.differences(parsed, serializer<CapsNotSealed>())
        assertEquals(1, diff.size)
        assertTrue(diff.single().startsWith("custom: 型が読めない"), diff.single())
        // 宣言がオブジェクトでなければ、項目が無いと言う。
        assertEquals(listOf("routes: 宣言に無い（型から作ると product）"), JsonUIAppCapabilities.differences(JsonValue.Array(emptyList()), routes = serializer<CapsRoute>()))
    }
}
