package io.github.flockstead.jsonui.serialization

import io.github.flockstead.jsonui.core.JsonUI
import io.github.flockstead.jsonui.core.JsonValue
import kotlinx.serialization.KSerializer

/**
 * アプリの式の関数の引数の数（[maxArgs] が `null` なら上限なし）。能力宣言（[JsonUIAppCapabilities]）に書く。
 * [minArgs] は 0 以上、[maxArgs] は [minArgs] 以上（外れたものは宣言に書かない）。
 */
public class JsonUIFunctionArity(public val minArgs: Int, public val maxArgs: Int?) {
    override fun equals(other: Any?): Boolean = other is JsonUIFunctionArity && other.minArgs == minArgs && other.maxArgs == maxArgs

    override fun hashCode(): Int = 31 * minArgs + (maxArgs ?: -1)

    override fun toString(): String = "JsonUIFunctionArity(minArgs=$minArgs, maxArgs=$maxArgs)"
}

/**
 * アプリの能力宣言（`schema/app-capabilities.schema.json`。#1069）を、アプリの型と登録から作る・確かめる。
 *
 * 宣言は、公開前の検査（`check-screens --capabilities`）が読み、アプリが受けない `custom`・書き忘れた `params`・宣言に無い `env` の
 * キーなどを使う画面を知らせる。手で書くとアプリとずれるので、`custom`（[JsonUIAppAction] の型）とアプリの画面（[JsonUIAppRoute]
 * の型）は型から作り、アプリのユニットテストで「置いた宣言 = 型から作った宣言」を確かめる（ずれたらアプリの CI が落ちる）。
 *
 * ```kotlin
 * @Test fun capabilitiesMatchTheTypes() {
 *     val declared = JsonValue.parse(File("../shared/capabilities.json").readText())
 *     assertEquals(emptyList(), JsonUIAppCapabilities.differences(declared, serializer<AppAction>(), serializer<AppRoute>()))
 * }
 * ```
 *
 * 型の名前・キーは [JsonUIAppActions]・[JsonUIAppRoutes] が読むときと同じ（子のクラスの名前の先頭を小文字に、`@SerialName` が
 * あればそれ）。キーの型は string（文字列・文字・enum）・integer（整数）・number（小数）・boolean・object（クラス・辞書）・
 * array（リスト）・any（null 可のキー・JSON の値そのもの・それ以外）。省けるのは既定値のあるキーと null 可のキー（必須でない）。
 * 検査が見るのは JSON の型までで、整数の範囲・1 文字か・enum の値は見ない。読めない形の型（sealed でない・名前が重なる）は、
 * 宣言ではその項目を書かず（検査はその項目を見ない）、[differences] は型が読めないことを返す。
 */
public object JsonUIAppCapabilities {
    /**
     * 宣言の JSON を作る。渡さない項目（`null`）は書かない（検査はその項目を見ない）。[library] の既定はこのライブラリの版。
     * [components] はカスタムコンポーネントの type → props のキー（`null` なら props を見ない）。
     */
    public fun declaration(
        actions: KSerializer<out JsonUIAppAction>? = null,
        routes: KSerializer<out JsonUIAppRoute>? = null,
        functions: Map<String, JsonUIFunctionArity>? = null,
        components: Map<String, List<String>?>? = null,
        env: List<String>? = null,
        library: String = JsonUI.VERSION,
    ): JsonValue {
        val out = LinkedHashMap<String, JsonValue>()
        out["library"] = JsonValue.Str(library)
        components?.let { map ->
            out["components"] = JsonValue.Object(
                map.toSortedMap().mapValues { (_, props) ->
                    JsonValue.Object(props?.let { mapOf("props" to JsonValue.Array(it.distinct().map(JsonValue::Str))) } ?: emptyMap())
                },
            )
        }
        actions?.let { serializer -> section(serializer)?.let { out["custom"] = it } }
        functions?.let { map ->
            out["functions"] = JsonValue.Object(
                map.filterValues { it.minArgs >= 0 && (it.maxArgs == null || it.maxArgs >= it.minArgs) }.toSortedMap().mapValues { (_, f) ->
                    JsonValue.Object(
                        mapOf(
                            "minArgs" to JsonValue.Number(f.minArgs.toDouble()),
                            "maxArgs" to (f.maxArgs?.let { JsonValue.Number(it.toDouble()) } ?: JsonValue.Null),
                        ),
                    )
                },
            )
        }
        routes?.let { serializer -> section(serializer)?.let { out["routes"] = it } }
        env?.let { out["env"] = JsonValue.Array(it.distinct().sorted().map(JsonValue::Str)) }
        return JsonValue.Object(out)
    }

