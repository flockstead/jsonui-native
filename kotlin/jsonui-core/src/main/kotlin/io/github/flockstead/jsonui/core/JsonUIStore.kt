package io.github.flockstead.jsonui.core

import io.github.flockstead.jsonui.core.data.JsonUIDataScope
import io.github.flockstead.jsonui.core.expression.JsonUIFunctions
import io.github.flockstead.jsonui.core.expression.JsonUIScope
import io.github.flockstead.jsonui.core.expression.JsonUIStrings
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map

/**
 * 画面ごとの値のツリー。ルートは `{ "state": …, "data": …, "env": … }` です。
 *
 * 公開する操作は「読む・購読する・書く」の 3 つだけにしています。Compose との結び付け
 * （`collectAsState()` など）は `jsonui-compose` の中に閉じ込め、ここには出しません。
 * 書き込みはメインスレッドから行ってください（Swift 側の `@MainActor` と同じ前提）。
 */
public class JsonUIStore(
    state: JsonValue = JsonValue.Object(emptyMap()),
    env: JsonValue = JsonValue.Object(emptyMap()),
) {
    private var root: JsonValue = JsonValue.Object(
        mapOf(
            STATE_SCOPE to state,
            DATA_SCOPE to JsonValue.Object(emptyMap()),
            ENV_SCOPE to env,
            NODE_DATA_SCOPE to JsonValue.Object(emptyMap()),
        ),
    )
    private val published = MutableStateFlow(root)
    private var batchDepth = 0

    /** パスの値を読みます。無ければ `null`（[JsonValue.Null]）。 */
    public fun value(path: JsonPath): JsonValue = root.valueAt(path) ?: JsonValue.Null

    /** パスの値を購読します。今の値を最初に流し、その後は値が変わったときだけ流します。 */
    public fun values(path: JsonPath): Flow<JsonValue> =
        published
            .map { it.valueAt(path) ?: JsonValue.Null }
            .distinctUntilChanged { old, new -> old.strictlyEquals(new) }

    /**
     * `state` の下に書きます。
     *
     * @throws JsonUIStoreException.ReadOnly `state` 以外（`data`・`env`）への書き込み。
     * @throws JsonPathException パスに書けないとき。
     */
    public fun set(value: JsonValue, path: JsonPath) {
        if (path.segments.firstOrNull() != STATE_SCOPE) throw JsonUIStoreException.ReadOnly(path)
        write(value, path)
    }

    /** アプリが `env` を差し替えます。 */
    public fun updateEnv(env: JsonValue) {
        // ルートの直下は必ずオブジェクトなので失敗しない。
        write(env, JsonPath.of(ENV_SCOPE))
    }

    /** [body] の中の書き込みをまとめ、購読者への通知を最後の 1 回にします。 */
    internal fun <T> batch(body: () -> T): T {
        batchDepth++
        try {
            return body()
        } finally {
            batchDepth--
            if (batchDepth == 0) published.value = root
        }
    }

    /** データソースの結果を書きます（ランタイム専用）。 */
    internal fun setData(value: JsonValue, source: String, owner: String? = null) {
        write(value, if (owner == null) JsonPath.of(DATA_SCOPE, source) else JsonPath.of(NODE_DATA_SCOPE, owner, source))
    }

    private fun write(value: JsonValue, path: JsonPath) {
        root = root.setting(value, path)
        if (batchDepth == 0) published.value = root
    }

    /**
     * 式の評価に使うスコープ（`state` / `data` / `env` のその時点の値）。
     * レンダラ（`jsonui-compose`）が props を評価するために公開している。
     */
    public fun scope(
        functions: JsonUIFunctions = JsonUIFunctions(),
        data: JsonUIDataScope = JsonUIDataScope(),
        strings: JsonUIStrings = JsonUIStrings(),
    ): JsonUIScope =
        JsonUIScope(
            mapOf(
                STATE_SCOPE to value(JsonPath.of(STATE_SCOPE)),
                DATA_SCOPE to data.overlay(value(JsonPath.of(DATA_SCOPE)), this),
                ENV_SCOPE to value(JsonPath.of(ENV_SCOPE)),
            ),
            functions,
            strings = strings,
        )

    public companion object {
        /** JSON から書き換えられる名前空間。 */
        public const val STATE_SCOPE: String = "state"

        /** データソースの結果。データソースだけが書く。 */
        public const val DATA_SCOPE: String = "data"

        /** アプリが渡す読み取り専用の値。 */
        public const val ENV_SCOPE: String = "env"

        /**
         * ノードに書いたデータソースの結果（`nodeData.<owner>.<名前>`）。式からは直接見えず、
         * [JsonUIDataScope] を通して `data.<名前>` として見える。
         */
        public const val NODE_DATA_SCOPE: String = "nodeData"
    }
}

public sealed class JsonUIStoreException(message: String) : Exception(message) {
    /** `state` 以外への書き込み。 */
    public data class ReadOnly(val path: JsonPath) : JsonUIStoreException("'$path' is read-only")
}
