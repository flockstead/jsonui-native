import Foundation

extension JsonUIComponent {
    /// 行と列のある表（仕様 13 節の `table`）。セルは文字（とアイコン・セルごとの見た目）。列の幅は ``JsonUITableLayout/columnWidths(natural:fixed:available:)`` で決める。
    /// Kotlin の `JsonUIComponent.Table` と同じ読み方。
    public struct Table: Sendable, Hashable {
        /// 列の数の上限。
        public static let maxColumns = 12
        /// 行の数の上限（見出しを除く）。表は全部の行を描く（遅延描画しない）ので、長い並びは `list` を使う。
        public static let maxRows = 500
        /// 見出しの行の塗りの既定（`markdown` のコードの後ろと同じ薄い灰色）。
        public static let defaultHeaderBackground = JsonUIColor(red: 0x76, green: 0x76, blue: 0x80, alpha: 0x1F)
        /// 縞の行の塗りの既定（見出しより薄い灰色）。
        public static let defaultStripeColor = JsonUIColor(red: 0x76, green: 0x76, blue: 0x80, alpha: 0x0F)
        /// セルの内側の余白の既定（横 12・縦 8）。
        public static let defaultCellPadding = JsonUIEdgeInsets(top: 8, start: 12, bottom: 8, end: 12)

        /// 列（1〜``maxColumns``）。
        public var columns: [JsonUITableColumn]
        /// 行ごとのセル。どの行も列と同じ数。
        public var rows: [[JsonUITableCell]]
        /// 見出しの行を出すか。
        public var header: Bool
        /// 1 行おきに塗るか（見出しの次の行から数えて 2 行目・4 行目…を塗る）。
        public var striped: Bool
        /// 区切りの線の引き方。
        public var gridLines: JsonUITableGridLines
        /// 見出しの行の塗り。
        public var headerBackground: JsonUIColor
        /// 縞の行の塗り。
        public var stripeColor: JsonUIColor
        /// 区切りの線の色。`nil` ならプラットフォームの既定（`divider` と同じ）。
        public var dividerColor: JsonUIColor?
        /// セルの内側の余白。
        public var cellPadding: JsonUIEdgeInsets
        /// 見出しの行の文字の色。`nil` なら列の `color`、それも無ければノードの文字の色。
        public var headerColor: JsonUIColor?
        /// 1 列目を見出しの列にするか（データの行の 1 列目を semibold にし、行の見出しとして読み上げる）。
        public var rowHeader: Bool
        /// 横に収まらないとき、表が自分で横にスクロールし、書き始め側のこの数の列を止めておく（0 なら止めずに、今までどおり列を縮める）。
        /// 列の数より少ない（読むときに抑える）。
        public var frozenColumns: Int
        /// 止めた列の下に敷く地（スクロールした列が透けないように）。`nil` ならプラットフォームの画面の地の色。
        public var frozenBackground: JsonUIColor?
        /// ``rows`` の行ごとの、JSON に書いた行と `rows` の中の番号（`onRowTap` の `item`・`index`。読めない行を飛ばすので番号は
        /// ``rows`` の位置と違うことがある）。足りない行は押しても何もしない。
        public var rowSources: [JsonUITableRowSource]
        /// 並べ替えの状態 `{column, descending}` を読み書きする `state` の下のパス（``JsonUITableSort``）。`nil` なら並べ替えない。
        public var bind: JsonPath?

        public init(
            columns: [JsonUITableColumn], rows: [[JsonUITableCell]] = [], header: Bool = true, striped: Bool = false,
            gridLines: JsonUITableGridLines = .rows, headerBackground: JsonUIColor = Table.defaultHeaderBackground,
            stripeColor: JsonUIColor = Table.defaultStripeColor, dividerColor: JsonUIColor? = nil,
            cellPadding: JsonUIEdgeInsets = Table.defaultCellPadding, headerColor: JsonUIColor? = nil, rowHeader: Bool = false,
            frozenColumns: Int = 0, frozenBackground: JsonUIColor? = nil, rowSources: [JsonUITableRowSource] = [],
            bind: JsonPath? = nil
        ) {
            self.bind = bind
            self.columns = columns
            self.rows = rows
            self.header = header
            self.striped = striped
            self.gridLines = gridLines
            self.headerBackground = headerBackground
            self.stripeColor = stripeColor
            self.dividerColor = dividerColor
            self.cellPadding = cellPadding
            self.headerColor = headerColor
            self.rowHeader = rowHeader
            self.frozenColumns = frozenColumns
            self.frozenBackground = frozenBackground
            self.rowSources = rowSources
        }