    /**
     * 置いた宣言 [declared] の `custom` と `routes` が、型 [actions]・[routes] から作るものと同じか。違いを 1 つずつ説明した一覧を返す
     * （同じなら空）。型を渡さない項目は比べない。名前の足りない・余分、キーの足りない・余分、型・必須の違いを挙げる。
     */
    public fun differences(
        declared: JsonValue,
        actions: KSerializer<out JsonUIAppAction>? = null,
        routes: KSerializer<out JsonUIAppRoute>? = null,
    ): List<String> {
        val out = mutableListOf<String>()
        actions?.let { compare("custom", declared["custom"], it, out) }
        routes?.let { compare("routes", declared["routes"], it, out) }
        return out
    }

    /** 型の子ごとの { name: { params: { key: { type, required } } } }。読めない形の型は null。 */
    private fun section(serializer: KSerializer<*>): JsonValue? {
        val decoder = JsonUIAppDecoder(serializer)
        if (decoder.problem != null) return null
        val params = JsonUIAppDecoder.paramsOf(serializer.descriptor, decoder.packageName)
        return JsonValue.Object(
            params.toSortedMap().mapValues { (_, keys) ->
                JsonValue.Object(
                    mapOf(
                        "params" to JsonValue.Object(
                            keys.toSortedMap().mapValues { (_, rule) ->
                                val (type, required) = rule
                                JsonValue.Object(
                                    if (required) {
                                        mapOf("type" to JsonValue.Str(type), "required" to JsonValue.Bool(true))
                                    } else {
                                        mapOf("type" to JsonValue.Str(type))
                                    },
                                )
                            },
                        ),
                    ),
                )
            },
        )
    }

    private fun compare(kind: String, declared: JsonValue?, serializer: KSerializer<*>, out: MutableList<String>) {
        val expected = section(serializer)
        if (expected == null) {
            out += "$kind: 型が読めない（${JsonUIAppDecoder(serializer).problem}）"
            return
        }
        val have = declared?.objectValue
        val want = expected.objectValue.orEmpty()
        if (have == null) {
            out += "$kind: 宣言に無い（型から作ると ${want.keys.sorted().joinToString()}）"
            return
        }
        for (name in (have.keys + want.keys).toSortedSet()) {
            val h = have[name]
            val w = want[name]
            when {
                h == null -> out += "$kind.$name: 型にあるが宣言に無い"
                w == null -> out += "$kind.$name: 宣言にあるが型に無い（アプリは受けない）"
                else -> compareParams("$kind.$name", h["params"]?.objectValue, w["params"]?.objectValue.orEmpty(), out)
            }
        }
    }

    private fun compareParams(at: String, have: Map<String, JsonValue>?, want: Map<String, JsonValue>, out: MutableList<String>) {
        // params を書かない宣言は、検査が params を見ない（型と比べられない）。
        if (have == null) {
            out += "$at.params: 宣言に無い（型から作ると ${want.keys.sorted().joinToString().ifEmpty { "キー無し" }}）"
            return
        }
        for (key in (have.keys + want.keys).toSortedSet()) {
            val h = have[key]
            val w = want[key]
            when {
                h == null -> out += "$at.params.$key: 型にあるが宣言に無い"
                w == null -> out += "$at.params.$key: 宣言にあるが型に無い"
                else -> {
                    val hType = h["type"]?.stringValue ?: "any"
                    val wType = w["type"]?.stringValue ?: "any"
                    if (hType != wType) out += "$at.params.$key: 型は $wType（宣言は $hType）"
                    val hRequired = h["required"]?.boolValue ?: false
                    val wRequired = w["required"]?.boolValue ?: false
                    if (hRequired != wRequired) out += "$at.params.$key: 型では${if (wRequired) "必須" else "省ける"}（宣言は${if (hRequired) "必須" else "省ける"}）"
                }
            }
        }
    }
}
