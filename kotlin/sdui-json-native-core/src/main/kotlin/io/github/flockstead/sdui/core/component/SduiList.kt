package io.github.flockstead.sdui.core.component

import io.github.flockstead.sdui.core.JsonNumberFormat
import io.github.flockstead.sdui.core.JsonPath
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.SduiIssue
import io.github.flockstead.sdui.core.SduiIssueReporter
import io.github.flockstead.sdui.core.document.SduiNode
import io.github.flockstead.sdui.core.style.PropReader
import io.github.flockstead.sdui.core.valueAt

/** `list` / `grid` の 1 項目。テンプレート（スロット `template`）を、ローカルの `item`・`index` で評価して描く。 */
public data class SduiListEntry @JvmOverloads constructor(
    /** `items` の中の添字（0 から）。ローカルの `index`。 */
    val index: Int,
    /** 項目の値。ローカルの `item`。 */
    val item: JsonValue,
    /**
     * 項目を見分けるキー。`k:<値>`（`key` のパスで引いた値）か `i:<添字>`（引けない・重なったとき）。
     * 項目が並び替わっても描画の状態を引き継ぐために使う。
     */
    val key: String,
    /**
     * 見出しで区切るときの、項目の区切りの値（`list` の `section` のパスで引いた文字列・数値の最短表現）。
     * `section` を書いていない・引けないときは `null`。続く項目どうしでこの値が同じ間を、1 つの区切りにする（[SduiListSection]）。
     */
    val section: String? = null,
) {
    /** テンプレートを評価するときのローカル（`item` と、数値の `index`）。 */
    public val locals: Map<String, JsonValue> get() = mapOf("item" to item, "index" to JsonValue.Number(index.toDouble()))
}

/**
 * 縦の `list` の項目を、区切りの値（`section`。仕様 14.1 節）で区切ったひとかたまり。Swift の `SduiListSection` と同じ。
 *
 * 見出し（スロット `sectionHeader`）は、次の区切りの見出しが来るまで、スクロールしても上端に残る（次の見出しに押し出される）。
 * レンダラはひとかたまりを、SwiftUI では `LazyVStack` の `Section`（`pinnedViews: .sectionHeaders`）、Compose では
 * `LazyColumn` の `stickyHeader` と `items` に写す（写し先は縦の `scroll` の `sticky` と同じ）。
 *
 * [SduiScrollSection] と違い、見出しの項目も [rows] に入る（見出しは項目の値で描く別の行で、項目そのものではないため）。
 */
@ConsistentCopyVisibility
public data class SduiListSection internal constructor(
    /** 見出しを描く項目の番号（`entries` の添字。かたまりの先頭の項目）。区切りの値が無い（`null`）かたまりでは `null`（見出しを描かない）。 */
    val header: Int?,
    /** かたまりの項目の番号（`entries` の添字。並びどおり。先頭の項目も入る）。空にはならない。 */
    val rows: kotlin.collections.List<Int>,
) {
    public companion object {
        /**
         * [entries] を区切りの値（[SduiListEntry.section]）で区切る。続く項目どうしで値が同じ（`null` どうしも同じ）間を
         * 1 つのかたまりにする。離れた所に同じ値があっても、まとめずに別のかたまりにする（並びは変えない）。項目が無ければ空。
         */
        public fun sections(entries: kotlin.collections.List<SduiListEntry>): kotlin.collections.List<SduiListSection> {
            val result = mutableListOf<SduiListSection>()
            var rows = mutableListOf<Int>()
            for ((index, entry) in entries.withIndex()) {
                if (rows.isNotEmpty() && entries[rows.first()].section != entry.section) {
                    result += SduiListSection(entries[rows.first()].section?.let { rows.first() }, rows)
                    rows = mutableListOf()
                }
                rows += index
            }
            if (rows.isNotEmpty()) result += SduiListSection(entries[rows.first()].section?.let { rows.first() }, rows)
            return result
        }
    }
}

/**
 * `items` と `key` から項目を作る。項目の数に比例する手間がかかるので、[PropReader.entrySlot] があれば、
 * `items`・`key` の値が前と同じ間は前の結果を使い回す（報告は前と同じものを流し直す）。
 * [readsSection] が真（`list`）なら `section` も読む。`grid`・`pager` は読まない（スキーマにも無いキー）。
 */
