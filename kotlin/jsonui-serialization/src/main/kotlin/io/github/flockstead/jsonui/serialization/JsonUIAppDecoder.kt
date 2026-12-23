package io.github.flockstead.jsonui.serialization

import io.github.flockstead.jsonui.core.JsonValue
import kotlinx.serialization.ExperimentalSerializationApi
import kotlinx.serialization.InternalSerializationApi
import kotlinx.serialization.KSerializer
import kotlinx.serialization.descriptors.PolymorphicKind
import kotlinx.serialization.descriptors.PrimitiveKind
import kotlinx.serialization.descriptors.SerialDescriptor
import kotlinx.serialization.descriptors.SerialKind
import kotlinx.serialization.descriptors.StructureKind
import kotlinx.serialization.descriptors.elementNames
import kotlinx.serialization.internal.AbstractPolymorphicSerializer
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import java.text.Normalizer

/**
 * アプリが型で宣言した名前と値（`custom` の `name` と `params`、`request` の `endpoint` と `params`）を、型に読んだ結果。
 * Swift の `JsonUIAppDecoding` と同じ。
 */
internal sealed interface JsonUIAppDecoding<out T> {
    /** 読めた。 */
    data class Decoded<T>(val value: T) : JsonUIAppDecoding<T>

    /** その名前が型に無い。 */
    data object Unknown : JsonUIAppDecoding<Nothing>

    /** 名前はあるが、`params` の形が合わない（キーが無い・型が違う・`params` がオブジェクトでない）。[reason] は理由。 */
    data class Mismatch(val reason: String) : JsonUIAppDecoding<Nothing>
}

/** sealed の型に、名前と `params` を読む（[JsonUIAppActions]・[JsonUIAppRequests] が使う）。 */
internal class JsonUIAppDecoder<T>(private val serializer: KSerializer<T>) {
    /** 型（sealed の親）のパッケージ（取れなければ `null`）。コンパイラが付けた子の名前を見分ける（[jsonName]）。 */
    val packageName: String? = packageOf(serializer)

    /** JSON の名前 → 型の中の名前（serialName）。 */
    private val names: Map<String, String> = actionNames(serializer.descriptor, packageName)

    /** 型が読めない形のときの理由（読めるなら `null`）。 */
    val problem: String? = shapeProblem(serializer.descriptor, packageName)

    /** [name] が型の子の名前か（読めない形の型なら `false`）。 */
    fun knows(name: String): Boolean = problem == null && name in names

    /** [name] と [params] を [T] に読む。 */
    fun decode(name: String, params: JsonValue): JsonUIAppDecoding<T> {
        if (problem != null) return JsonUIAppDecoding.Unknown
        val serialName = names[name] ?: return JsonUIAppDecoding.Unknown
        val fields = (params.toJsonElement() as? JsonObject) ?: return JsonUIAppDecoding.Mismatch("params must be an object")
        subclass(serializer.descriptor, serialName)?.let { descriptor ->
            paramsProblem(descriptor, fields, "")?.let { return JsonUIAppDecoding.Mismatch(it) }
        }
        val element = JsonObject(fields + (DISCRIMINATOR to JsonPrimitive(serialName)))
        // kotlinx.serialization の例外に限らず、アプリの serializer・init の例外（DateTimeParseException・IllegalStateException）や
        // Char の空文字の NoSuchElementException も形が合わないとする（Swift と同じく何を投げられても mismatch。#562）。
        // decode は suspend でないので CancellationException は来ない。Error（メモリ不足など）は捕まえない。
        return try {
            JsonUIAppDecoding.Decoded(JSON.decodeFromJsonElement(serializer, element))
        } catch (e: Exception) {
            JsonUIAppDecoding.Mismatch(mismatchReason(e))
        }
    }

