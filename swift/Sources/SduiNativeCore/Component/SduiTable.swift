import Foundation

extension SduiComponent {
    /// 行と列のある表（仕様 13 節の `table`）。セルは文字（とアイコン・セルごとの見た目）。列の幅は ``SduiTableLayout/columnWidths(natural:fixed:available:)`` で決める。
    /// Kotlin の `SduiComponent.Table` と同じ読み方。
    public struct Table: Sendable, Hashable {
        /// 列の数の上限。
        public static let maxColumns = 12
        /// 行の数の上限（見出しを除く）。表は全部の行を描く（遅延描画しない）ので、長い並びは `list` を使う。
        public static let maxRows = 500
        /// 見出しの行の塗りの既定（`markdown` のコードの後ろと同じ薄い灰色）。
        public static let defaultHeaderBackground = SduiColor(red: 0x76, green: 0x76, blue: 0x80, alpha: 0x1F)
        /// 縞の行の塗りの既定（見出しより薄い灰色）。
        public static let defaultStripeColor = SduiColor(red: 0x76, green: 0x76, blue: 0x80, alpha: 0x0F)
        /// セルの内側の余白の既定（横 12・縦 8）。
        public static let defaultCellPadding = SduiEdgeInsets(top: 8, start: 12, bottom: 8, end: 12)

        /// 列（1〜``maxColumns``）。
        public var columns: [SduiTableColumn]
        /// 行ごとのセル。どの行も列と同じ数。
        public var rows: [[SduiTableCell]]
        /// 見出しの行を出すか。
        public var header: Bool
        /// 1 行おきに塗るか（見出しの次の行から数えて 2 行目・4 行目…を塗る）。
        public var striped: Bool
        /// 区切りの線の引き方。
        public var gridLines: SduiTableGridLines
        /// 見出しの行の塗り。
        public var headerBackground: SduiColor
        /// 縞の行の塗り。
        public var stripeColor: SduiColor
        /// 区切りの線の色。`nil` ならプラットフォームの既定（`divider` と同じ）。
        public var dividerColor: SduiColor?
        /// セルの内側の余白。
        public var cellPadding: SduiEdgeInsets
        /// 見出しの行の文字の色。`nil` なら列の `color`、それも無ければノードの文字の色。
        public var headerColor: SduiColor?
        /// 1 列目を見出しの列にするか（データの行の 1 列目を semibold にし、行の見出しとして読み上げる）。
        public var rowHeader: Bool
        /// 横に収まらないとき、表が自分で横にスクロールし、書き始め側のこの数の列を止めておく（0 なら止めずに、今までどおり列を縮める）。
        /// 列の数より少ない（読むときに抑える）。
        public var frozenColumns: Int
        /// 止めた列の下に敷く地（スクロールした列が透けないように）。`nil` ならプラットフォームの画面の地の色。
        public var frozenBackground: SduiColor?
        /// ``rows`` の行ごとの、JSON に書いた行と `rows` の中の番号（`onRowTap` の `item`・`index`。読めない行を飛ばすので番号は
        /// ``rows`` の位置と違うことがある）。足りない行は押しても何もしない。
        public var rowSources: [SduiTableRowSource]
        /// 並べ替えの状態 `{column, descending}` を読み書きする `state` の下のパス（``SduiTableSort``）。`nil` なら並べ替えない。
        public var bind: JsonPath?

