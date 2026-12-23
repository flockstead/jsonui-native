extension JsonUIComponent {
    /// 横にめくる、1 項目 = 1 ページの並び（14.3 節）。項目が無いときはスロット `empty` を描く。
    /// 今のページは `bind` の Store の値で、めくって止まったら番号（0 から）を書いてから `onChange` を実行する。
    public struct Pager: Sendable, Hashable {
        /// `indicatorColor` の既定（`#C8C8C8`）。
        public static let defaultIndicatorColor = JsonUIColor(red: 0xC8, green: 0xC8, blue: 0xC8)
        /// `indicatorActiveColor` の既定（`#5F6368`）。
        public static let defaultIndicatorActiveColor = JsonUIColor(red: 0x5F, green: 0x63, blue: 0x68)

        /// 描く項目（1 項目が 1 ページ）。
        public var entries: [JsonUIListEntry]
        /// 今のページを読み書きする Store のパス（`state.` から始まる）。`nil` ならレンダラの中だけで持つ。
        public var bind: JsonPath?
        /// ページの印（点）を出すか。ページが 2 つ以上のときだけ出す。
        public var showsIndicator: Bool
        /// 今でないページの点の色。
        public var indicatorColor: JsonUIColor
        /// 今のページの点の色。
        public var indicatorActiveColor: JsonUIColor

        public init(
            entries: [JsonUIListEntry] = [],
            bind: JsonPath? = nil,
            showsIndicator: Bool = true,
            indicatorColor: JsonUIColor = Pager.defaultIndicatorColor,
            indicatorActiveColor: JsonUIColor = Pager.defaultIndicatorActiveColor
        ) {
            self.entries = entries
            self.bind = bind
            self.showsIndicator = showsIndicator
            self.indicatorColor = indicatorColor
            self.indicatorActiveColor = indicatorActiveColor
        }

        /// `bind` の値と項目の数 `count` から、出すページ（0 から）を決めます。`null` と項目が無いときは 0。
        /// 整数は 0〜`count`-1 に収める（報告しない。項目が減ったときのため）。整数でない値は `invalidProp` を
        /// `location`（`<ノード>.props.bind`）に報告して 0。
        public static func page(of value: JsonValue, count: Int, location: String, report: JsonUIIssueReporter?) -> Int {
            switch value {
            case let .number(n) where n.isFinite && n.rounded(.towardZero) == n:
                guard count > 0 else { return 0 }
                return Int(min(max(n, 0), Double(count - 1)))
            case .null:
                return 0
            default:
                report?(JsonUIIssue(.invalidProp, at: location, "a pager page is an integer"))
                return 0
            }
        }

        /// めくって止まったページ `settled` を書くか決めます（14.3 節）。書くならその番号、書かないなら `nil`（Store も `onChange` も動かさない）。
        /// `bound` が偽（`bind` が無い）なら書かない。今の Store の値 `value` から `page(of:count:location:report:)` で決めたページと
        /// 同じなら書かない（範囲外の値は収めたページと比べるので、めくらない限り書き戻さない。ここでは報告しない）。
        public static func settle(_ settled: Int, value: JsonValue, count: Int, bound: Bool) -> Int? {
            guard bound, settled != page(of: value, count: count, location: "", report: nil) else { return nil }
            return settled
        }
    }
}

extension PropReader {
    /// 書かなくてもよい `bind`（`pager`）。無い・`null` は報告せずに `nil`、読めないときは報告して `nil`。
    func optionalBind() -> JsonPath? {
        optionalStatePath("bind")
    }

    /// 書かなくてもよい `state` の下のパス（`bind`・`scrollState`）。無い・`null` は報告せずに `nil`、読めないときは報告して `nil`。
    func optionalStatePath(_ key: String) -> JsonPath? {
        read(key, JsonPath.statePathExpectation) { value in
            value.stringValue.flatMap(JsonPath.init(statePath:))
        }
        .map { JsonPath([JsonUIStore.stateScope] + $0.segments) }
    }
}