    companion object {
        /**
         * 前もって見つけられなかった、形が合わない理由。kotlinx.serialization の文言は失敗した値と `JSON input: {…}`（`params` 全体）・
         * 型の完全な名前を含み、場所も最後の 1 段しか書かないので使わない（#563）。kotlinx.serialization の例外なら固定の
         * `params do not match`、アプリの serializer・init の例外なら、値を含まない例外の型の名前だけを添える（原因を探せるように）。
         */
        fun mismatchReason(e: Exception): String =
            if (e is IllegalArgumentException) "params do not match" else "params do not match (${e::class.simpleName ?: "exception"})"

        /** 型の名前を入れるキー（params のキーとぶつからない名前。読むときだけ使う）。 */
        const val DISCRIMINATOR = "\$jsonui.action"

        /** 余分なキーは読まない（Swift の合成した Decodable と同じ）。 */
        @OptIn(ExperimentalSerializationApi::class)
        val JSON = Json {
            ignoreUnknownKeys = true
            // 既定値の無い null 可のプロパティもキーを省ける（Swift の Optional と同じ。target が null を書かない行き先を
            // 同じ型の match で読み直せる。#569）。
            explicitNulls = false
            classDiscriminator = DISCRIMINATOR
        }

        /** 型の JSON の名前の表（JSON の名前 → serialName）。sealed なら子ごと。名前の決まりは [jsonName]。 */
        fun actionNames(descriptor: SerialDescriptor, packageName: String? = null): Map<String, String> =
            serialNames(descriptor).associateBy { jsonName(it, descriptor.serialName, packageName) }

        /**
         * sealed の serializer の親のクラスのパッケージ。`Class.name` は入れ子を `$` で書くので、最後の `.` より前がパッケージ
         * （既定のパッケージなら空）。sealed の serializer でなければ `null`。
         */
        @OptIn(InternalSerializationApi::class)
        fun packageOf(serializer: KSerializer<*>): String? =
            (serializer as? AbstractPolymorphicSerializer<*>)?.baseClass?.java?.name?.substringBeforeLast('.', missingDelimiterValue = "")

        /** sealed の子の serialName。sealed の記述は「type」「value」の 2 つで、value の要素が子。sealed でなければ空。 */
        @OptIn(ExperimentalSerializationApi::class)
        private fun serialNames(descriptor: SerialDescriptor): List<String> =
            if (descriptor.kind == PolymorphicKind.SEALED) descriptor.getElementDescriptor(1).elementNames.toList() else emptyList()

        /** 読めない形の理由。sealed でない・JSON の名前が重なる子がある。 */
        @OptIn(ExperimentalSerializationApi::class)
        fun shapeProblem(descriptor: SerialDescriptor, packageName: String? = null): String? {
            if (descriptor.kind != PolymorphicKind.SEALED) return "${descriptor.serialName} is not a sealed interface or class"
            val duplicated = serialNames(descriptor)
                .groupBy { jsonName(it, descriptor.serialName, packageName) }
                .filterValues { it.size > 1 }
                .keys
            if (duplicated.isNotEmpty()) return "${descriptor.serialName} has more than one case named ${duplicated.sorted().joinToString()}"
            return null
        }

        /**
         * sealed の子ごとの、JSON の名前 → params のキー → (型, 必須か)。能力宣言（[JsonUIAppCapabilities]）を作るのに使う。
         * 型は string・number・integer・boolean・object・array・any（null 可のキーは any）。省けるのは既定値のあるキーと null 可のキー。
         */
        fun paramsOf(descriptor: SerialDescriptor, packageName: String? = null): Map<String, Map<String, Pair<String, Boolean>>> =
            serialNames(descriptor).associate { serialName ->
                val child = subclass(descriptor, serialName)
                val keys = if (child == null) {
                    emptyMap()
                } else {
                    (0 until child.elementsCount).associate { i ->
                        val element = child.getElementDescriptor(i)
                        // null 可のキーは null も受けるので、型は any（検査が null を誤りにしない）。
                        val type = if (element.isNullable) "any" else typeName(element)
                        child.getElementName(i) to (type to (!child.isElementOptional(i) && !element.isNullable))
                    }
                }
                jsonName(serialName, descriptor.serialName, packageName) to keys
            }

        /** 値の記述の、能力宣言の型の名前。 */
        private fun typeName(descriptor: SerialDescriptor): String {
            if (descriptor.isInline && descriptor.elementsCount > 0) return typeName(descriptor.getElementDescriptor(0))
            // JsonPrimitive の記述は STRING だが、数・真偽値も受ける。
            if (descriptor.serialName == "kotlinx.serialization.json.JsonPrimitive") return "any"
            return when (descriptor.kind) {
                PrimitiveKind.STRING, PrimitiveKind.CHAR, SerialKind.ENUM -> "string"
                PrimitiveKind.BOOLEAN -> "boolean"
                PrimitiveKind.BYTE, PrimitiveKind.SHORT, PrimitiveKind.INT, PrimitiveKind.LONG -> "integer"
                PrimitiveKind.FLOAT, PrimitiveKind.DOUBLE -> "number"
                StructureKind.CLASS, StructureKind.OBJECT, StructureKind.MAP -> "object"
                StructureKind.LIST -> "array"
                else -> "any"
            }
        }

        /** sealed の [serialName] の子の記述。 */
        private fun subclass(descriptor: SerialDescriptor, serialName: String): SerialDescriptor? {
            val value = descriptor.getElementDescriptor(1)
            val index = value.getElementIndex(serialName).takeIf { it >= 0 } ?: return null
            return value.getElementDescriptor(index)
        }

        /**
         * 読む前に記述（descriptor）と並べて見つける、形が合わない所の説明（場所は `inner.n`・`list.1` のようにキーと添字を
         * つなぐ。Swift の codingPath と同じ形で、値は写さない。#563）。見つからなければ `null` で、kotlinx.serialization に読ませる。
         * - 無いキー（既定値が無く null 可でもない）: `'<場所>' is missing`
         * - null を許さない所の null: `'<場所>' is null`
         * - 数・真偽値のところの文字列（kotlinx.serialization は `"3"` を数として読む）・文字列の値の enum のところの数・真偽値:
         *   `'<場所>' has a wrong type`（Swift の JSONDecoder と同じく読まない）
         * 入れ子のクラス・リスト・辞書の値・value class の中も見る。
         */
        private fun paramsProblem(descriptor: SerialDescriptor, element: JsonElement, at: String): String? {
            val kind = descriptor.kind
            if (element is JsonNull) return if (descriptor.isNullable) null else "'$at' is null"
            return when {
                kind is PrimitiveKind && kind != PrimitiveKind.STRING && kind != PrimitiveKind.CHAR ->
                    if (element is JsonPrimitive && element.isString) "'$at' has a wrong type" else null
                // 逆に、文字列の値の enum に引用符の無い数・真偽値が来ても読まない（Swift の String の生の値の enum と同じ。#566）。
                kind == SerialKind.ENUM -> if (element is JsonPrimitive && !element.isString) "'$at' has a wrong type" else null
                // value class は中身の型と同じ形で書く。記述の kind は CLASS なので、CLASS の枝より先に見る（中身が辞書・クラスでも届く。#567）。
                descriptor.isInline && descriptor.elementsCount > 0 -> paramsProblem(descriptor.getElementDescriptor(0), element, at)
                kind == StructureKind.CLASS && element is JsonObject ->
                    (0 until descriptor.elementsCount).firstNotNullOfOrNull { i ->
                        val key = descriptor.getElementName(i)
                        val child = descriptor.getElementDescriptor(i)
                        val place = if (at.isEmpty()) key else "$at.$key"
                        val value = element[key]
                        when {
                            value != null -> paramsProblem(child, value, place)
                            !descriptor.isElementOptional(i) && !child.isNullable -> "'$place' is missing"
                            else -> null
                        }
                    }
                kind == StructureKind.LIST && element is JsonArray ->
                    element.withIndex().firstNotNullOfOrNull { (i, item) ->
                        paramsProblem(descriptor.getElementDescriptor(0), item, if (at.isEmpty()) "$i" else "$at.$i")
                    }
                // 辞書は値だけを見る（JSON のキーはいつも文字列）。キーは params の値でなく場所として書く（Swift と同じ）。
                kind == StructureKind.MAP && element is JsonObject ->
                    element.entries.firstNotNullOfOrNull { (key, value) ->
                        paramsProblem(descriptor.getElementDescriptor(1), value, if (at.isEmpty()) key else "$at.$key")
                    }
                else -> null
            }
        }

        /**
         * sealed の型（serialName が [parent]、パッケージが [packageName]）の子の [serialName] から、JSON の名前を決める。
         *
         * - コンパイラが付けた名前（クラスの完全な名前）は、最後の `.` の後ろを先頭を小文字にしたもの
         *   （`com.example.AppAction.AddFavorite` → `addFavorite`）。sealed の子は親と同じパッケージにしか置けないので、
         *   親のパッケージで始まる名前をコンパイラが付けた名前とみなす。
         * - `@SerialName` で書いた名前は、`.` を含んでいてもそのまま（`@SerialName("cafe.product")` → `cafe.product`）。
         *   ただし親のパッケージで始まる名前は、コンパイラが付けた名前と見分けられないので縮める。
         * - [packageName] が取れないときは [parent] の最後の `.` より前をパッケージとみなす。パッケージが空（既定のパッケージ）
         *   なら、`.` を含む名前はどれもコンパイラが付けた名前とみなす（見分けられないため）。[packageName] が空と分かって
         *   いれば、`.` の無い名前（親の外の子）も先頭を小文字にする（`@SerialName("Shop")` も `shop` になる）。
         */
        fun jsonName(serialName: String, parent: String, packageName: String? = null): String {
            // 既定のパッケージ（packageName が空）の親の外に置いた子は、コンパイラが `.` の無い名前（クラスの名前）を付ける。
            // 書いた名前と見分けられないので、これもコンパイラが付けた名前とみなす（#571）。
            if ('.' !in serialName) return if (packageName == "") serialName.replaceFirstChar { it.lowercaseChar() } else serialName
            val pkg = packageName ?: parent.substringBeforeLast('.', missingDelimiterValue = "")
            val generated = pkg.isEmpty() || serialName.startsWith("$pkg.")
            if (!generated) return serialName
            return serialName.substringAfterLast('.').replaceFirstChar { it.lowercaseChar() }
        }
    }
}

