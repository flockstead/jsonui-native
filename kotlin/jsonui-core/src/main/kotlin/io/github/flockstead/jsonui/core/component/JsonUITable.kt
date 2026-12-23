package io.github.flockstead.jsonui.core.component

import io.github.flockstead.jsonui.core.JsonPath
import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.expression.JsonUITemplate
import io.github.flockstead.jsonui.core.style.JsonUIColor
import io.github.flockstead.jsonui.core.style.JsonUIEdgeInsets
import io.github.flockstead.jsonui.core.style.JsonUITextDecoration
import io.github.flockstead.jsonui.core.style.JsonUITextStyle
import io.github.flockstead.jsonui.core.style.PropReader
import io.github.flockstead.jsonui.core.style.textDecoration
import io.github.flockstead.jsonui.core.valueAt

/** 表の列（Swift の `JsonUITableColumn` と同じ）。 */
public data class JsonUITableColumn(
    /** 見出しの文字。 */
    val title: String,
    /** セルの文字の横の揃え（`START` は書き始め側）。見出しも同じに揃える。 */
    val align: JsonUIAlignment = JsonUIAlignment.START,
    /** 固定の幅（pt / dp。セルの余白を含む）。`null` なら中身から決める。 */
    val width: Double? = null,
    /** 列の文字の色（見出しは `headerColor` が勝つ。セルの `color` が勝つ）。 */
    val color: JsonUIColor? = null,
    /** 列の塗り（見出しの行を含む）。行の塗りの上、セルの塗りの下に重ねる。 */
    val background: JsonUIColor? = null,
    /** 列のデータのセルの文字の太さ（見出しは 600 のまま。セルの `fontWeight` が勝つ）。 */
    val fontWeight: Int? = null,
    /** 見出しを押してこの列で並べ替えられるか（表の `bind` があるときだけ押せる）。 */
    val sortable: Boolean = false,
)

/** 表のセル（Swift の `JsonUITableCell` と同じ）。 */
public data class JsonUITableCell(
    /** 文字（`text` と同じ読み方で文字にしたもの）。 */
    val text: String,
    /** 文字の前に置くアイコンの名前（`icon` と同じ名前）。`null` なら置かない。 */
    val icon: String? = null,
    /** 文字とアイコンの色。`null` なら列の `color`、それも無ければノードの文字の色。 */
    val color: JsonUIColor? = null,
    /** セルの塗り（行・列の塗りの上に重ねる）。 */
    val background: JsonUIColor? = null,
    /** 文字の太さ（100〜900）。`null` なら列の `fontWeight`、それも無ければノードの太さ。 */
    val fontWeight: Int? = null,
    /** 文字の線（値下げ前の価格の取り消し線など）。 */
    val textDecoration: JsonUITextDecoration? = null,
    /** 読み上げの文。`null` なら文字を読む。 */
    val alt: String? = null,
)

/** 表の 1 つのセルを描くための見た目（[JsonUIComponent.Table.lines] が決める。Swift の `JsonUITableCellAppearance` と同じ）。 */
public data class JsonUITableCellAppearance(
    /** 文字。 */
    val text: String,
    /** 文字の前のアイコンの名前。 */
    val icon: String? = null,
    /** 下から順に重ねる塗り（行・列・セル）。 */
    val fills: List<JsonUIColor> = emptyList(),
    /** 文字とアイコンの色。`null` ならノードの文字の色。 */
    val color: JsonUIColor? = null,
    /** 文字の太さ。`null` ならノードの太さ。 */
    val fontWeight: Int? = null,
    /** 文字の線。`null` ならノードの `textDecoration`。 */
    val textDecoration: JsonUITextDecoration? = null,
    /** 読み上げの文。`null` なら文字を読む。 */
    val alt: String? = null,
    /** 見出しのセル（見出しの行と `rowHeader` の 1 列目）。読み上げで見出しとして読む。 */
    val header: Boolean = false,
) {
    /** アイコンの大きさの比と、アイコンと文字の間。 */
    public companion object {
        /** セルのアイコンの大きさの、セルの文字の大きさに対する比。 */
        public const val ICON_SCALE: Double = 1.2

        /** アイコンと文字の間（pt / dp）。 */
        public const val ICON_SPACING: Double = 4.0
    }
}