        /// データの行 `row`（``rows`` の位置。見出しを数えない）を押したときの `onRowTap` で読める値（`item` は JSON に書いた行のまま、
        /// `index` は `rows` の中の番号）。出どころの無い行なら `nil`（押しても何もしない。外の `item` を漏らさない）。
        public func locals(ofRow row: Int) -> [String: JsonValue]? {
            guard rowSources.indices.contains(row) else { return nil }
            let source = rowSources[row]
            return ["item": source.item, "index": .number(Double(source.index))]
        }

        /// 描く行（`header` なら見出しの行が先頭）ごとの、セルの見た目を決めたもの。各 OS はこれを描くだけにする
        /// （決め方は仕様 13 節「表」のセルの見た目。表は `schema/samples/table/cells.json`。Kotlin の `Table.lines()` と同じ）。
        ///
        /// - 塗り: 行の塗り（見出し・縞）→ 列の `background` → セルの `background` の順に重ねる。
        /// - 文字の色: 見出しは `headerColor`・列の `color`、データはセルの `color`・列の `color` の先に書いたもの。無ければノードの文字の色（`nil`）。
        /// - 太さ: 見出しと、`rowHeader` の 1 列目は 600。データはセルの `fontWeight`・列の `fontWeight` の先に書いたもの（`rowHeader` の 1 列目でも書いたものが勝つ）。
        public func lines() -> [[JsonUITableCellAppearance]] {
            var out: [[JsonUITableCellAppearance]] = []
            out.reserveCapacity(rows.count + (header ? 1 : 0))
            if header {
                out.append(columns.map { column in
                    JsonUITableCellAppearance(
                        text: column.title, fills: [headerBackground] + (column.background.map { [$0] } ?? []),
                        color: headerColor ?? column.color, fontWeight: 600, header: true
                    )
                })
            }
            for (i, row) in rows.enumerated() {
                let rowFill: [JsonUIColor] = striped && i % 2 == 1 ? [stripeColor] : []
                out.append(columns.indices.map { c in
                    let column = columns[c]
                    let cell = c < row.count ? row[c] : JsonUITableCell(text: "")
                    let heading = rowHeader && c == 0
                    return JsonUITableCellAppearance(
                        text: cell.text, icon: cell.icon,
                        fills: rowFill + [column.background, cell.background].compactMap { $0 },
                        color: cell.color ?? column.color, fontWeight: cell.fontWeight ?? column.fontWeight ?? (heading ? 600 : nil),
                        textDecoration: cell.textDecoration, alt: cell.alt, header: heading
                    )
                })
            }
            return out
        }
    }
}

/// 表のセル。文字だけのセルは `"S"` のように書ける。
public struct JsonUITableCell: Sendable, Hashable, ExpressibleByStringLiteral {
    /// 文字（`text` と同じ読み方で文字にしたもの）。
    public var text: String
    /// 文字の前に置くアイコンの名前（`icon` と同じ名前）。`nil` なら置かない。
    public var icon: String?
    /// 文字とアイコンの色。`nil` なら列の `color`、それも無ければノードの文字の色。
    public var color: JsonUIColor?
    /// セルの塗り（行・列の塗りの上に重ねる）。
    public var background: JsonUIColor?
    /// 文字の太さ（100〜900）。`nil` なら列の `fontWeight`、それも無ければノードの太さ。
    public var fontWeight: Int?
    /// 文字の線（値下げ前の価格の取り消し線など）。
    public var textDecoration: JsonUITextDecoration?
    /// 読み上げの文（✓ のアイコンだけのセルを「あり」と読ませるなど）。`nil` なら文字を読む。
    public var alt: String?

    public init(
        text: String, icon: String? = nil, color: JsonUIColor? = nil, background: JsonUIColor? = nil, fontWeight: Int? = nil,
        textDecoration: JsonUITextDecoration? = nil, alt: String? = nil
    ) {
        self.text = text
        self.icon = icon
        self.color = color
        self.background = background
        self.fontWeight = fontWeight
        self.textDecoration = textDecoration
        self.alt = alt
    }

    public init(stringLiteral value: String) {
        self.init(text: value)
    }
}