/** JsonUI の値を kotlinx.serialization の JSON にする。整数の数は整数として書く（`3` を `Int` で読めるように）。 */
internal fun JsonValue.toJsonElement(): JsonElement = when (this) {
    JsonValue.Null -> JsonNull
    is JsonValue.Bool -> JsonPrimitive(value)
    is JsonValue.Str -> JsonPrimitive(value)
    is JsonValue.Number -> {
        val n = value
        if (n == kotlin.math.floor(n) && n >= Long.MIN_VALUE.toDouble() && n < Long.MAX_VALUE.toDouble()) JsonPrimitive(n.toLong()) else JsonPrimitive(n)
    }
    is JsonValue.Array -> JsonArray(items.map { it.toJsonElement() })
    is JsonValue.Object -> JsonObject(fields.mapValues { it.value.toJsonElement() })
}

/** kotlinx.serialization の JSON を JsonUI の値にする。数として読めない・有限でない数（`1e400` のような書き方）があれば `null`。 */
internal fun JsonElement.toJsonValue(): JsonValue? = when (this) {
    JsonNull -> JsonValue.Null
    is JsonPrimitive -> when {
        isString -> JsonValue.Str(content)
        else -> booleanOrNull?.let { JsonValue.Bool(it) } ?: content.toDoubleOrNull()?.takeIf { it.isFinite() }?.let { JsonValue.Number(it) }
    }
    is JsonArray -> map { it.toJsonValue() ?: return null }.let { JsonValue.Array(it) }
    // 正規等価なキー（NFC と NFD の「が」）は 1 つにまとめ、最初の綴りのキーで後の値を持つ（仕様 8 節・JsonValue.parse と同じ。#568）。
    is JsonObject -> {
        val fields = LinkedHashMap<String, JsonValue>()
        val spellings = HashMap<String, String>()
        for ((key, element) in this) {
            val value = element.toJsonValue() ?: return null
            fields[spellings.getOrPut(if (Normalizer.isNormalized(key, Normalizer.Form.NFD)) key else Normalizer.normalize(key, Normalizer.Form.NFD)) { key }] = value
        }
        JsonValue.Object(fields)
    }
}