/**
 * 描く行（`header` なら見出しの行が先頭）ごとの、セルの見た目を決めたもの。各 OS はこれを描くだけにする
 * （仕様 13 節「表」のセルの見た目。表は `schema/samples/table/cells.json`。Swift の `Table.lines()` と同じ）。
 * 塗りは行（見出し・縞）→ 列 → セルの順に重ねる。文字の色は、見出しは `headerColor`・列の `color`、データはセル・列の先に書いたもの。
 * 太さは、見出しと `rowHeader` の 1 列目は 600、データはセル・列の先に書いたもの（`rowHeader` の 1 列目でも書いたものが勝つ）。
 */
public fun JsonUIComponent.Table.lines(): List<List<JsonUITableCellAppearance>> {
    val out = ArrayList<List<JsonUITableCellAppearance>>(rows.size + (if (header) 1 else 0))
    if (header) {
        out += columns.map { column ->
            JsonUITableCellAppearance(
                text = column.title,
                fills = listOfNotNull(headerBackground, column.background),
                color = headerColor ?: column.color,
                fontWeight = 600,
                header = true,
            )
        }
    }
    rows.forEachIndexed { i, row ->
        val rowFill = if (striped && i % 2 == 1) listOf(stripeColor) else emptyList()
        out += columns.mapIndexed { c, column ->
            val cell = row.getOrNull(c) ?: JsonUITableCell("")
            val heading = rowHeader && c == 0
            JsonUITableCellAppearance(
                text = cell.text,
                icon = cell.icon,
                fills = rowFill + listOfNotNull(column.background, cell.background),
                color = cell.color ?: column.color,
                fontWeight = cell.fontWeight ?: column.fontWeight ?: (if (heading) 600 else null),
                textDecoration = cell.textDecoration,
                alt = cell.alt,
                header = heading,
            )
        }
    }
    return out
}

/** 表の区切りの線（`gridLines`）。 */
public enum class JsonUITableGridLines(
    /** JSON での書き方。 */
    public val rawValue: String,
) {
    /** 行と行の間だけ（既定）。 */
    ROWS("rows"),

    /** 行と行の間と、列と列の間。 */
    ALL("all"),

    /** 引かない。 */
    NONE("none"),
}

internal val TABLE_HEADER_BACKGROUND: JsonUIColor = JsonUIColor(0x76, 0x76, 0x80, 0x1F)
internal val TABLE_STRIPE_COLOR: JsonUIColor = JsonUIColor(0x76, 0x76, 0x80, 0x0F)
internal val TABLE_CELL_PADDING: JsonUIEdgeInsets = JsonUIEdgeInsets(top = 8.0, start = 12.0, bottom = 8.0, end = 12.0)

/**
 * 表の列の幅の決め方（仕様 13 節の「表の列の幅」）。各 OS はセルを測って渡すだけにし、決め方はここに置く
 * （共有の表 `schema/samples/table/columns.json`。Swift の `JsonUITableLayout` と同じ）。
 */
public object JsonUITableLayout {
    /** 中身から決める列を、これより細くはしない（中身がこれより細ければ中身の幅）。 */
    public const val MIN_COLUMN_WIDTH: Double = 48.0

    /**
     * 止めた列の幅の和（[columnWidths] の結果の、書き始め側の [frozen] 列の和）。止める表（`frozenColumns`）は、中身の幅の和が
     * 使える幅に収まらないときだけ横にスクロールし、列は上限なしの幅（中身の幅）で並べる。この幅の所までを止める。
     */
    public fun frozenWidth(widths: List<Double>, frozen: Int): Double = widths.take(maxOf(frozen, 0)).sum()