/// 表の 1 つのセルを描くための見た目（``JsonUIComponent/Table/lines()`` が決める）。
public struct JsonUITableCellAppearance: Sendable, Hashable {
    /// セルのアイコンの大きさの、セルの文字の大きさに対する比。
    public static let iconScale: Double = 1.2
    /// アイコンと文字の間（pt / dp）。
    public static let iconSpacing: Double = 4

    /// 文字。
    public var text: String
    /// 文字の前のアイコンの名前。
    public var icon: String?
    /// 下から順に重ねる塗り（行・列・セル）。
    public var fills: [JsonUIColor]
    /// 文字とアイコンの色。`nil` ならノードの文字の色。
    public var color: JsonUIColor?
    /// 文字の太さ。`nil` ならノードの太さ。
    public var fontWeight: Int?
    /// 文字の線。`nil` ならノードの `textDecoration`。
    public var textDecoration: JsonUITextDecoration?
    /// 読み上げの文。`nil` なら文字を読む。
    public var alt: String?
    /// 見出しのセル（見出しの行と `rowHeader` の 1 列目）。読み上げで見出しとして読む。
    public var header: Bool

    public init(
        text: String, icon: String? = nil, fills: [JsonUIColor] = [], color: JsonUIColor? = nil, fontWeight: Int? = nil,
        textDecoration: JsonUITextDecoration? = nil, alt: String? = nil, header: Bool = false
    ) {
        self.text = text
        self.icon = icon
        self.fills = fills
        self.color = color
        self.fontWeight = fontWeight
        self.textDecoration = textDecoration
        self.alt = alt
        self.header = header
    }
}

/// 表の列。
public struct JsonUITableColumn: Sendable, Hashable {
    /// 見出しの文字。
    public var title: String
    /// セルの文字の横の揃え（`start` は書き始め側）。見出しも同じに揃える。
    public var align: JsonUIAlignment
    /// 固定の幅（pt / dp。セルの余白を含む）。`nil` なら中身から決める。
    public var width: Double?
    /// 列の文字の色（見出しは `headerColor` が勝つ。セルの `color` が勝つ）。
    public var color: JsonUIColor?
    /// 列の塗り（見出しの行を含む。おすすめの列を目立たせるなど）。行の塗りの上、セルの塗りの下に重ねる。
    public var background: JsonUIColor?
    /// 列のデータのセルの文字の太さ（見出しは 600 のまま。セルの `fontWeight` が勝つ）。
    public var fontWeight: Int?
    /// 見出しを押してこの列で並べ替えられるか（表の `bind` があるときだけ押せる）。
    public var sortable: Bool

    public init(
        title: String, align: JsonUIAlignment = .start, width: Double? = nil, color: JsonUIColor? = nil, background: JsonUIColor? = nil,
        fontWeight: Int? = nil, sortable: Bool = false
    ) {
        self.sortable = sortable
        self.title = title
        self.align = align
        self.width = width
        self.color = color
        self.background = background
        self.fontWeight = fontWeight
    }
}

/// 表の区切りの線（`gridLines`）。
public enum JsonUITableGridLines: String, Sendable, Hashable, CaseIterable {
    /// 行と行の間だけ（既定）。
    case rows
    /// 行と行の間と、列と列の間。
    case all
    /// 引かない。
    case none
}

/// 表のデータの行の出どころ（`onRowTap` の `item`・`index`）。
public struct JsonUITableRowSource: Sendable, Hashable {
    /// JSON に書いた行のまま（値の配列かオブジェクト）。
    public var item: JsonValue
    /// `rows` の中の番号（0 から）。
    public var index: Int
    /// 列ごとの、JSON に書いたままの値（並べ替えに使う。配列の行は位置、オブジェクトの行は列の `key` で引いたもの。無ければ `null`）。
    public var values: [JsonValue]

    public init(item: JsonValue, index: Int, values: [JsonValue] = []) {
        self.item = item
        self.index = index
        self.values = values
    }
}

/// 表の列の幅の決め方（仕様 13 節の「表の列の幅」）。各 OS はセルを測って渡すだけにし、決め方はここに置く
/// （共有の表 `schema/samples/table/columns.json`。Kotlin の `JsonUITableLayout` と同じ）。
public enum JsonUITableLayout {
    /// 中身から決める列を、これより細くはしない（中身がこれより細ければ中身の幅）。
    public static let minColumnWidth: Double = 48

