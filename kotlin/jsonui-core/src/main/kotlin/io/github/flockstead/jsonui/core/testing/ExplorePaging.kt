package io.github.flockstead.jsonui.core.testing

import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.data.JsonUIDataSourceState
import io.github.flockstead.jsonui.core.document.JsonUIDataSource
import io.github.flockstead.jsonui.core.valueAt

/**
 * 状態をたどる検査（[JsonUIScreenExplorer]）の、`paging` のあるデータソースの応答の候補（仕様 `docs/spec/screen-explore.md`、#1502）。
 * `data.<名前>` に出す `loadingMore`・`hasMore`・`moreError` を、ライブラリの決まり（仕様 11.2 節）どおりに作る。Swift の `ExplorePaging` と同じ。
 */
internal object ExplorePaging {
    /** 1 ページ目が届いた値：`status`・`value`・`error` を替え、続きは読んでいない（`loadingMore` 偽・`moreError` は null）。 */
    fun firstPage(base: Map<String, JsonValue>, value: JsonValue, paging: JsonUIDataSource.Paging): JsonValue =
        page(base, value, hasMore(paging, value, lastPageEmpty = pageItems(paging, value)?.isEmpty() ?: true))

    /**
     * 1 ページ目が届いている（`status` が `success`・`value` があり、続きを読んでいない）ときの続きの手：続きの読み込み中、続きの失敗、
     * 1 ページ目のままなら成功の見本を続きのページとして足した値（向きは `direction`。項目が配列でない見本・空の見本は足さない）。
     * 足すのは 1 回だけ（足した値からは足さない。たどる状態が増え続けないように）。
     */
    fun more(current: JsonValue, successes: List<JsonValue>, paging: JsonUIDataSource.Paging, failure: JsonValue): List<JsonValue> {
        val base = current.objectValue ?: return emptyList()
        val value = base["value"] ?: JsonValue.Null
        if (base["status"]?.stringValue != "success" || value.isNull || base["loadingMore"] == JsonValue.Bool(true)) return emptyList()
        val out = mutableListOf<JsonValue>(
            JsonValue.Object(LinkedHashMap(base).apply { put("loadingMore", JsonValue.Bool(true)); put("moreError", JsonValue.Null) }),
            JsonValue.Object(LinkedHashMap(base).apply { put("loadingMore", JsonValue.Bool(false)); put("moreError", failure) }),
        )
        if (successes.none { it.strictlyEquals(value) }) return out
        val now = pageItems(paging, value) ?: return out
        for (sample in successes) {
            val added = pageItems(paging, sample)?.takeIf { it.isNotEmpty() } ?: continue
            val joined = if (paging.direction == JsonUIDataSource.Paging.Direction.PREPEND) added + now else now + added
            val next = replaced(sample, paging.items.segments, JsonValue.Array(joined)) ?: continue
            out += page(base, next, hasMore(paging, next, lastPageEmpty = false))
        }
        return out
    }

    private fun page(base: Map<String, JsonValue>, value: JsonValue, hasMore: Boolean): JsonValue = JsonValue.Object(
        LinkedHashMap(base).apply {
            put("status", JsonValue.Str("success"))
            put("value", value)
            put("error", JsonValue.Null)
            put("loadingMore", JsonValue.Bool(false))
            put("hasMore", JsonValue.Bool(hasMore))
            put("moreError", JsonValue.Null)
        },
    )

    private fun pageItems(paging: JsonUIDataSource.Paging, value: JsonValue): List<JsonValue>? = (value.valueAt(paging.items) as? JsonValue.Array)?.items

    /** `JsonUIDataSourceState.hasMore` と同じ決まり。 */
    private fun hasMore(paging: JsonUIDataSource.Paging, value: JsonValue, lastPageEmpty: Boolean): Boolean {
        val items = pageItems(paging, value) ?: return false
        if (items.size >= JsonUIDataSourceState.MAX_PAGED_ITEMS) return false
        val more = paging.hasMore ?: return !lastPageEmpty
        return value.valueAt(more) == JsonValue.Bool(true)
    }

    /** [value] の [segments] の所を [new] にした値。途中がオブジェクトでない・キーが無ければ `null`。 */
    private fun replaced(value: JsonValue, segments: List<String>, new: JsonValue): JsonValue? {
        val key = segments.firstOrNull() ?: return new
        val fields = value.objectValue ?: return null
        val child = fields[key] ?: return null
        val inner = replaced(child, segments.drop(1), new) ?: return null
        return JsonValue.Object(LinkedHashMap(fields).apply { put(key, inner) })
    }
}