    /**
     * 止める表（`frozenColumns`）を横にスクロールさせるか、させるなら何列を止めるか（共有の表 `schema/samples/table/frozen.json`）。
     * [widths] は上限なしの幅で決めた列の幅（中身の幅。固定の列は固定の幅）、[available] は表に使える幅（`null`・NaN・無限大なら
     * スクロールしない）、[frozen] は書いた `frozenColumns`（0 以上、列の数 − 1 までに抑える）。
     *
     * スクロールしないなら `null`（今までどおり並べる）。止める列が 0 以下・列の幅の和が使える幅以下でもスクロールしない。
     * スクロールするなら止める列の数。止めた列の幅の和が使える幅の半分を超える間は、書き終わり側から止める列を減らす（流れる列の
     * 見える所を残す。0 列になれば止めずに表全体を流す）。Swift の `frozenColumns(_:available:frozen:)` と同じ。
     */
    public fun frozenColumns(widths: List<Double>, available: Double?, frozen: Int): Int? {
        val wanted = minOf(maxOf(frozen, 0), widths.size - 1)
        if (wanted <= 0 || available == null || !available.isFinite()) return null
        if (widths.sum() <= available) return null
        var count = wanted
        while (count > 0 && frozenWidth(widths, count) > available / 2) count -= 1
        return count
    }

    /**
     * 列の幅。[natural] は列ごとの中身の幅（見出しとセルを 1 行で描いた幅のうち最も広いもの。セルの余白を含む。固定の列の値は
     * 使わない）、[fixed] は固定の幅（`null` の列は中身から決める）、[available] は表に使える幅（`null`・無限大・NaN なら上限なし）。
     *
     * 固定の列は固定の幅。残り（使える幅 − 固定の列の和。負なら 0）に中身の幅の和が収まれば、余りを中身の幅に比例して足す
     * （中身の幅が全部 0 なら等分）。収まらなければ広い列から細くする（中身の幅の狭い列から順に、残りを残りの列で等分した幅に
     * 収まれば中身の幅のまま、収まらない列はどれもその等分の幅）。どの列も `min(中身の幅, MIN_COLUMN_WIDTH)` より細くしない（下限でも
     * 入らなければはみ出す）。中身から決める列が無ければ固定の幅のまま。
     */
    public fun columnWidths(natural: List<Double>, fixed: List<Double?>, available: Double?): List<Double> {
        val count = maxOf(natural.size, fixed.size)

        fun clean(v: Double): Double = if (v.isFinite() && v > 0) v else 0.0
        val naturals = List(count) { natural.getOrNull(it)?.let(::clean) ?: 0.0 }
        val fixeds = List(count) { fixed.getOrNull(it)?.let(::clean) }
        val widths = MutableList(count) { fixeds[it] ?: naturals[it] }
        if (available == null || !available.isFinite()) return widths
        val autos = (0 until count).filter { fixeds[it] == null }
        if (autos.isEmpty()) return widths
        val fixedSum = fixeds.sumOf { it ?: 0.0 }
        val room = maxOf(clean(available) - fixedSum, 0.0)
        val naturalSum = autos.sumOf { naturals[it] }
        if (naturalSum <= room) {
            val extra = room - naturalSum
            for (i in autos) widths[i] = if (naturalSum > 0) naturals[i] + extra * naturals[i] / naturalSum else room / autos.size
            return widths
        }
        // 縮める。広い列から細くする（Swift の columnWidths と同じ）: 中身の幅の狭い順に見て、残りを残りの列で等分した幅（上限）に
        // 収まる列は中身の幅のまま、収まらない列はどれも上限の幅。どの列も min(中身の幅, MIN_COLUMN_WIDTH) より細くしない。
        val order = autos.sortedWith(compareBy({ naturals[it] }, { it }))
        var budget = room
        for ((k, i) in order.withIndex()) {
            val cap = budget / (order.size - k)
            if (naturals[i] <= cap) {
                widths[i] = naturals[i]
                budget -= naturals[i]
            } else {
                for (j in order.subList(k, order.size)) widths[j] = maxOf(cap, minOf(naturals[j], MIN_COLUMN_WIDTH))
                break
            }
        }
        return widths
    }
}