internal fun PropReader.entries(readsSection: Boolean, limit: Int = SduiComponent.List.MAX_ITEMS): List<SduiListEntry> {
    val slot = entrySlot ?: return buildEntries(readsSection, limit)
    val section = if (readsSection) props["section"] else null
    return slot.cache.entries(slot.name, props["items"], props["key"], section, propsLocation, reporter) { recorder ->
        withReport(recorder).buildEntries(readsSection, limit)
    }
}

/** `row`・`column` が繰り返す項目（仕様 13 節「並びの繰り返し」）。`items` を書いていなければ、`key` も見ずに空。 */
internal fun PropReader.repeatedEntries(): List<SduiListEntry> =
    if ("items" in props) entries(readsSection = false, limit = SduiComponent.Row.MAX_ITEMS) else emptyList()

private fun PropReader.buildEntries(readsSection: Boolean, limit: Int): List<SduiListEntry> {
    var items = read("items", "an array") { it.arrayValue }.orEmpty()
    if (items.size > limit) {
        reportAt("items", "only the first $limit items are shown")
        items = items.take(limit)
    }
    val keyPath = read("key", "a dot-separated path such as \"id\"") { v -> v.stringValue?.let { JsonPath.parse(it) } }
    val sectionPath = if (readsSection) {
        read("section", "a dot-separated path such as \"date\"") { v -> v.stringValue?.let { JsonPath.parse(it) } }
    } else {
        null
    }
    val seen = HashSet<String>()
    var missing = false
    var duplicated = false
    val entries = items.mapIndexed { index, item ->
        var key = "i:$index"
        if (keyPath != null) {
            val found = when (val v = item.valueAt(keyPath)) {
                is JsonValue.Str -> v.value
                is JsonValue.Number -> JsonNumberFormat.canonical(v.value)
                else -> {
                    missing = true
                    null
                }
            }
            // キーは正規化せずに比べる（NFC と NFD は別のキー）。
            if (found != null) {
                val candidate = "k:$found"
                if (seen.add(candidate)) key = candidate else duplicated = true
            }
        }
        // 区切りの値は文字列か数値（最短表現）だけ。ほかの値・引けないときは null（見出しの無いかたまりになる。報告しない）
        val section = sectionPath?.let { path ->
            when (val v = item.valueAt(path)) {
                is JsonValue.Str -> v.value
                is JsonValue.Number -> JsonNumberFormat.canonical(v.value)
                else -> null
            }
        }
        SduiListEntry(index, item, key, section)
    }
    if (missing) reportAt("key", "some items have no string or number at the key path")
    if (duplicated) reportAt("key", "some items have the same key")
    return entries
}

/**
 * `list`・`grid`・`pager` の項目を、`items`・`key` の値が変わらない間使い回す表（仕様 14.1 節）。
 *
 * 項目を作る手間は項目の数に比例し（最大 10000）、描き直しのたびに作り直すと重い。画面ごとに 1 つ持ち、
 * ノードの場所（と `list` の中なら項目のキー）ごとの [Slot] を [SduiComponent.Companion.resolve] に渡す。
 * 場所ごとに前の 1 つだけを覚え、`items`・`key`・報告の場所が前と同じ（数値はビットの並び、文字列はそのまま）なら前の項目を返して、
 * 前と同じ報告を流し直す。場所が [MAX_SLOTS] を、覚えた項目の合計が [MAX_ENTRIES] を超えたら、覚えたものをすべて捨てる
 * （入れ子の `list` で、サーバの JSON 次第でメモリが膨らまないように）。
 *
 * 不変条件: 1 つの表は 1 つのスレッド（Compose のコンポーズを走らせるメインスレッド）からだけ使う。中は同期しない。
 */
public class SduiListEntryCache {
    /** 使い回す場所。 */
    public class Slot internal constructor(internal val cache: SduiListEntryCache, internal val name: String)

    private class Saved(
        val items: JsonValue?,
        val key: JsonValue?,
        val section: JsonValue?,
        val location: String,
        val entries: List<SduiListEntry>,
        val issues: List<SduiIssue>,
    )

    private val saved = HashMap<String, Saved>()
    private var entryCount = 0

    /** 場所 [name]（ノードの場所と、`list` の中なら項目のキーを含めた、描画の中で一意な文字列）。 */
    public fun slot(name: String): Slot = Slot(this, name)