    /// 止めた列の幅の和（``columnWidths(natural:fixed:available:)`` の結果の、書き始め側の `frozen` 列の和）。
    /// 止める表（`frozenColumns`）は、中身の幅の和が使える幅に収まらないときだけ横にスクロールし、列は上限なしの幅（中身の幅）で
    /// 並べる。この幅の所までを止め、そこから書き終わり側をスクロールさせる。
    public static func frozenWidth(_ widths: [Double], frozen: Int) -> Double {
        widths.prefix(max(frozen, 0)).reduce(0, +)
    }

    /// 止める表（`frozenColumns`）を横にスクロールさせるか、させるなら何列を止めるか（共有の表 `schema/samples/table/frozen.json`）。
    /// - Parameters:
    ///   - widths: 上限なしの幅で決めた列の幅（中身の幅。固定の列は固定の幅）。
    ///   - available: 表に使える幅。`nil`・NaN・無限大（上限の無い横の中）ならスクロールしない。
    ///   - frozen: 書いた `frozenColumns`（0 以上、列の数 − 1 までに抑える）。
    /// - Returns: スクロールしないなら `nil`（今までどおり並べる）。止める列が 0 以下・列の幅の和が使える幅以下でもスクロールしない。
    ///   スクロールするなら止める列の数。止めた列の幅の和が使える幅の半分を超える間は、書き終わり側から止める列を減らす（流れる列の
    ///   見える所を残す。0 列になれば止めずに表全体を流す）。
    public static func frozenColumns(_ widths: [Double], available: Double?, frozen: Int) -> Int? {
        let wanted = min(max(frozen, 0), widths.count - 1)
        guard wanted > 0, let available, available.isFinite else { return nil }
        guard widths.reduce(0, +) > available else { return nil }
        var count = wanted
        while count > 0 && frozenWidth(widths, frozen: count) > available / 2 {
            count -= 1
        }
        return count
    }

    /// 列の幅。
    /// - Parameters:
    ///   - natural: 列ごとの中身の幅（見出しとセルを 1 行で描いた幅のうち最も広いもの。セルの余白を含む）。固定の列の値は使わない。
    ///   - fixed: 列ごとの固定の幅（`width`）。`nil` の列は中身から決める。
    ///   - available: 表に使える幅。`nil`・無限大（上限の無い横の中）なら、どの列も中身の幅（固定の列は固定の幅）。
    /// - Returns: 列ごとの幅（`natural` と同じ数。足りない値は 0 とみなす）。
    ///
    /// 決め方: 固定の列は固定の幅。残り（使える幅 − 固定の列の和。負なら 0）に中身の幅の和が収まれば、余りを中身の幅に
    /// 比例して足す（中身の幅が全部 0 なら等分）。収まらなければ広い列から細くする（中身の幅の狭い列から順に、残りを残りの列で
    /// 等分した幅に収まれば中身の幅のまま、収まらない列はどれもその等分の幅）。どの列も `min(中身の幅, minColumnWidth)` より
    /// 細くしない（下限でも入らなければはみ出す）。中身から決める列が無ければ固定の幅のまま。
    public static func columnWidths(natural: [Double], fixed: [Double?], available: Double?) -> [Double] {
        let count = max(natural.count, fixed.count)
        func clean(_ v: Double) -> Double { v.isFinite && v > 0 ? v : 0 }
        let naturals = (0..<count).map { $0 < natural.count ? clean(natural[$0]) : 0 }
        let fixeds = (0..<count).map { $0 < fixed.count ? fixed[$0].map(clean) : nil }
        var widths = (0..<count).map { fixeds[$0] ?? naturals[$0] }
        guard let available, available.isFinite else { return widths }
        let autos = (0..<count).filter { fixeds[$0] == nil }
        guard !autos.isEmpty else { return widths }
        let fixedSum = (0..<count).reduce(0.0) { $0 + (fixeds[$1] ?? 0) }
        let room = max(clean(available) - fixedSum, 0)
        let naturalSum = autos.reduce(0.0) { $0 + naturals[$1] }
        if naturalSum <= room {
            let extra = room - naturalSum
            for i in autos {
                widths[i] = naturalSum > 0 ? naturals[i] + extra * naturals[i] / naturalSum : room / Double(autos.count)
            }
            return widths
        }
        // 縮める。広い列から細くする: 中身の幅の狭い順に見て、残りを残りの列で等分した幅（上限）に収まる列は中身の幅のまま、
        // 収まらない列はどれも上限の幅にする（数・サイズなどの短い列は折り返さず、長い文の列だけが折り返す）。
        // そのうえで、どの列も min(中身の幅, minColumnWidth) より細くしない（下限でも入らなければはみ出す）。
        let order = autos.sorted { naturals[$0] != naturals[$1] ? naturals[$0] < naturals[$1] : $0 < $1 }
        var budget = room
        for (k, i) in order.enumerated() {
            let cap = budget / Double(order.count - k)
            if naturals[i] <= cap {
                widths[i] = naturals[i]
                budget -= naturals[i]
            } else {
                for j in order[k...] { widths[j] = max(cap, min(naturals[j], minColumnWidth)) }
                break
            }
        }
        return widths
    }
}