/** `table` の `props`。`columns` は 1〜12 の列（文字なら見出しだけの列）、`rows` は値の配列かオブジェクトの行（0〜500）。 */
internal fun PropReader.table(): JsonUIComponent.Table {
    val columns = mutableListOf<JsonUITableColumn>()
    val keys = mutableListOf<JsonPath?>()
    val columnsAt = "$propsLocation.columns"
    when (val raw = props["columns"]) {
        null, JsonValue.Null -> reportAt("columns", "table needs columns")
        is JsonValue.Array -> {
            if (raw.items.isEmpty() || raw.items.size > JsonUIComponent.Table.MAX_COLUMNS) {
                reportAt("columns", "expected 1 to ${JsonUIComponent.Table.MAX_COLUMNS} columns")
            }
            raw.items.take(JsonUIComponent.Table.MAX_COLUMNS).forEachIndexed { i, item ->
                val (column, key) = tableColumn(item, "$columnsAt.$i")
                columns += column
                keys += key
            }
        }
        else -> reportAt("columns", "expected an array of columns")
    }
    val (rows, sources) = if (columns.isEmpty()) emptyList<List<JsonUITableCell>>() to emptyList() else tableRows(keys)
    return JsonUIComponent.Table(
        columns = columns,
        rows = rows,
        header = bool("header") ?: true,
        striped = bool("striped") ?: false,
        gridLines = choice("gridLines", JsonUITableGridLines.entries) { it.rawValue } ?: JsonUITableGridLines.ROWS,
        headerBackground = color("headerBackground") ?: TABLE_HEADER_BACKGROUND,
        stripeColor = color("stripeColor") ?: TABLE_STRIPE_COLOR,
        dividerColor = color("dividerColor"),
        cellPadding = padding("cellPadding") ?: TABLE_CELL_PADDING,
        headerColor = color("headerColor"),
        rowHeader = bool("rowHeader") ?: false,
        frozenColumns = frozenColumns(columns.size),
        frozenBackground = color("frozenBackground"),
        rowSources = sources,
        bind = optionalBind(),
    )
}

/** `frozenColumns`（0〜11 の整数）。列の数以上なら報告して、列の数 − 1 に抑える（全部止めるとスクロールする列が無い）。 */
private fun PropReader.frozenColumns(count: Int): Int {
    val cap = JsonUIComponent.Table.MAX_COLUMNS - 1
    val n = number("frozenColumns", "an integer from 0 to $cap") { it >= 0 && it <= cap && it == Math.rint(it) } ?: return 0
    val frozen = n.toInt()
    if (count > 0 && frozen >= count) {
        reportAt("frozenColumns", "expected fewer than the $count columns")
        return count - 1
    }
    return frozen
}

/** 列 1 つ。文字（数・bool も）なら見出しだけ。オブジェクトなら `title`・`align`・`width`・`key`・`color`・`background`・`fontWeight`。ほかは報告して見出しの無い列（位置を残す）。 */
private fun PropReader.tableColumn(value: JsonValue, at: String): Pair<JsonUITableColumn, JsonPath?> = when (value) {
    is JsonValue.Str, is JsonValue.Number, is JsonValue.Bool -> JsonUITableColumn(JsonUITemplate.embed(value)) to null
    is JsonValue.Object -> {
        reportUnknownKeysAt(value.fields, at, COLUMN_KEYS, "unknown column key")
        val reader = nested(value.fields, at)
        val width = reader.length("width")
        val key = reader.read("key", "a dot-separated path such as \"size\"") { v -> v.stringValue?.let { JsonPath.parse(it) } }
        JsonUITableColumn(
            reader.text("title"),
            reader.choice("align", JsonUIAlignment.entries) { it.rawValue } ?: JsonUIAlignment.START,
            width,
            reader.color("color"),
            reader.color("background"),
            JsonUITextStyle.fontWeight(reader),
            reader.bool("sortable") ?: false,
        ) to key
    }
    else -> {
        reportIssue(at, "expected a column title or {title, align, width, key, color, background, fontWeight, sortable}")
        JsonUITableColumn("") to null
    }
}

/**
 * 行。配列の行は位置でセルを引き（列より多いセルは報告して捨てる）、オブジェクトの行は列の `key` のパスで引く。ほかの行は報告して描かない。
 * 描く行ごとに、JSON に書いた行と番号も返す（`onRowTap`）。
 */