    /**
     * [type] のノードの場所。項目を持つ `list`・`grid`・`pager`・`swipeCards` だけに作り、ほかは `null`（名前を組み立てる手間を省く）。
     * [location] はノードの場所、[itemKeys] は囲む `list` の項目のキー（外側から順）。
     */
    public fun slot(type: String, location: String, itemKeys: kotlin.collections.List<String>): Slot? =
        if (type == "list" || type == "grid" || type == "pager" || type == "swipeCards") slot(slotName(location, itemKeys)) else null

    /** [node] の場所。[slot] の種類に加えて、`template` を書いた `row`・`column`（項目の数だけ繰り返す並び）にも作る。 */
    public fun slot(node: SduiNode, location: String, itemKeys: kotlin.collections.List<String>): Slot? =
        if (node.repeatsTemplate) slot(slotName(location, itemKeys)) else slot(node.type, location, itemKeys)

    /** 覚えている場所の数（テスト用）。 */
    internal val count: Int get() = saved.size

    /** 覚えている項目の合計（テスト用）。 */
    internal val totalEntries: Int get() = entryCount

    internal fun entries(
        slot: String,
        items: JsonValue?,
        key: JsonValue?,
        section: JsonValue?,
        location: String,
        report: SduiIssueReporter?,
        build: (recorder: SduiIssueReporter) -> List<SduiListEntry>,
    ): List<SduiListEntry> {
        val old = saved[slot]
        if (old != null && old.location == location && same(old.items, items) && same(old.key, key) && same(old.section, section)) {
            old.issues.forEach { report?.invoke(it) }
            return old.entries
        }
        val issues = mutableListOf<SduiIssue>()
        val entries = build { issues += it }
        issues.forEach { report?.invoke(it) }
        val rest = entryCount - (old?.entries?.size ?: 0)
        if ((old == null && saved.size >= MAX_SLOTS) || rest + entries.size > MAX_ENTRIES) {
            saved.clear()
            entryCount = 0
        } else {
            entryCount = rest
        }
        saved[slot] = Saved(items, key, section, location, entries, issues)
        entryCount += entries.size
        return entries
    }

    public companion object {
        /** 覚える場所の数の上限（入れ子の `list` の項目ごとに場所ができるので、際限なく増やさない）。 */
        internal const val MAX_SLOTS: Int = 1_000

        /** 覚える項目の合計の上限（`list` 10 個ぶんの最大の項目数）。 */
        internal const val MAX_ENTRIES: Int = SduiComponent.List.MAX_ITEMS * 10

        /**
         * ノードの場所と、囲む `list` の項目のキー（外側から順）からの場所の名前。区切りに U+001F を使う（キーに入りうる文字と
         * 重なっても、結果は `items`・`key`・場所で比べるので、使い回しが外れるだけで誤らない）。
         */
        public fun slotName(location: String, itemKeys: kotlin.collections.List<String>): String =
            (listOf(location) + itemKeys).joinToString("\u001F")

        private fun same(a: JsonValue?, b: JsonValue?): Boolean =
            if (a == null || b == null) a == null && b == null else a.isIdentical(b)
    }
}

/**
 * 同じ値か。数値はビットの並び（`-0` と `0` は別）、文字列とキーはそのまま（UTF-16 の並び）で比べる。
 * 配列・オブジェクトが同じものを指していれば中を見ない（Store から読んだ値が変わっていない間は、ここで終わる）。
 */
internal fun JsonValue.isIdentical(other: JsonValue): Boolean = when (this) {
    JsonValue.Null -> other == JsonValue.Null
    is JsonValue.Bool -> other is JsonValue.Bool && value == other.value
    is JsonValue.Number -> other is JsonValue.Number && value.toRawBits() == other.value.toRawBits()
    is JsonValue.Str -> other is JsonValue.Str && value == other.value
    is JsonValue.Array ->
        other is JsonValue.Array && items.size == other.items.size &&
            (items === other.items || items.indices.all { items[it].isIdentical(other.items[it]) })
    is JsonValue.Object ->
        other is JsonValue.Object && fields.size == other.fields.size &&
            (fields === other.fields || fields.all { (k, v) -> other.fields[k]?.let { v.isIdentical(it) } ?: false })
}
