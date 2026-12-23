package io.github.flockstead.jsonui.serialization

import io.github.flockstead.jsonui.core.JsonUIIssue
import io.github.flockstead.jsonui.core.JsonUIIssueReporter
import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.document.JsonUINavigationStack
import kotlinx.serialization.KSerializer
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.serializer

/**
 * アプリが自分で描く画面（JsonUI でない画面）の行き先を、型で宣言するための印。
 *
 * アプリの画面を 1 つの `@Serializable sealed interface` で宣言し、子を画面ごとに書きます。子のクラスの名前（先頭を小文字に
 * したもの）が `navigate` の `route`、プロパティが `params` のキーになります（[JsonUIAppAction] と同じ決まり）。配信の画面
 * （サーバで増やせる画面）は型に並べず、今のとおり名前の文字列で開きます。
 *
 * ```kotlin
 * @Serializable sealed interface AppRoute : JsonUIAppRoute {
 *     @Serializable data object Settings : AppRoute                          // "route": "settings"
 *     @Serializable data class Product(val id: String) : AppRoute            // "route": "product", "params": {"id": "…"}
 *     @Serializable data class Search(val query: String? = null) : AppRoute  // 既定値のあるキーは省ける
 * }
 * ```
 *
 * - Swift の `JsonUIAppRoute`（`enum` の case）と同じ名前・同じキーになるように宣言してください。`Int` は 32 ビットです
 *   （Swift は `Int32` にそろえる）。
 * - `sealed` で書いてください。読めない型は、どの名前も型に無いとみなして報告します。
 */
public interface JsonUIAppRoute

/** `navigate` の `route` と `params` を、アプリの画面の型に当てた結果（Swift の `JsonUIAppRouteMatch` と同じ）。 */
public sealed interface JsonUIAppRouteMatch<out R> {
    /** アプリの画面。 */
    public data class Route<R>(val route: R) : JsonUIAppRouteMatch<R>

    /** 名前は型にあるが、`params` の形が合わない（サーバの JSON の誤り）。[reason] は理由。アプリはエラーの画面などを出す。 */
    public data class Invalid(val reason: String) : JsonUIAppRouteMatch<Nothing>

    /** 名前が型に無い（配信の画面など）。 */
    public data object Other : JsonUIAppRouteMatch<Nothing>
}

/** アプリの画面へ移るときの `route` と `params`（[JsonUIAppRoutes.target] が作る）。 */
public data class JsonUIAppRouteTarget(
    /** `navigate` の `route`。 */
    val route: String,
    /** `navigate` の `params`（プロパティの無い子なら空のオブジェクト）。 */
    val params: JsonValue,
)

/**
 * アプリの画面の型（[JsonUIAppRoute]）で、`navigate` の行き先を読み書きする。
 *
 * ```kotlin
 * val routes = jsonUIAppRoutes<AppRoute>(report = reporter)
 * JsonUINavigationHost(root = "home", canOpen = { routes.contains(it) || it in screens }) { entry, navigator ->
 *     when (val match = remember(entry) { routes.match(entry) }) {  // Compose では remember で包む（報告を描き直すたびに出さない）
 *         is JsonUIAppRouteMatch.Route -> when (val route = match.route) {  // 子を足すと、書き忘れはコンパイルで分かる
 *             AppRoute.Settings -> SettingsScreen()
 *             is AppRoute.Product -> ProductScreen(route.id)
 *             is AppRoute.Search -> SearchScreen(route.query)
 *         }
 *         is JsonUIAppRouteMatch.Invalid -> ErrorScreen()
 *         JsonUIAppRouteMatch.Other -> JsonUIScreenView(entry.route, loader)
 *     }
 * }
 * // アプリのコードから移るときも、型で書く。
 * val target = routes.target(AppRoute.Product("p-1"))
 * navigator.navigate(target.route, target.params)
 * ```
 *
 * - `params` が無い（`null`）行き先は、空の `params` とみなします。余分なキーは読みません。
 * - 名前はあるが `params` の形が合わなければ [JsonUIAppRouteMatch.Invalid] で、[report] に `invalidNavigation`
 *   （場所は `route:<名前>`）を報告します。
 * - 型が読めない形（sealed でない・名前が重なる子がある）なら、どの名前も型に無いとみなし、[match] のたびに
 *   `invalidNavigation` を報告します。
 */