private fun PropReader.tableRows(keys: List<JsonPath?>): Pair<List<List<JsonUITableCell>>, List<JsonUITableRowSource>> {
    val rowsAt = "$propsLocation.rows"
    var items = read("rows", "an array") { it.arrayValue } ?: return emptyList<List<JsonUITableCell>>() to emptyList()
    if (items.size > JsonUIComponent.Table.MAX_ROWS) {
        reportAt("rows", "only the first ${JsonUIComponent.Table.MAX_ROWS} rows are shown")
        items = items.take(JsonUIComponent.Table.MAX_ROWS)
    }

    fun cell(value: JsonValue?, at: String): JsonUITableCell = when (value) {
        null, JsonValue.Null -> EMPTY_CELL
        is JsonValue.Array -> {
            reportIssue(at, "expected a string, number, bool or {text, icon, …}")
            EMPTY_CELL
        }
        is JsonValue.Object -> tableCell(value.fields, at)
        else -> JsonUITableCell(JsonUITemplate.embed(value))
    }
    val rows = ArrayList<List<JsonUITableCell>>(items.size)
    val sources = ArrayList<JsonUITableRowSource>(items.size)
    items.forEachIndexed { i, item ->
        val at = "$rowsAt.$i"
        when (item) {
            is JsonValue.Array -> {
                if (item.items.size > keys.size) reportIssue(at, "expected at most ${keys.size} cells")
                rows += List(keys.size) { j -> cell(item.items.getOrNull(j), "$at.$j") }
                sources += JsonUITableRowSource(item, i, List(keys.size) { j -> item.items.getOrNull(j) ?: JsonValue.Null })
            }
            is JsonValue.Object -> {
                rows += keys.map { key -> if (key == null) EMPTY_CELL else cell(item.valueAt(key), "$at.$key") }
                sources += JsonUITableRowSource(item, i, keys.map { key -> key?.let { item.valueAt(it) } ?: JsonValue.Null })
            }
            else -> reportIssue(at, "expected an array of cells or an object")
        }
    }
    return rows to sources
}

/** 行の出どころ [source] の `onRowTap` で読める値（`item` は JSON に書いた行のまま、`index` は `rows` の中の番号）。 */
internal fun tableLocals(source: JsonUITableRowSource): Map<String, JsonValue> =
    mapOf("item" to source.item, "index" to JsonValue.Number(source.index.toDouble()))

/**
 * 表のデータの行の出どころ（`onRowTap` の `item`・`index`）。[item] は JSON に書いた行のまま、[index] は `rows` の中の番号（0 から）。
 * [values] は列ごとの JSON に書いたままの値（並べ替えに使う。配列の行は位置、オブジェクトの行は列の `key` で引いたもの。無ければ `null`）。
 */
public data class JsonUITableRowSource(val item: JsonValue, val index: Int, val values: List<JsonValue> = emptyList())

private val EMPTY_CELL = JsonUITableCell("")
private val COLUMN_KEYS = setOf("title", "align", "width", "key", "color", "background", "fontWeight", "sortable")
private val CELL_KEYS = setOf("text", "icon", "color", "background", "fontWeight", "textDecoration", "alt")

/** 見た目付きのセル `{text, icon, color, background, fontWeight, textDecoration, alt}`。知らないキーは報告して無視する。 */
private fun PropReader.tableCell(fields: Map<String, JsonValue>, at: String): JsonUITableCell {
    reportUnknownKeysAt(fields, at, CELL_KEYS, "unknown cell key")
    val reader = nested(fields, at)
    return JsonUITableCell(
        text = reader.text("text"),
        icon = reader.read("icon", "a non-empty string") { v -> v.stringValue?.takeIf { it.isNotEmpty() } },
        color = reader.color("color"),
        background = reader.color("background"),
        fontWeight = JsonUITextStyle.fontWeight(reader),
        textDecoration = reader.textDecoration(),
        alt = reader.read("alt", "a string") { v -> v.stringValue }?.takeIf { it.isNotEmpty() },
    )
}
