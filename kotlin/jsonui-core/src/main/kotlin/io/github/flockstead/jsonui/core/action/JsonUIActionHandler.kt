package io.github.flockstead.jsonui.core.action

import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.document.JsonUIAction
import kotlinx.coroutines.flow.Flow

/** アプリのハンドラが返す、アクションの結果。 */
public sealed interface JsonUIActionResult {
    /**
     * 処理した。続くアクションに進む。[result] を読むのは `alert`（選ばれたボタンの番号。ボタンを選ばずに閉じたら `null`）と
     * `custom`（`onSuccess` の中の `result`）だけで、ほかのアクションでは値を読まない。
     */
    public data class Handled(val result: JsonValue = JsonValue.Null) : JsonUIActionResult

    /**
     * 失敗した。アクション列はそこで止まる（`finally` は実行する）。`custom` なら、止まる前に `onFailure` を実行する
     * （`result.error.message` と `result.error.data` で読める）。[error] は今は報告しない（アプリが自分で知っている失敗のため）。
     */
    public data class Failed(val error: JsonUIError) : JsonUIActionResult

    /** 処理しなかった。ライブラリは `actionNotHandled` を報告して、続くアクションに進む。 */
    public data object NotHandled : JsonUIActionResult
}

/**
 * アプリが返す・投げるエラー。`request`・`custom` の `onFailure` では `result.error.message` と `result.error.data` で読めます。
 *
 * @property data JSON に渡したい付随の値（エラーコードなど）。
 */
public class JsonUIError(override val message: String, public val data: JsonValue = JsonValue.Null) : Exception(message) {
    /** Swift 側（値として比べる）とそろえて、[message] と [data] で比べる。 */
    override fun equals(other: Any?): Boolean = other is JsonUIError && other.message == message && other.data == data

    override fun hashCode(): Int = 31 * message.hashCode() + data.hashCode()
}

/**
 * `navigate`・`openURL`・`back`・`track`・`alert`・`toast`・`share`・`copy`・`haptic`・`openSettings`・`requestReview`・`custom` と、
 * ライブラリが知らないアクションを処理する、アプリの実装。
 *
 * `share`・`copy`・`haptic`・`openSettings` は、ハンドラが [JsonUIActionResult.NotHandled] を返すと、ライブラリの画面（`JsonUIView`）が
 * OS の標準で処理します（共有シート・クリップボード・触覚・このアプリの設定画面）。アプリの出し方にしたいときだけ処理してください。
 * `requestReview` は Android の OS に仕組みが無いので、ストアのレビュー依頼を出したいアプリがハンドラで処理してください
 * （処理しなければ `actionNotHandled` を報告して続けます）。
 *
 * `alert` はダイアログを出し、利用者がボタンを選ぶまで待ってから、その番号（0 から）を `Handled(JsonValue.Number(i.toDouble()))` で
 * 返します。ボタンの `onTap` はランナーが実行するので、ハンドラは実行しません。
 *
 * 渡すアクションのパラメータは、`${}` を評価し終えた値です。関心のないアクションには [JsonUIActionResult.NotHandled] を返してください。
 * メインスレッドから呼びます。
 */
public fun interface JsonUIActionHandler {
    public suspend fun handle(action: JsonUIAction): JsonUIActionResult
}

/**
 * リクエストを実際に送る、アプリの実装。ライブラリは HTTP を叩かず、リクエストの記述（JSON）をそのまま渡します。
 *
 * 失敗は例外で伝えます。[JsonUIError] を投げると、`message` と `data` が JSON から読めます。
 *
 * 1 回きりの取得なら [fetch] だけを書きます。アプリのキャッシュを購読できるなら [values] も書き、
 * キャッシュが更新されるたびに新しい値を流します（`data.<名前>.value` がそのたびに変わる）。
 * データソースは、[values] が Flow を返せばそれを集め、`null`（既定）なら [fetch] を 1 回呼びます。
 */
public fun interface JsonUIDataFetcher {
    /** 1 回きりの取得。 */
    public suspend fun fetch(request: JsonValue): JsonValue

    /**
     * 購読型の取得（設計書 7.6 節）。購読しないリクエストには `null` を返します（既定）。
     *
     * Flow は [io.github.flockstead.jsonui.core.data.JsonUIDataSources] の scope（メインスレッド）で集めます。重い処理は
     * `flowOn` で外に出してください。データソースが消える・取得し直すときは、集める側が取り消されます。
     * 値を 1 つも流さずに終えると、データソースは `no value` の失敗になります。
     */
    public fun values(request: JsonValue): Flow<JsonValue>? = null
}
