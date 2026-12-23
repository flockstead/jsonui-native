package io.github.flockstead.jsonui.serialization

import io.github.flockstead.jsonui.core.JsonUIIssue
import io.github.flockstead.jsonui.core.JsonUIIssueReporter
import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.action.JsonUIActionHandler
import io.github.flockstead.jsonui.core.action.JsonUIActionResult
import io.github.flockstead.jsonui.core.action.JsonUIError
import io.github.flockstead.jsonui.core.document.JsonUIAction
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.serialization.KSerializer
import kotlinx.serialization.serializer

/**
 * アプリのアクション（`custom`）を、型で宣言するための印。
 *
 * アプリのアクションを 1 つの `@Serializable sealed interface` で宣言し、子をアクションごとに書きます。
 * 子のクラスの名前（先頭を小文字にしたもの）が JSON の `name`、プロパティが `params` のキーになります（名前の文字列をコードに書かない）。
 *
 * ```kotlin
 * @Serializable sealed interface AppAction : JsonUIAppAction {
 *     @Serializable data class AddFavorite(val id: String) : AppAction        // "name": "addFavorite"
 *     @Serializable data class Rate(val stars: Int, val comment: String? = null) : AppAction  // 既定値のあるキーは省ける
 *     @Serializable data object Logout : AppAction                             // params は空でよい（余分なキーは読まない）
 * }
 * ```
 *
 * - JSON の名前をクラスの名前と変えたいときは `@SerialName("add_favorite")` と書きます（書いた名前は `.` を含んでもそのまま使う。`@SerialName("cafe.product")` → `cafe.product`。ただし型のパッケージで始まる名前は、クラスの名前とみなして最後の区切りに縮める）。
 * - Swift の `JsonUIAppAction`（`enum` の case）と同じ名前・同じキーになるように宣言してください。省けるキーは null 可の型
 *   （`String?`。`= null` は書かなくてよい）にします（Swift は `Optional` なら省ける）。`Int` は 32 ビットです（Swift は `Int32` にそろえる）。
 * - 数・真偽値のプロパティに文字列（`"3"`・`"true"`）が来たら、形が合わないとみなします（Swift と同じ。kotlinx.serialization は
 *   そのままだと読んでしまうので、読む前に確かめる）。
 * - `sealed` で書いてください。sealed でない型・名前が重なる子（入れ子の別の sealed にある同じ名前のクラス）は読めないので、
 *   `custom` を受けるたびに `invalidAction` を報告して、次のハンドラへ渡します。
 */
public interface JsonUIAppAction

/**
 * アプリのアクションの型（[JsonUIAppAction]）で `custom` を受けるハンドラ。
 *
 * 名前が型にある `custom` だけを `params` から読んで [perform] に渡し、ほかのアクションは [next] に渡します。
 *
 * ```kotlin
 * val handler = jsonUIAppActions<AppAction>(next = navigation) { action ->
 *     when (action) {               // 子を足すと、書き忘れはコンパイルで分かる
 *         is AppAction.AddFavorite -> favorites.add(action.id)
 *         is AppAction.Rate -> reviews.post(action.stars, action.comment)
 *         AppAction.Logout -> session.logout()
 *     }
 * }
 * JsonUIConfiguration(actionHandler = handler) { JsonUIView(document) }
 * ```
 *
 * 結果を画面に返すときは、`perform` の代わりに `result` で処理を渡し、[JsonValue] を返します（`custom` の `onSuccess`
 * が `result` で読む）。`@Serializable` の値は [jsonUIValue] で変えます。`perform` なら、`result` は `null` です。
 *
 * ```kotlin
 * val handler = jsonUIAppActions<AppAction>(result = { action ->
 *     when (action) {
 *         AppAction.PickAddress -> jsonUIValue(addressPicker.pick())   // Address は @Serializable
 *     }
 * })
 * ```
 *
 * - 読めて処理が返ったら `Handled`（`result` で渡した処理なら、返した値が `result`）。`result` の処理の中の [jsonUIValue] の
 *   失敗は、返す値かどうかを見分けられないので、どれも結果を JSON にできない失敗とみなす（Swift は返した値だけを JSON にする）。値を作るときに JSON にできない（`Double.NaN` など）と、
 *   `Failed`（`"<名前>: the result cannot be encoded"`）にし、理由を [report] に `invalidAction`（場所は `custom:<名前>`）で報告する。[perform] が投げたら `Failed`（列が止まる。[JsonUIError] ならそのまま、
 *   ほかの例外は `"<名前> failed"` の文言にする。取り消しの例外はそのまま投げる）。
 * - 名前はあるが `params` の形が合わなければ、[perform] を呼ばずに `Failed`（`"<名前>: params do not match: …"`）。
 *   サーバの JSON の誤りなので、[report] に `invalidAction`（場所は `custom:<名前>`）も報告する。
 * - 名前が型に無い `custom` と、`custom` 以外は [next] に渡す（[next] が無ければ `NotHandled`）。
 */