public class JsonUIAppRoutes<R : JsonUIAppRoute>(
    private val serializer: KSerializer<R>,
    private val report: JsonUIIssueReporter? = null,
) {
    private val decoder = JsonUIAppDecoder(serializer)

    /** [name] がアプリの画面の名前か（`canOpen` に使う。`params` は見ない）。 */
    public fun contains(name: String): Boolean = decoder.knows(name)

    /** [name] と [params] を、アプリの画面の型に当てる。 */
    public fun match(name: String, params: JsonValue = JsonValue.Null): JsonUIAppRouteMatch<R> {
        decoder.problem?.let {
            report?.invoke(JsonUIIssue(JsonUIIssue.Code.INVALID_NAVIGATION, "route:$name", it))
            return JsonUIAppRouteMatch.Other
        }
        val given = if (params == JsonValue.Null) JsonValue.Object(emptyMap()) else params
        return when (val decoded = decoder.decode(name, given)) {
            JsonUIAppDecoding.Unknown -> JsonUIAppRouteMatch.Other
            is JsonUIAppDecoding.Mismatch -> {
                val message = "$name: params do not match: ${decoded.reason}"
                report?.invoke(JsonUIIssue(JsonUIIssue.Code.INVALID_NAVIGATION, "route:$name", message))
                JsonUIAppRouteMatch.Invalid(message)
            }
            is JsonUIAppDecoding.Decoded -> JsonUIAppRouteMatch.Route(decoded.value)
        }
    }

    /** 履歴の 1 項目を、アプリの画面の型に当てる。 */
    public fun match(entry: JsonUINavigationStack.Entry): JsonUIAppRouteMatch<R> = match(entry.route, entry.params)

    /**
     * [route] へ移るときの `route` と `params`。`null` のプロパティはキーを書かず、既定値のプロパティは書きます（Swift と同じ形）。
     * JSON にできない値（`Double.NaN` など）や、読めない形の型は [IllegalArgumentException] を投げます。数は Double で表すので、
     * `Long` のプロパティは 2^53 までにしてください。
     *
     * @throws IllegalArgumentException JSON にできない値か、読めない形の型のとき。
     */
    public fun target(route: R): JsonUIAppRouteTarget {
        decoder.problem?.let { throw IllegalArgumentException(it) }
        val element = try {
            TARGET_JSON.encodeToJsonElement(serializer, route)
        } catch (e: SerializationException) {
            throw JsonUIEncodingException(e)
        }
        val fields = element as? JsonObject ?: throw IllegalArgumentException("${serializer.descriptor.serialName} is not a sealed interface or class")
        val serialName = (fields[JsonUIAppDecoder.DISCRIMINATOR] as? JsonPrimitive)?.takeIf { it.isString }?.content
            ?: throw IllegalArgumentException("${serializer.descriptor.serialName} is not a sealed interface or class")
        val params = JsonObject(fields - JsonUIAppDecoder.DISCRIMINATOR).toJsonValue() ?: throw JsonUIEncodingException(null)
        val name = JsonUIAppDecoder.jsonName(serialName, serializer.descriptor.serialName, decoder.packageName)
        return JsonUIAppRouteTarget(name, params)
    }
}

/** [R] の serializer で [JsonUIAppRoutes] を作る。 */
public inline fun <reified R : JsonUIAppRoute> jsonUIAppRoutes(noinline report: JsonUIIssueReporter? = null): JsonUIAppRoutes<R> =
    JsonUIAppRoutes(serializer<R>(), report)

/** 行き先を書く JSON（読むときと同じ印で子の名前を書き、`null` は書かず、既定値は書く）。 */
private val TARGET_JSON = Json {
    classDiscriminator = JsonUIAppDecoder.DISCRIMINATOR
    explicitNulls = false
    encodeDefaults = true
}