        public init(
            columns: [SduiTableColumn], rows: [[SduiTableCell]] = [], header: Bool = true, striped: Bool = false,
            gridLines: SduiTableGridLines = .rows, headerBackground: SduiColor = Table.defaultHeaderBackground,
            stripeColor: SduiColor = Table.defaultStripeColor, dividerColor: SduiColor? = nil,
            cellPadding: SduiEdgeInsets = Table.defaultCellPadding, headerColor: SduiColor? = nil, rowHeader: Bool = false,
            frozenColumns: Int = 0, frozenBackground: SduiColor? = nil, rowSources: [SduiTableRowSource] = [],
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
        public func lines() -> [[SduiTableCellAppearance]] {
            var out: [[SduiTableCellAppearance]] = []
            out.reserveCapacity(rows.count + (header ? 1 : 0))
            if header {
                out.append(columns.map { column in
                    SduiTableCellAppearance(
                        text: column.title, fills: [headerBackground] + (column.background.map { [$0] } ?? []),
                        color: headerColor ?? column.color, fontWeight: 600, header: true
                    )
                })
            }
            for (i, row) in rows.enumerated() {
                let rowFill: [SduiColor] = striped && i % 2 == 1 ? [stripeColor] : []
                out.append(columns.indices.map { c in
                    let column = columns[c]
                    let cell = c < row.count ? row[c] : SduiTableCell(text: "")
                    let heading = rowHeader && c == 0
                    return SduiTableCellAppearance(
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
public struct SduiTableCell: Sendable, Hashable, ExpressibleByStringLiteral {
    /// 文字（`text` と同じ読み方で文字にしたもの）。
    public var text: String
    /// 文字の前に置くアイコンの名前（`icon` と同じ名前）。`nil` なら置かない。
    public var icon: String?
    /// 文字とアイコンの色。`nil` なら列の `color`、それも無ければノードの文字の色。
    public var color: SduiColor?
    /// セルの塗り（行・列の塗りの上に重ねる）。
    public var background: SduiColor?
    /// 文字の太さ（100〜900）。`nil` なら列の `fontWeight`、それも無ければノードの太さ。
    public var fontWeight: Int?
    /// 文字の線（値下げ前の価格の取り消し線など）。
    public var textDecoration: SduiTextDecoration?
    /// 読み上げの文（✓ のアイコンだけのセルを「あり」と読ませるなど）。`nil` なら文字を読む。
    public var alt: String?

    public init(
        text: String, icon: String? = nil, color: SduiColor? = nil, background: SduiColor? = nil, fontWeight: Int? = nil,
        textDecoration: SduiTextDecoration? = nil, alt: String? = nil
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

/// 表の 1 つのセルを描くための見た目（``SduiComponent/Table/lines()`` が決める）。
public struct SduiTableCellAppearance: Sendable, Hashable {
    /// セルのアイコンの大きさの、セルの文字の大きさに対する比。
    public static let iconScale: Double = 1.2
    /// アイコンと文字の間（pt / dp）。
    public static let iconSpacing: Double = 4
    /// 途中で折り返さないように幅を守る語の長さの上限（コードポイントの数。``keepsOneLine``）。
    public static let maxWordLength = 12

    /// 文字。
    public var text: String
    /// 文字の前のアイコンの名前。
    public var icon: String?
    /// 下から順に重ねる塗り（行・列・セル）。
    public var fills: [SduiColor]
    /// 文字とアイコンの色。`nil` ならノードの文字の色。
    public var color: SduiColor?
    /// 文字の太さ。`nil` ならノードの太さ。
    public var fontWeight: Int?
    /// 文字の線。`nil` ならノードの `textDecoration`。
    public var textDecoration: SduiTextDecoration?
    /// 読み上げの文。`nil` なら文字を読む。
    public var alt: String?
    /// 見出しのセル（見出しの行と `rowHeader` の 1 列目）。読み上げで見出しとして読む。
    public var header: Bool

    public init(
        text: String, icon: String? = nil, fills: [SduiColor] = [], color: SduiColor? = nil, fontWeight: Int? = nil,
        textDecoration: SduiTextDecoration? = nil, alt: String? = nil, header: Bool = false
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

    /// 途中で折り返すと読みにくいセルか（表の列を、このセルの幅より狭くしないようにする。``SduiTableLayout/columnWidths(natural:words:fixed:available:)``）。
    /// 数・サイズ・価格のような短い 1 つの語（コードポイント ``maxWordLength`` 個まで。空白・日本語・絵文字・途中の `-`・`/`・`?`・`&` を
    /// 含まない）と、文字の無いセル（アイコンだけ）。折り返せる所はどれも語の切れ目として読めるので、含むセルは長い文と同じに縮める。
    /// 長い語（メールアドレス・ID など）は、守ると隣の文の列が潰れるので数えない。表は `schema/samples/table/words.json`。
    public var keepsOneLine: Bool {
        let scalars = text.unicodeScalars
        guard scalars.count <= Self.maxWordLength else { return false }
        return scalars.enumerated().allSatisfy { index, scalar in
            switch scalar.value {
            case 0x2D: index == 0 // 負の数・割引（-10%）の頭
            case 0x26, 0x2F, 0x3F, 0xAD: false // & / ? とソフトハイフン
            case 0x21...0x7E, 0xA0...0x52F, 0x2011, 0x2019, 0x20A0...0x20CF, 0x2212: true // 欧文・キリル文字・結合文字、折り返さない -、’、通貨、−
            default: false
            }
        }
    }
}

/// 表の列。
public struct SduiTableColumn: Sendable, Hashable {
    /// 見出しの文字。
    public var title: String
    /// セルの文字の横の揃え（`start` は書き始め側）。見出しも同じに揃える。
    public var align: SduiAlignment
    /// 固定の幅（pt / dp。セルの余白を含む）。`nil` なら中身から決める。
    public var width: Double?
    /// 列の文字の色（見出しは `headerColor` が勝つ。セルの `color` が勝つ）。
    public var color: SduiColor?
    /// 列の塗り（見出しの行を含む。おすすめの列を目立たせるなど）。行の塗りの上、セルの塗りの下に重ねる。
    public var background: SduiColor?
    /// 列のデータのセルの文字の太さ（見出しは 600 のまま。セルの `fontWeight` が勝つ）。
    public var fontWeight: Int?
    /// 見出しを押してこの列で並べ替えられるか（表の `bind` があるときだけ押せる）。
    public var sortable: Bool

    public init(
        title: String, align: SduiAlignment = .start, width: Double? = nil, color: SduiColor? = nil, background: SduiColor? = nil,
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
public enum SduiTableGridLines: String, Sendable, Hashable, CaseIterable {
    /// 行と行の間だけ（既定）。
    case rows
    /// 行と行の間と、列と列の間。
    case all
    /// 引かない。
    case none
}

/// 表のデータの行の出どころ（`onRowTap` の `item`・`index`）。
public struct SduiTableRowSource: Sendable, Hashable {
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
/// （共有の表 `schema/samples/table/columns.json`。Kotlin の `SduiTableLayout` と同じ）。
public enum SduiTableLayout {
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
        for (i, width) in narrowed(autos, naturals: naturals, budget: room) {
            widths[i] = max(width, min(naturals[i], minColumnWidth))
        }
        return widths
    }

    /// 途中で折り返せない語の幅を守る列の幅。``columnWidths(natural:fixed:available:)`` で決めた幅が、その列の語（`words`）より狭くなる
    /// ときは、その列を語の幅まで広げ、足した分だけほかの列を細くする（いちばん大きい文字で「180g」が「180 / g」に割れるのを防ぐ）。
    /// 語の幅が全部は入らなければ、広い語の列から順にあきらめて（下限を 48 に戻して）、入る語だけを守る。
    /// - Parameter words: 列ごとの、途中で折り返せないセル（``SduiTableCellAppearance/keepsOneLine``）を 1 行で描いた幅のうち最も広いもの
    ///   （セルの余白を含む）。無い列は 0。中身の幅より広い値は中身の幅とみなす。
    /// - Returns: 列ごとの幅。Kotlin の `columnWidths(natural, words, fixed, available)` と同じ（表は `schema/samples/table/columns.json`）。
    public static func columnWidths(natural: [Double], words: [Double], fixed: [Double?], available: Double?) -> [Double] {
        var widths = columnWidths(natural: natural, fixed: fixed, available: available)
        guard let available, available.isFinite else { return widths }
        func clean(_ v: Double) -> Double { v.isFinite && v > 0 ? v : 0 }
        let naturals = widths.indices.map { $0 < natural.count ? clean(natural[$0]) : 0 }
        var floors = widths.indices.map { i in min(naturals[i], max(minColumnWidth, i < words.count ? clean(words[i]) : 0)) }
        var rest = widths.indices.filter { $0 >= fixed.count || fixed[$0] == nil }
        guard rest.contains(where: { widths[$0] < floors[$0] }) else { return widths }
        let fixedSum = fixed.reduce(0.0) { $0 + ($1.map(clean) ?? 0) }
        var budget = max(clean(available) - fixedSum, 0)
        // 語の幅が入りきらない間、いちばん広い語の列（同じ幅なら前の列）からあきらめる。1 回ごとに 1 列減るので、列の数で止まる。
        // 許す差は、足す順の誤差だけで「入らない」に落とさないため。
        var kept = rest.filter { floors[$0] > min(naturals[$0], minColumnWidth) }
        while rest.reduce(0.0, { $0 + floors[$1] }) > budget + 1e-6 {
            guard let widest = kept.max(by: { floors[$0] != floors[$1] ? floors[$0] < floors[$1] : $0 > $1 }) else { return widths }
            floors[widest] = min(naturals[widest], minColumnWidth)
            kept.removeAll { $0 == widest }
        }
        // 語の幅に届かない列を語の幅に決め、残りの列で残りの幅を分け直す。1 回ごとに列が減るので、列の数で止まる。
        while !rest.isEmpty {
            let shares = narrowed(rest, naturals: naturals, budget: budget)
            let short = rest.filter { (shares[$0] ?? 0) < floors[$0] }
            for i in rest { widths[i] = shares[i] ?? 0 }
            if short.isEmpty { break }
            for i in short {
                widths[i] = floors[i]
                budget -= floors[i]
            }
            rest.removeAll { short.contains($0) }
        }
        return widths
    }

    /// 列 `columns` を広い列から細くして `budget` に収めた幅（中身の幅の狭い順に見て、残りを等分した幅に収まる列は中身の幅、
    /// 収まらない列はどれも等分の幅）。
    private static func narrowed(_ columns: [Int], naturals: [Double], budget: Double) -> [Int: Double] {
        let order = columns.sorted { naturals[$0] != naturals[$1] ? naturals[$0] < naturals[$1] : $0 < $1 }
        var out: [Int: Double] = [:]
        var left = budget
        for (k, i) in order.enumerated() {
            let cap = left / Double(order.count - k)
            guard naturals[i] <= cap else {
                for j in order[k...] { out[j] = cap }
                break
            }
            out[i] = naturals[i]
            left -= naturals[i]
        }
        return out
    }
}

extension PropReader {
    /// `table` の `props`。`columns` は 1〜12 の列（文字なら見出しだけの列）、`rows` は値の配列かオブジェクトの行（0〜500）。
    func table() -> SduiComponent.Table {
        typealias Table = SduiComponent.Table
        let columnsAt = "\(location).columns"
        var columns: [SduiTableColumn] = []
        var keys: [JsonPath?] = []
        switch props.exactValue(forKey: "columns") {
        case nil, .null?:
            report?(SduiIssue(.invalidProp, at: columnsAt, "table needs columns"))
        case let .array(items)?:
            if items.isEmpty || items.count > Table.maxColumns {
                report?(SduiIssue(.invalidProp, at: columnsAt, "expected 1 to \(Table.maxColumns) columns"))
            }
            for (i, item) in items.prefix(Table.maxColumns).enumerated() {
                let (column, key) = tableColumn(item, at: "\(columnsAt).\(i)")
                columns.append(column)
                keys.append(key)
            }
        default:
            report?(SduiIssue(.invalidProp, at: columnsAt, "expected an array of columns"))
        }
        let (rows, sources): ([[SduiTableCell]], [SduiTableRowSource]) = columns.isEmpty ? ([], []) : tableRows(keys: keys)
        return Table(
            columns: columns, rows: rows,
            header: bool("header") ?? true,
            striped: bool("striped") ?? false,
            gridLines: choice("gridLines", SduiTableGridLines.allCases) ?? .rows,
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
        let cap = SduiComponent.Table.maxColumns - 1
        guard let n = number("frozenColumns", "an integer from 0 to \(cap)", { $0 >= 0 && $0 <= Double(cap) && $0 == $0.rounded() })
        else { return 0 }
        let frozen = Int(n)
        if count > 0, frozen >= count {
            report?(SduiIssue(.invalidProp, at: "\(location).frozenColumns", "expected fewer than the \(count) columns"))
            return count - 1
        }
        return frozen
    }

    /// 列 1 つ。文字（数・bool も）なら見出しだけ。オブジェクトなら `title`・`align`・`width`・`key`・`color`・`background`・`fontWeight`。ほかは報告して見出しの無い列
    /// （位置で引く行がずれないように、列は残す）。
    private func tableColumn(_ value: JsonValue, at: String) -> (SduiTableColumn, JsonPath?) {
        switch value {
        case .string, .number, .bool:
            return (SduiTableColumn(title: SduiTemplate.embed(value)), nil)
        case let .object(fields):
            reportUnknownKeys(
                fields, at: at, known: ["title", "align", "width", "key", "color", "background", "fontWeight", "sortable"], "unknown column key"
            )
            var reader = PropReader(props: fields, location: at, theme: theme, report: report)
            reader.code = code
            let width = reader.read("width", Self.lengthOrTokenExpected, reader.lengthOrToken)
            let key = reader.read("key", "a dot-separated path such as \"size\"") { $0.stringValue.flatMap { JsonPath(parsing: $0) } }
            return (SduiTableColumn(
                title: reader.text("title"), align: reader.choice("align", SduiAlignment.allCases) ?? .start, width: width,
                color: reader.color("color"), background: reader.color("background"), fontWeight: SduiTextStyle.fontWeight(reader),
                sortable: reader.bool("sortable") ?? false
            ), key)
        default:
            report?(SduiIssue(.invalidProp, at: at, "expected a column title or {title, align, width, key, color, background, fontWeight, sortable}"))
            return (SduiTableColumn(title: ""), nil)
        }
    }

    /// 行。配列の行は位置でセルを引き（列より多いセルは報告して捨てる）、オブジェクトの行は列の `key` のパスで引く
    /// （`key` の無い列・パスに値の無いセルは空）。ほかの行は報告して描かない。セルがオブジェクトなら見た目付きのセル
    /// （``tableCell(_:at:)``）。描く行ごとに、JSON に書いた行と番号も返す（`onRowTap`）。
    private func tableRows(keys: [JsonPath?]) -> ([[SduiTableCell]], [SduiTableRowSource]) {
        typealias Table = SduiComponent.Table
        let rowsAt = "\(location).rows"
        guard var items = read("rows", "an array", { $0.arrayValue }) else { return ([], []) }
        if items.count > Table.maxRows {
            report?(SduiIssue(.invalidProp, at: rowsAt, "only the first \(Table.maxRows) rows are shown"))
            items = Array(items.prefix(Table.maxRows))
        }
        func cell(_ value: JsonValue?, at: String) -> SduiTableCell {
            switch value {
            case nil, .null?: return ""
            case .array?:
                report?(SduiIssue(.invalidProp, at: at, "expected a string, number, bool or {text, icon, …}"))
                return ""
            case let .object(fields)?: return tableCell(fields, at: at)
            case let value?: return SduiTableCell(text: SduiTemplate.embed(value))
            }
        }
        var rows: [[SduiTableCell]] = []
        var sources: [SduiTableRowSource] = []
        rows.reserveCapacity(items.count)
        sources.reserveCapacity(items.count)
        for (i, item) in items.enumerated() {
            let at = "\(rowsAt).\(i)"
            switch item {
            case let .array(cells):
                if cells.count > keys.count {
                    report?(SduiIssue(.invalidProp, at: at, "expected at most \(keys.count) cells"))
                }
                rows.append((0..<keys.count).map { j in cell(j < cells.count ? cells[j] : nil, at: "\(at).\(j)") })
                sources.append(SduiTableRowSource(
                    item: item, index: i, values: (0..<keys.count).map { j in j < cells.count ? cells[j] : .null }
                ))
            case .object:
                rows.append(keys.map { key in
                    guard let key else { return "" }
                    return cell(item.value(at: key), at: "\(at).\(key.description)")
                })
                sources.append(SduiTableRowSource(
                    item: item, index: i, values: keys.map { key in key.flatMap { item.value(at: $0) } ?? .null }
                ))
            default:
                report?(SduiIssue(.invalidProp, at: at, "expected an array of cells or an object"))
            }
        }
        return (rows, sources)
    }

    /// 見た目付きのセル `{text, icon, color, background, fontWeight, textDecoration, alt}`。知らないキーは報告して無視する。
    private func tableCell(_ fields: [String: JsonValue], at: String) -> SduiTableCell {
        reportUnknownKeys(
            fields, at: at, known: ["text", "icon", "color", "background", "fontWeight", "textDecoration", "alt"], "unknown cell key"
        )
        var reader = PropReader(props: fields, location: at, theme: theme, report: report)
        reader.code = code
        let nonEmpty: (JsonValue) -> String? = { $0.stringValue.flatMap { $0.isEmpty ? nil : $0 } }
        return SduiTableCell(
            text: reader.text("text"), icon: reader.read("icon", "a non-empty string", nonEmpty),
            color: reader.color("color"), background: reader.color("background"), fontWeight: SduiTextStyle.fontWeight(reader),
            textDecoration: reader.textDecoration(), alt: reader.read("alt", "a string") { $0.stringValue }.flatMap { $0.isEmpty ? nil : $0 }
        )
    }
}
