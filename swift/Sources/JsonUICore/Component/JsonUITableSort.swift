import Foundation

/// 表の並べ替えの状態（`bind` の先に書く `{column, descending}`。仕様 13 節「表」の並べ替え）。決め方は共有の表
/// `schema/samples/table/sort.json`（Kotlin の `JsonUITableSort` と同じ）。
public struct JsonUITableSort: Sendable, Hashable {
    /// 並べ替える列の番号（0 から。`sortable` の列）。
    public var column: Int
    /// 大きい順（降順）か。`false` なら小さい順（昇順）。
    public var descending: Bool

    public init(column: Int, descending: Bool = false) {
        self.column = column
        self.descending = descending
    }

    /// `bind` の先の値を読む。`null`（まだ並べ替えていない）は `nil` で報告しない。`{column, descending}` で、`column` が
    /// `sortable` の列の番号（整数）、`descending` が bool（無ければ `false`）なら並べ替える。ほかは `nil` と報告の文。
    public static func read(_ value: JsonValue, columns: [JsonUITableColumn]) -> (sort: JsonUITableSort?, problem: String?) {
        let expected = "expected {column, descending} where column is the index of a sortable column"
        switch value {
        case .null:
            return (nil, nil)
        case let .object(fields):
            guard case let .number(n)? = fields["column"], n.isFinite, n == n.rounded(), n >= 0, n < Double(columns.count),
                  columns[Int(n)].sortable
            else { return (nil, expected) }
            switch fields["descending"] {
            case nil, .null?: return (JsonUITableSort(column: Int(n)), nil)
            case let .bool(descending)?: return (JsonUITableSort(column: Int(n), descending: descending), nil)
            default: return (nil, expected)
            }
        default:
            return (nil, expected)
        }
    }

    /// 見出しの `column` を押したあとに `bind` に書く値。同じ列なら向きを裏返し、ほかの列（並べ替えていないときを含む）なら小さい順。
    public static func next(after current: JsonUITableSort?, tapping column: Int) -> JsonValue {
        let descending = current?.column == column ? !(current?.descending ?? true) : false
        return ["column": .number(Double(column)), "descending": .bool(descending)]
    }

    /// 並べ替えた行の順（元の位置の並び）。`values` は行ごとの並べ替える列の値（JSON に書いたまま）。
    ///
    /// 比べ方: 数は数として、文字と bool は文字（bool は `"true"`・`"false"`）として、Unicode のコードポイントの並びで比べる
    /// （正規化・大文字小文字・言語の並びは使わない。両 OS で同じ）。数は文字より前。セルのオブジェクトは `text` で比べる。
    /// 空（`null`・無い・空の文字・配列）は向きによらず最後。同じ値は元の順のまま（安定）。降順は空でない値の順を逆にする。
    public static func order(_ values: [JsonValue?], descending: Bool) -> [Int] {
        let keys = values.map(SortKey.init)
        return values.indices.sorted { a, b in
            switch (keys[a], keys[b]) {
            case (.empty, .empty): return a < b
            case (.empty, _): return false
            case (_, .empty): return true
            case let (x, y):
                if x == y { return a < b }
                return descending ? y < x : x < y
            }
        }
    }

    /// 並べ替えのキー。数は文字より前。文字はコードポイントの並び。
    private enum SortKey: Equatable, Comparable {
        case number(Double)
        case text([UInt32])
        case empty

        init(_ value: JsonValue?) {
            switch value {
            case let .number(n)?: self = .number(n)
            case let .string(s)?: self = s.isEmpty ? .empty : .text(s.unicodeScalars.map(\.value))
            case let .bool(b)?: self = .text(Array((b ? "true" : "false").unicodeScalars.map(\.value)))
            case let .object(fields)?: self = SortKey(fields["text"])
            default: self = .empty
            }
        }

        static func < (lhs: SortKey, rhs: SortKey) -> Bool {
            switch (lhs, rhs) {
            case let (.number(a), .number(b)): return a < b
            case (.number, _): return true
            case (_, .number): return false
            case let (.text(a), .text(b)): return a.lexicographicallyPrecedes(b)
            default: return false
            }
        }
    }
}

extension JsonUIComponent.Table {
    /// `sort` の順に並べ替えた表（`rows` と `rowSources` を一緒に入れ替える。`onRowTap` の `index` は書いた位置のまま）。
    /// `nil`・出どころの数が行と合わない表はそのまま。
    public func sorted(by sort: JsonUITableSort?) -> JsonUIComponent.Table {
        guard let sort, rowSources.count == rows.count, columns.indices.contains(sort.column) else { return self }
        let order = JsonUITableSort.order(
            rowSources.map { $0.values.indices.contains(sort.column) ? $0.values[sort.column] : nil }, descending: sort.descending
        )
        var out = self
        out.rows = order.map { rows[$0] }
        out.rowSources = order.map { rowSources[$0] }
        return out
    }
}