extension PropReader {
    /// `table` の `props`。`columns` は 1〜12 の列（文字なら見出しだけの列）、`rows` は値の配列かオブジェクトの行（0〜500）。
    func table() -> JsonUIComponent.Table {
        typealias Table = JsonUIComponent.Table
        let columnsAt = "\(location).columns"
        var columns: [JsonUITableColumn] = []
        var keys: [JsonPath?] = []
        switch props.exactValue(forKey: "columns") {
        case nil, .null?:
            report?(JsonUIIssue(.invalidProp, at: columnsAt, "table needs columns"))
        case let .array(items)?:
            if items.isEmpty || items.count > Table.maxColumns {
                report?(JsonUIIssue(.invalidProp, at: columnsAt, "expected 1 to \(Table.maxColumns) columns"))
            }
            for (i, item) in items.prefix(Table.maxColumns).enumerated() {
                let (column, key) = tableColumn(item, at: "\(columnsAt).\(i)")
                columns.append(column)
                keys.append(key)
            }
        default:
            report?(JsonUIIssue(.invalidProp, at: columnsAt, "expected an array of columns"))
        }
        let (rows, sources): ([[JsonUITableCell]], [JsonUITableRowSource]) = columns.isEmpty ? ([], []) : tableRows(keys: keys)
        return Table(
            columns: columns, rows: rows,
            header: bool("header") ?? true,
            striped: bool("striped") ?? false,
            gridLines: choice("gridLines", JsonUITableGridLines.allCases) ?? .rows,
            headerBackground: color("headerBackground") ?? Table.defaultHeaderBackground,
            stripeColor: color("stripeColor") ?? Table.defaultStripeColor,
            dividerColor: color("dividerColor"),
            cellPadding: padding("cellPadding") ?? Table.defaultCellPadding,
            headerColor: color("headerColor"),
            rowHeader: bool("rowHeader") ?? false,
            frozenColumns: frozenColumns(count: columns.count),
            frozenBackground: color("frozenBackground"),
            rowSources: sources,
            bind: optionalBind()
        )
    }

    /// `frozenColumns`（0〜11 の整数）。列の数以上なら報告して、列の数 − 1 に抑える（全部止めるとスクロールする列が無い）。
    private func frozenColumns(count: Int) -> Int {
        let cap = JsonUIComponent.Table.maxColumns - 1
        guard let n = number("frozenColumns", "an integer from 0 to \(cap)", { $0 >= 0 && $0 <= Double(cap) && $0 == $0.rounded() })
        else { return 0 }
        let frozen = Int(n)
        if count > 0, frozen >= count {
            report?(JsonUIIssue(.invalidProp, at: "\(location).frozenColumns", "expected fewer than the \(count) columns"))
            return count - 1
        }
        return frozen
    }

    /// 列 1 つ。文字（数・bool も）なら見出しだけ。オブジェクトなら `title`・`align`・`width`・`key`・`color`・`background`・`fontWeight`。ほかは報告して見出しの無い列
    /// （位置で引く行がずれないように、列は残す）。
    private func tableColumn(_ value: JsonValue, at: String) -> (JsonUITableColumn, JsonPath?) {
        switch value {
        case .string, .number, .bool:
            return (JsonUITableColumn(title: JsonUITemplate.embed(value)), nil)
        case let .object(fields):
            reportUnknownKeys(
                fields, at: at, known: ["title", "align", "width", "key", "color", "background", "fontWeight", "sortable"], "unknown column key"
            )
            var reader = PropReader(props: fields, location: at, theme: theme, report: report)
            reader.code = code
            let width = reader.read("width", Self.lengthOrTokenExpected, reader.lengthOrToken)
            let key = reader.read("key", "a dot-separated path such as \"size\"") { $0.stringValue.flatMap { JsonPath(parsing: $0) } }
            return (JsonUITableColumn(
                title: reader.text("title"), align: reader.choice("align", JsonUIAlignment.allCases) ?? .start, width: width,
                color: reader.color("color"), background: reader.color("background"), fontWeight: JsonUITextStyle.fontWeight(reader),
                sortable: reader.bool("sortable") ?? false
            ), key)
        default:
            report?(JsonUIIssue(.invalidProp, at: at, "expected a column title or {title, align, width, key, color, background, fontWeight, sortable}"))
            return (JsonUITableColumn(title: ""), nil)
        }
    }

