@file:Suppress("ktlint:standard:filename") // 歴史的な名前のまま（中身は async ノードのスロット。ファイル名を変えると履歴が追いにくい）

package io.github.flockstead.jsonui.core.component

import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.data.JsonUIDataSourceState

/** `async` ノードが描くスロット。 */
public enum class JsonUIAsyncPhase(
    /** スロットの名前。 */
    public val rawValue: String,
) {
    /** `content`。 */
    CONTENT("content"),

    /** `loading`（無ければアプリの既定のプレースホルダ）。 */
    LOADING("loading"),

    /** `error`（無ければアプリの既定のプレースホルダ）。 */
    ERROR("error"),
    ;

    public companion object {
        /**
         * `data.<source>` の値（`{status, value, error}`。未公開なら `null`）から決めます。
         *
         * - `success` なら `CONTENT`。
         * - `idle`・`loading`・`error` でも `value` が `null` でなければ `CONTENT`（再取得中・失敗後も前の値を出し続け、画面がちらつかない）。
         * - `value` が無く、`error` なら `ERROR`、`idle`・`loading` なら `LOADING`。
         * - 知らない状態・形が違うものは `LOADING`。
         */
        public fun of(published: JsonValue?): JsonUIAsyncPhase {
            if (published !is JsonValue.Object) return LOADING
            val hasValue = published["value"]?.isNull == false
            val raw = published["status"]?.stringValue
            return when (JsonUIDataSourceState.Status.entries.firstOrNull { it.rawValue == raw }) {
                JsonUIDataSourceState.Status.SUCCESS -> CONTENT
                JsonUIDataSourceState.Status.IDLE, JsonUIDataSourceState.Status.LOADING -> if (hasValue) CONTENT else LOADING
                JsonUIDataSourceState.Status.ERROR -> if (hasValue) CONTENT else ERROR
                null -> LOADING
            }
        }
    }
}
