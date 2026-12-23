package io.github.flockstead.sdui.serialization

import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.SduiIssue
import io.github.flockstead.sdui.core.SduiIssueReporter
import io.github.flockstead.sdui.core.action.SduiActionHandler
import io.github.flockstead.sdui.core.action.SduiActionResult
import io.github.flockstead.sdui.core.action.SduiError
import io.github.flockstead.sdui.core.document.SduiAction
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
 * @Serializable sealed interface AppAction : SduiAppAction {
 *     @Serializable data class AddFavorite(val id: String) : AppAction        // "name": "addFavorite"
 *     @Serializable data class Rate(val stars: Int, val comment: String? = null) : AppAction  // 既定値のあるキーは省ける
 *     @Serializable data object Logout : AppAction                             // params は空でよい（余分なキーは読まない）
 * }
 * ```
 *
 * - JSON の名前をクラスの名前と変えたいときは `@SerialName("add_favorite")` と書きます（書いた名前は `.` を含んでもそのまま使う。`@SerialName("cafe.product")` → `cafe.product`。ただし型のパッケージで始まる名前は、クラスの名前とみなして最後の区切りに縮める）。
 * - Swift の `SduiAppAction`（`enum` の case）と同じ名前・同じキーになるように宣言してください。省けるキーは null 可の型
 *   （`String?`。`= null` は書かなくてよい）にします（Swift は `Optional` なら省ける）。`Int` は 32 ビットです（Swift は `Int32` にそろえる）。
 * - 数・真偽値のプロパティに文字列（`"3"`・`"true"`）が来たら、形が合わないとみなします（Swift と同じ。kotlinx.serialization は
 *   そのままだと読んでしまうので、読む前に確かめる）。
 * - `sealed` で書いてください。sealed でない型・名前が重なる子（入れ子の別の sealed にある同じ名前のクラス）は読めないので、
 *   `custom` を受けるたびに `invalidAction` を報告して、次のハンドラへ渡します。
 */
public interface SduiAppAction

/**
 * アプリのアクションの型（[SduiAppAction]）で `custom` を受けるハンドラ。
 *
 * 名前が型にある `custom` だけを `params` から読んで [perform] に渡し、ほかのアクションは [next] に渡します。
 *
 * ```kotlin
 * val handler = sduiAppActions<AppAction>(next = navigation) { action ->
 *     when (action) {               // 子を足すと、書き忘れはコンパイルで分かる
 *         is AppAction.AddFavorite -> favorites.add(action.id)
 *         is AppAction.Rate -> reviews.post(action.stars, action.comment)
 *         AppAction.Logout -> session.logout()
 *     }
 * }
 * SduiConfiguration(actionHandler = handler) { SduiView(document) }
 * ```
 *
 * 結果を画面に返すときは、`perform` の代わりに `result` で処理を渡し、[JsonValue] を返します（`custom` の `onSuccess`
 * が `result` で読む）。`@Serializable` の値は [sduiValue] で変えます。`perform` なら、`result` は `null` です。
 *
 * ```kotlin
 * val handler = sduiAppActions<AppAction>(result = { action ->
 *     when (action) {
 *         AppAction.PickAddress -> sduiValue(addressPicker.pick())   // Address は @Serializable
 *     }
 * })
 * ```
 *
 * - 読めて処理が返ったら `Handled`（`result` で渡した処理なら、返した値が `result`）。`result` の処理の中の [sduiValue] の
 *   失敗は、返す値かどうかを見分けられないので、どれも結果を JSON にできない失敗とみなす（Swift は返した値だけを JSON にする）。値を作るときに JSON にできない（`Double.NaN` など）と、
 *   `Failed`（`"<名前>: the result cannot be encoded"`）にし、理由を [report] に `invalidAction`（場所は `custom:<名前>`）で報告する。[perform] が投げたら `Failed`（列が止まる。[SduiError] ならそのまま、
 *   ほかの例外は `"<名前> failed"` の文言にする。取り消しの例外はそのまま投げる）。
 * - 名前はあるが `params` の形が合わなければ、[perform] を呼ばずに `Failed`（`"<名前>: params do not match: …"`）。
 *   サーバの JSON の誤りなので、[report] に `invalidAction`（場所は `custom:<名前>`）も報告する。
 * - 名前が型に無い `custom` と、`custom` 以外は [next] に渡す（[next] が無ければ `NotHandled`）。
 */
public class SduiAppActions<A : SduiAppAction> private constructor(
    serializer: KSerializer<A>,
    private val next: SduiActionHandler?,
    private val report: SduiIssueReporter?,
    private val perform: SduiAppActionPerform<A>,
) : SduiActionHandler {
    /** 何も返さない [perform] で作る（`result` は `null`）。 */
    public constructor(
        serializer: KSerializer<A>,
        next: SduiActionHandler? = null,
        report: SduiIssueReporter? = null,
        perform: suspend (A) -> Unit,
    ) : this(
        serializer,
        next,
        report,
        SduiAppActionPerform {
            try {
                perform(it)
            } catch (e: SduiEncodingException) {
                // 結果を返さない形なので、中の sduiValue の失敗は「結果を JSON にできない」ではなく、ふつうの失敗にする。
                throw IllegalStateException(e)
            }
            JsonValue.Null
        },
    )

    /** 値を返す [result] で作る（返した値が `custom` の `onSuccess` の `result` になる）。 */
    public constructor(
        serializer: KSerializer<A>,
        result: suspend (A) -> JsonValue,
        next: SduiActionHandler? = null,
        report: SduiIssueReporter? = null,
    ) : this(serializer, next, report, SduiAppActionPerform { result(it) })

    private val decoder = SduiAppDecoder(serializer)

    override suspend fun handle(action: SduiAction): SduiActionResult {
        if (action !is SduiAction.Custom) return forward(action)
        decoder.problem?.let {
            report?.invoke(SduiIssue(SduiIssue.Code.INVALID_ACTION, "custom:${action.name}", it))
            return forward(action)
        }
        return when (val decoded = decode(action.name, action.params)) {
            SduiAppDecoding.Unknown -> forward(action)
            is SduiAppDecoding.Mismatch -> {
                val message = "${action.name}: params do not match: ${decoded.reason}"
                report?.invoke(SduiIssue(SduiIssue.Code.INVALID_ACTION, "custom:${action.name}", message))
                SduiActionResult.Failed(SduiError(message))
            }
            is SduiAppDecoding.Decoded -> try {
                SduiActionResult.Handled(perform.run(decoded.value))
            } catch (e: SduiEncodingException) {
                val message = "${action.name}: the result cannot be encoded"
                report?.invoke(SduiIssue(SduiIssue.Code.INVALID_ACTION, "custom:${action.name}", "$message: ${e.message}"))
                SduiActionResult.Failed(SduiError(message))
            } catch (e: SduiError) {
                SduiActionResult.Failed(e)
            } catch (e: CancellationException) {
                // この列が取り消されたのなら投げ直す。取り消されていないのにアプリから届いたもの（withTimeout など）はふつうの失敗。
                currentCoroutineContext().ensureActive()
                SduiActionResult.Failed(SduiError("${action.name} failed"))
            } catch (e: Exception) {
                SduiActionResult.Failed(SduiError("${action.name} failed"))
            }
        }
    }

    private suspend fun forward(action: SduiAction): SduiActionResult = next?.handle(action) ?: SduiActionResult.NotHandled

    /** [name] と [params] を [A] に読む。 */
    internal fun decode(name: String, params: JsonValue): SduiAppDecoding<A> = decoder.decode(name, params)
}

/** [SduiAppActions] の処理（読めたアクションから `result` の値を作る）。 */
internal fun interface SduiAppActionPerform<A> {
    suspend fun run(action: A): JsonValue
}

/** [A] の serializer で [SduiAppActions] を作る（[perform] は何も返さない。`result` は `null`）。 */
public inline fun <reified A : SduiAppAction> sduiAppActions(
    next: SduiActionHandler? = null,
    noinline report: SduiIssueReporter? = null,
    noinline perform: suspend (A) -> Unit,
): SduiAppActions<A> = SduiAppActions(serializer<A>(), next, report, perform)

/**
 * [A] の serializer で [SduiAppActions] を作る。[result] が返した値が `custom` の `onSuccess` の `result` になる。
 * 名前を付けて渡します（`sduiAppActions<AppAction>(result = { action -> … })`。後ろに置いたラムダは、値を返さない形になる）。
 */
public inline fun <reified A : SduiAppAction> sduiAppActions(
    noinline result: suspend (A) -> JsonValue,
    next: SduiActionHandler? = null,
    noinline report: SduiIssueReporter? = null,
): SduiAppActions<A> = SduiAppActions(serializer<A>(), result, next, report)
