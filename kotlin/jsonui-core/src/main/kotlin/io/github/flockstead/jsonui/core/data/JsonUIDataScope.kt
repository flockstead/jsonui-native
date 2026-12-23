package io.github.flockstead.jsonui.core.data

import io.github.flockstead.jsonui.core.JsonKeys
import io.github.flockstead.jsonui.core.JsonPath
import io.github.flockstead.jsonui.core.JsonUIStore
import io.github.flockstead.jsonui.core.JsonValue

/**
 * ノードに書いた `data` の見える範囲（`docs/spec/schema-v1.md` の 11.1 節）。
 *
 * ノードの `data` は、そのノードの子孫からだけ見えます。名前が重なったら内側が優先です。
 * レンダラは、`data` を持つノードに入るたびに [entering] で 1 段足し、子孫の式は
 * [JsonUIStore.scope] に範囲を渡して評価します。値は Store の `nodeData.<owner>.<名前>` に置かれます
 * （そのノードの [JsonUIDataSources] を `owner` 付きで作る）。
 */
public class JsonUIDataScope private constructor(
    /** 外側から順の段。 */
    public val layers: List<Layer>,
) {
    /** 画面の `data` だけが見える範囲。 */
    public constructor() : this(emptyList())

    /**
     * 1 つのノードの `data`。
     *
     * @property owner ノードを区別する文字列。[JsonUIDataScope.owner] で作る。
     * @property names 宣言した名前。
     */
    public data class Layer(val owner: String, val names: List<String>)

    /** 名前が指すデータソース。 */
    public sealed interface Target {
        /** 値が置かれる Store のパス。 */
        public val path: JsonPath

        /** 持ち主のノード。画面の `data` なら `null`。 */
        public val owner: String?

        /** 画面の `data`。 */
        public data class Screen(val name: String) : Target {
            override val path: JsonPath get() = JsonPath.of(JsonUIStore.DATA_SCOPE, name)
            override val owner: String? get() = null
        }

        /** ノード [owner] の `data`。 */
        public data class Node(override val owner: String, val name: String) : Target {
            override val path: JsonPath get() = JsonPath.of(JsonUIStore.NODE_DATA_SCOPE, owner, name)
        }
    }

    /** [owner] のノードの `data`（名前 [names]）に入った範囲を返します。名前が無ければ何も足しません。 */
    public fun entering(owner: String, names: Iterable<String>): JsonUIDataScope {
        val list = names.toList()
        if (list.isEmpty()) return this
        return JsonUIDataScope(layers + Layer(owner, list))
    }

    /**
     * [name] のデータソース（内側から探す）。名前は完全一致（コードポイントの並び）で引きます。
     * 内側に正規等価で綴りの違う名前が宣言されていたら、外側の [name] は隠されていて見えないので `null`。
     * どの段にも無ければ画面の `data`。
     */
    public fun target(name: String): Target? {
        val c = JsonKeys.canonical(name)
        for (layer in layers.asReversed()) {
            if (name in layer.names) return Target.Node(layer.owner, name)
            if (layer.names.any { JsonKeys.canonical(it) == c }) return null
        }
        return Target.Screen(name)
    }

    /** 式から見える `data`。画面の `data` に、外側から順に各段の名前の値を重ねる（無ければ `null`）。 */
    internal fun overlay(screen: JsonValue, store: JsonUIStore): JsonValue {
        if (layers.isEmpty()) return screen
        val fields = LinkedHashMap((screen as? JsonValue.Object)?.fields ?: emptyMap())
        for (layer in layers) {
            for (name in layer.names) {
                // 正規等価な外側のキーを外してから入れる（綴りは内側のものにする）。
                val c = JsonKeys.canonical(name)
                fields.keys.removeAll { JsonKeys.canonical(it) == c }
                fields[name] = store.value(JsonPath.of(JsonUIStore.NODE_DATA_SCOPE, layer.owner, name))
            }
        }
        return JsonValue.Object(fields)
    }

    override fun equals(other: Any?): Boolean = other is JsonUIDataScope && other.layers == layers

    override fun hashCode(): Int = layers.hashCode()

    public companion object {
        /**
         * ノードを区別する `owner` を作ります。[location] はノードの場所（`root.children.0` など）、[itemKeys] は
         * そのノードを囲む `list` / `grid` の項目のキー（外側から順。`JsonUIListEntry.key`）。
         *
         * キーはコードポイントを 16 進で並べるので、正規等価で綴りの違うキー（NFC と NFD）も別の `owner` になります。
         */
        public fun owner(location: String, itemKeys: List<String>): String = buildString {
            append(location)
            for (key in itemKeys) {
                append('/')
                append(key.codePoints().toArray().joinToString("-") { Integer.toHexString(it) })
            }
        }
    }
}
