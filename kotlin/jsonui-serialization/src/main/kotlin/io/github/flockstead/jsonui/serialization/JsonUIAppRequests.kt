package io.github.flockstead.jsonui.serialization

import io.github.flockstead.jsonui.core.JsonUIIssue
import io.github.flockstead.jsonui.core.JsonUIIssueReporter
import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.action.JsonUIDataFetcher
import io.github.flockstead.jsonui.core.action.JsonUIError
import kotlinx.coroutines.flow.Flow
import kotlinx.serialization.KSerializer
import kotlinx.serialization.SerializationException
import kotlinx.serialization.SerializationStrategy
import kotlinx.serialization.descriptors.SerialDescriptor
import kotlinx.serialization.encoding.Decoder
import kotlinx.serialization.encoding.Encoder
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.serializer

/**
 * アプリの API のリクエスト（`data` と `request` アクションの `request`）を、型で宣言するための印。
 *
 * リクエストを 1 つの `@Serializable sealed interface` で宣言し、子をリクエストごとに書きます。子のクラスの名前（先頭を
 * 小文字にしたもの）が JSON の `endpoint`、プロパティが `params` のキーになります（[JsonUIAppAction] と同じ決まり）。
 *
 * ```kotlin
 * @Serializable sealed interface AppRequest : JsonUIAppRequest {
 *     @Serializable data class Product(val id: String) : AppRequest                        // "endpoint": "product"
 *     @Serializable data class Reviews(val id: String, val cursor: String? = null) : AppRequest  // 既定値のあるキーは省ける
 *     @Serializable data object Featured : AppRequest                                       // params は省ける
 * }
 * ```
 *
 * Swift の `JsonUIAppRequest`（`enum` の case）と同じ名前・同じキーになるように宣言してください（`Int` は 32 ビット。
 * Swift は `Int32`）。sealed でない型は読めないので、取得のたびに失敗にします。
 */
public interface JsonUIAppRequest

/**
 * アプリの API のリクエストの型（[JsonUIAppRequest]）で取得する Fetcher。
 *
 * `{"endpoint": <名前>, "params": {…}}` の形のリクエストのうち、名前が型にあるものだけを読んで [perform] に渡し、返した値を
 * 画面に渡します。ほかのリクエスト（`{"screen": …}` など）は [next] に渡します。応答の型は [jsonUIValue] で JsonUI の値にします
 * （Kotlin は型ごとの serializer がコンパイル時に要るため。Swift は `Encodable` をそのまま返す）。
 *
 * ```kotlin
 * val fetcher = jsonUIAppRequests<AppRequest>(next = cdn) { request ->
 *     when (request) {              // 子を足すと、書き忘れはコンパイルで分かる
 *         is AppRequest.Product -> jsonUIValue(api.product(request.id))     // Product は @Serializable
 *         is AppRequest.Reviews -> jsonUIValue(api.reviews(request.id, request.cursor))
 *         AppRequest.Featured -> jsonUIValue(api.featured())
 *     }
 * }
 * JsonUIConfiguration(dataFetcher = fetcher) { JsonUIView(document) }
 * ```
 *
 * - 応答は [jsonUIValue] で作るか、JsonUI の値をそのまま返します。`null` のプロパティはキーを書かず、既定値のある
 *   プロパティは書きます（Swift も同じ）。マップのキーは文字列か enum にし、子のある sealed は応答に入れないでください
 *   （Swift の enum と形が変わる）。日時は ISO 8601 の文字列にし、文字列のまま比べず式の `timestamp()` で読んでください。
 *   JSON にできない値（`Double.NaN` など）は `"<名前>: the response cannot be encoded"` の失敗にし、理由を [report] に
 *   `invalidDataSource` で報告します。
 * - [perform] が投げたら、そのまま投げます（[JsonUIError] なら `message` と `data` が JSON から読める）。
 * - 名前はあるが `params` の形が合わなければ、[perform] を呼ばずに `"<名前>: params do not match: …"` の失敗。
 *   サーバの JSON の誤りなので、[report] に `invalidDataSource`（場所は `request:<名前>`）も報告する。
 *   `params` が無いリクエストは、空の `params` とみなします。省けるのは null 可の型（`String?`。`= null` は書かなくてよい）の
 *   プロパティだけにしてください（Swift の合成した `Decodable` は、ほかの既定値を読まない）。
 * - 型が読めない形（sealed でない・名前が重なる子がある）なら、`endpoint` のあるリクエストはどれも失敗にし、
 *   `invalidDataSource` を報告する（型の宣言の誤りなので、[next] には渡さない）。
 * - 名前が型に無いリクエスト・`endpoint` が文字列でないリクエストは [next] に渡す。[next] が無ければ
 *   `unknown endpoint: <名前>`（`data` は名前）か `unknown request` の失敗。
 * - 購読（[values]）は、型にあるリクエストでは使わず、[fetch] を 1 回呼びます。ほかは [next] の購読に渡します。
 */