public class JsonUIAppActions<A : JsonUIAppAction> private constructor(
    serializer: KSerializer<A>,
    private val next: JsonUIActionHandler?,
    private val report: JsonUIIssueReporter?,
    private val perform: JsonUIAppActionPerform<A>,
) : JsonUIActionHandler {
    /** 何も返さない [perform] で作る（`result` は `null`）。 */
    public constructor(
        serializer: KSerializer<A>,
        next: JsonUIActionHandler? = null,
        report: JsonUIIssueReporter? = null,
        perform: suspend (A) -> Unit,
    ) : this(
        serializer,
        next,
        report,
        JsonUIAppActionPerform {
            try {
                perform(it)
            } catch (e: JsonUIEncodingException) {
                // 結果を返さない形なので、中の jsonUIValue の失敗は「結果を JSON にできない」ではなく、ふつうの失敗にする。
                throw IllegalStateException(e)
            }
            JsonValue.Null
        },
    )

    /** 値を返す [result] で作る（返した値が `custom` の `onSuccess` の `result` になる）。 */
    public constructor(
        serializer: KSerializer<A>,
        result: suspend (A) -> JsonValue,
        next: JsonUIActionHandler? = null,
        report: JsonUIIssueReporter? = null,
    ) : this(serializer, next, report, JsonUIAppActionPerform { result(it) })

    private val decoder = JsonUIAppDecoder(serializer)

    override suspend fun handle(action: JsonUIAction): JsonUIActionResult {
        if (action !is JsonUIAction.Custom) return forward(action)
        decoder.problem?.let {
            report?.invoke(JsonUIIssue(JsonUIIssue.Code.INVALID_ACTION, "custom:${action.name}", it))
            return forward(action)
        }
        return when (val decoded = decode(action.name, action.params)) {
            JsonUIAppDecoding.Unknown -> forward(action)
            is JsonUIAppDecoding.Mismatch -> {
                val message = "${action.name}: params do not match: ${decoded.reason}"
                report?.invoke(JsonUIIssue(JsonUIIssue.Code.INVALID_ACTION, "custom:${action.name}", message))
                JsonUIActionResult.Failed(JsonUIError(message))
            }
            is JsonUIAppDecoding.Decoded -> try {
                JsonUIActionResult.Handled(perform.run(decoded.value))
            } catch (e: JsonUIEncodingException) {
                val message = "${action.name}: the result cannot be encoded"
                report?.invoke(JsonUIIssue(JsonUIIssue.Code.INVALID_ACTION, "custom:${action.name}", "$message: ${e.message}"))
                JsonUIActionResult.Failed(JsonUIError(message))
            } catch (e: JsonUIError) {
                JsonUIActionResult.Failed(e)
            } catch (e: CancellationException) {
                // この列が取り消されたのなら投げ直す。取り消されていないのにアプリから届いたもの（withTimeout など）はふつうの失敗。
                currentCoroutineContext().ensureActive()
                JsonUIActionResult.Failed(JsonUIError("${action.name} failed"))
            } catch (e: Exception) {
                JsonUIActionResult.Failed(JsonUIError("${action.name} failed"))
            }
        }
    }

    private suspend fun forward(action: JsonUIAction): JsonUIActionResult = next?.handle(action) ?: JsonUIActionResult.NotHandled

    /** [name] と [params] を [A] に読む。 */
    internal fun decode(name: String, params: JsonValue): JsonUIAppDecoding<A> = decoder.decode(name, params)
}

/** [JsonUIAppActions] の処理（読めたアクションから `result` の値を作る）。 */
internal fun interface JsonUIAppActionPerform<A> {
    suspend fun run(action: A): JsonValue
}

/** [A] の serializer で [JsonUIAppActions] を作る（[perform] は何も返さない。`result` は `null`）。 */
public inline fun <reified A : JsonUIAppAction> jsonUIAppActions(
    next: JsonUIActionHandler? = null,
    noinline report: JsonUIIssueReporter? = null,
    noinline perform: suspend (A) -> Unit,
): JsonUIAppActions<A> = JsonUIAppActions(serializer<A>(), next, report, perform)

/**
 * [A] の serializer で [JsonUIAppActions] を作る。[result] が返した値が `custom` の `onSuccess` の `result` になる。
 * 名前を付けて渡します（`jsonUIAppActions<AppAction>(result = { action -> … })`。後ろに置いたラムダは、値を返さない形になる）。
 */
public inline fun <reified A : JsonUIAppAction> jsonUIAppActions(
    noinline result: suspend (A) -> JsonValue,
    next: JsonUIActionHandler? = null,
    noinline report: JsonUIIssueReporter? = null,
): JsonUIAppActions<A> = JsonUIAppActions(serializer<A>(), result, next, report)