    /// 行。配列の行は位置でセルを引き（列より多いセルは報告して捨てる）、オブジェクトの行は列の `key` のパスで引く
    /// （`key` の無い列・パスに値の無いセルは空）。ほかの行は報告して描かない。セルがオブジェクトなら見た目付きのセル
    /// （``tableCell(_:at:)``）。描く行ごとに、JSON に書いた行と番号も返す（`onRowTap`）。
    private func tableRows(keys: [JsonPath?]) -> ([[JsonUITableCell]], [JsonUITableRowSource]) {
        typealias Table = JsonUIComponent.Table
        let rowsAt = "\(location).rows"
        guard var items = read("rows", "an array", { $0.arrayValue }) else { return ([], []) }
        if items.count > Table.maxRows {
            report?(JsonUIIssue(.invalidProp, at: rowsAt, "only the first \(Table.maxRows) rows are shown"))
            items = Array(items.prefix(Table.maxRows))
        }
        func cell(_ value: JsonValue?, at: String) -> JsonUITableCell {
            switch value {
            case nil, .null?: return ""
            case .array?:
                report?(JsonUIIssue(.invalidProp, at: at, "expected a string, number, bool or {text, icon, …}"))
                return ""
            case let .object(fields)?: return tableCell(fields, at: at)
            case let value?: return JsonUITableCell(text: JsonUITemplate.embed(value))
            }
        }
        var rows: [[JsonUITableCell]] = []
        var sources: [JsonUITableRowSource] = []
        rows.reserveCapacity(items.count)
        sources.reserveCapacity(items.count)
        for (i, item) in items.enumerated() {
            let at = "\(rowsAt).\(i)"
            switch item {
            case let .array(cells):
                if cells.count > keys.count {
                    report?(JsonUIIssue(.invalidProp, at: at, "expected at most \(keys.count) cells"))
                }
                rows.append((0..<keys.count).map { j in cell(j < cells.count ? cells[j] : nil, at: "\(at).\(j)") })
                sources.append(JsonUITableRowSource(
                    item: item, index: i, values: (0..<keys.count).map { j in j < cells.count ? cells[j] : .null }
                ))
            case .object:
                rows.append(keys.map { key in
                    guard let key else { return "" }
                    return cell(item.value(at: key), at: "\(at).\(key.description)")
                })
                sources.append(JsonUITableRowSource(
                    item: item, index: i, values: keys.map { key in key.flatMap { item.value(at: $0) } ?? .null }
                ))
            default:
                report?(JsonUIIssue(.invalidProp, at: at, "expected an array of cells or an object"))
            }
        }
        return (rows, sources)
    }

    /// 見た目付きのセル `{text, icon, color, background, fontWeight, textDecoration, alt}`。知らないキーは報告して無視する。
    private func tableCell(_ fields: [String: JsonValue], at: String) -> JsonUITableCell {
        reportUnknownKeys(
            fields, at: at, known: ["text", "icon", "color", "background", "fontWeight", "textDecoration", "alt"], "unknown cell key"
        )
        var reader = PropReader(props: fields, location: at, theme: theme, report: report)
        reader.code = code
        let nonEmpty: (JsonValue) -> String? = { $0.stringValue.flatMap { $0.isEmpty ? nil : $0 } }
        return JsonUITableCell(
            text: reader.text("text"), icon: reader.read("icon", "a non-empty string", nonEmpty),
            color: reader.color("color"), background: reader.color("background"), fontWeight: JsonUITextStyle.fontWeight(reader),
            textDecoration: reader.textDecoration(), alt: reader.read("alt", "a string") { $0.stringValue }.flatMap { $0.isEmpty ? nil : $0 }
        )
    }
}