public class JsonUIAppRequests<R : JsonUIAppRequest>(
    serializer: KSerializer<R>,
    private val next: JsonUIDataFetcher? = null,
    private val report: JsonUIIssueReporter? = null,
    private val perform: suspend (R) -> JsonValue,
) : JsonUIDataFetcher {
    private val decoder = JsonUIAppDecoder(serializer)

    override suspend fun fetch(request: JsonValue): JsonValue = when (val route = route(request)) {
        is Route.Next -> when {
            next != null -> next.fetch(request)
            route.endpoint != null -> throw JsonUIError("unknown endpoint: ${route.endpoint}", JsonValue.Str(route.endpoint))
            else -> throw JsonUIError("unknown request")
        }
        is Route.Failure -> {
            report?.invoke(JsonUIIssue(JsonUIIssue.Code.INVALID_DATA_SOURCE, "request:${route.endpoint}", route.message))
            throw JsonUIError(route.message)
        }
        is Route.Request -> try {
            perform(route.request)
        } catch (e: JsonUIEncodingException) {
            val message = "${route.endpoint}: the response cannot be encoded"
            report?.invoke(JsonUIIssue(JsonUIIssue.Code.INVALID_DATA_SOURCE, "request:${route.endpoint}", "$message: ${e.message}"))
            throw JsonUIError(message)
        }
    }

    override fun values(request: JsonValue): Flow<JsonValue>? = if (route(request) is Route.Next) next?.values(request) else null

    /** リクエストの行き先。 */
    internal sealed interface Route<out R> {
        /** 型に無い（[endpoint] は名前。文字列でなければ `null`）。 */
        data class Next(val endpoint: String?) : Route<Nothing>

        /** 型にあるが読めない（[message] は失敗の文言）。 */
        data class Failure(val endpoint: String, val message: String) : Route<Nothing>

        /** 読めた。 */
        data class Request<R>(val endpoint: String, val request: R) : Route<R>
    }

    /** リクエストの行き先を決める。 */
    internal fun route(request: JsonValue): Route<R> {
        val endpoint = request["endpoint"]?.stringValue ?: return Route.Next(null)
        decoder.problem?.let { return Route.Failure(endpoint, it) }
        val params = request["params"] ?: JsonValue.Object(emptyMap())
        return when (val decoded = decoder.decode(endpoint, params)) {
            JsonUIAppDecoding.Unknown -> Route.Next(endpoint)
            is JsonUIAppDecoding.Mismatch -> Route.Failure(endpoint, "$endpoint: params do not match: ${decoded.reason}")
            is JsonUIAppDecoding.Decoded -> Route.Request(endpoint, decoded.value)
        }
    }
}

/** [R] の serializer で [JsonUIAppRequests] を作る。 */
public inline fun <reified R : JsonUIAppRequest> jsonUIAppRequests(
    next: JsonUIDataFetcher? = null,
    noinline report: JsonUIIssueReporter? = null,
    noinline perform: suspend (R) -> JsonValue,
): JsonUIAppRequests<R> = JsonUIAppRequests(serializer<R>(), next, report, perform)

/**
 * `@Serializable` の値を JsonUI の値にする（[JsonUIAppRequests] の応答や、式の `env` に渡す値を型で書くときに使う。
 * Swift は `JsonValue(encoding:)`）。
 *
 * ```kotlin
 * @Serializable data class AppEnv(val locale: String, val loggedIn: Boolean, val unread: Int)
 * JsonUIView(document, env = jsonUIValue(AppEnv(locale = "ja", loggedIn = true, unread = 3)))
 * ```
 *
 * Swift の `JSONEncoder` と同じ形にそろえます: `null` のプロパティはキーを書かず、既定値のプロパティは書きます。
 * JSON にできない値（`Double.NaN` など）は [IllegalArgumentException] を投げます（[JsonUIAppRequests] の中なら、
 * `"<名前>: the response cannot be encoded"` の失敗になる）。[T] の serializer が無い型は、`serializer<T>()` が
 * `SerializationException` を投げます。
 */
public inline fun <reified T> jsonUIValue(value: T): JsonValue = jsonUIValue(serializer<T>(), value)

/** [serializer] で [value] を JsonUI の値にする。 */
public fun <T> jsonUIValue(serializer: SerializationStrategy<T>, value: T): JsonValue {
    val element = try {
        RESPONSE_JSON.encodeToJsonElement(serializer, value)
    } catch (e: IllegalArgumentException) {
        // SerializationException も IllegalArgumentException。
        throw JsonUIEncodingException(e)
    } catch (e: IllegalStateException) {
        // sealed の子のプロパティが判別のキー（type）とぶつかるときなど。kotlinx.serialization は版によってこちらで投げる
        // （suspend でないので CancellationException は来ない）。
        throw JsonUIEncodingException(e)
    }
    return element.toJsonValue() ?: throw JsonUIEncodingException(null)
}

/**
 * `@Serializable` の型の中に、JsonUI の値（[JsonValue]）をそのまま入れるための serializer（Swift の `JsonValue` は
 * そのまま `Encodable`）。`@Serializable(with = JsonUIValueSerializer::class) val route: JsonValue` と書きます。
 * JSON の形式（kotlinx.serialization.json）でだけ使えます。
 */
public object JsonUIValueSerializer : KSerializer<JsonValue> {
    override val descriptor: SerialDescriptor = JsonElement.serializer().descriptor

    override fun serialize(encoder: Encoder, value: JsonValue) {
        encoder.encodeSerializableValue(JsonElement.serializer(), value.toJsonElement())
    }

    override fun deserialize(decoder: Decoder): JsonValue =
        // 有限でない数（`1e400`）・数として読めない引用なしの値があれば、値を丸ごと null にせず失敗にする（JsonValue.parse・書く側と同じ。#570）。
        decoder.decodeSerializableValue(JsonElement.serializer()).toJsonValue() ?: throw SerializationException("the value has a number that cannot be read")
}

/** 値を JSON にできなかった（[JsonUIAppRequests] が名前の付いた失敗に変える）。 */
internal class JsonUIEncodingException(cause: Throwable?) : IllegalArgumentException(cause?.message ?: "a number is not finite", cause)

/** 応答の JSON の書き方（Swift の `JSONEncoder` の合成した `Encodable` と同じ: `nil` は書かない・既定値は書く）。 */
private val RESPONSE_JSON = Json {
    explicitNulls = false
    encodeDefaults = true
}
