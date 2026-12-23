extension JsonUIComponent {
    /// 画面の中に重ねるパネル（横から出る引き出し・下から出るシート。13 節）。子はパネルの中身で、`column` と同じに縦に並べる。
    /// 開いているかは `bind` の Store の値（bool）で決め、置いた場所では場所を取らない。利用者が閉じたら（幕を押す・払う・
    /// 戻る操作）`false` を書いてから `onDismiss` を実行する。
    public struct Panel: Sendable, Hashable {
        /// 引き出しの幅の上限（pt / dp）。窓が狭ければ、窓の幅から ``drawerMargin`` を引いた幅にする。
        public static let drawerMaxWidth: Double = 320
        /// 引き出しの外に残す、幕の見える幅（pt / dp）。
        public static let drawerMargin: Double = 56

        /// 開いているかを読み書きする Store のパス（`state.` から始まる）。`nil` なら開かない。
        public var bind: JsonPath?
        /// 出てくる辺。
        public var edge: JsonUIPanelEdge

        public init(bind: JsonPath? = nil, edge: JsonUIPanelEdge = .bottom) {
            self.bind = bind
            self.edge = edge
        }

        /// `bind` の値から、開いているかを決めます（`toggle` と同じ読み方）。`null` は閉じている。bool 以外は `invalidProp` を
        /// `location`（`<ノード>.props.bind`）に報告して閉じている。
        public static func isOpen(of value: JsonValue, location: String, report: JsonUIIssueReporter?) -> Bool {
            switch value {
            case let .bool(b): return b
            case .null: return false
            default:
                report?(JsonUIIssue(.invalidProp, at: location, "a panel opens with a bool"))
                return false
            }
        }

        /// 利用者が閉じたとき（幕を押す・払う・戻る操作）に、`false` を書いて `onDismiss` を実行するか決めます。
        /// `bind` があり、今の Store の値 `value` が `true` のときだけ（ほかのアクションがもう閉じていれば、二重に閉じない）。
        public static func dismisses(value: JsonValue, bound: Bool) -> Bool {
            bound && value == .bool(true)
        }

        /// 引き出しの幅（pt / dp）。``drawerMaxWidth`` と、窓の幅 `windowWidth` から ``drawerMargin`` を引いた幅の小さい方
        /// （0 より小さくしない。数でなければ 0）。
        public static func drawerWidth(windowWidth: Double) -> Double {
            guard windowWidth.isFinite else { return 0 }
            return max(0, min(drawerMaxWidth, windowWidth - drawerMargin))
        }
    }
}

/// パネルが出てくる辺。左右は書字方向に従う（`start` は書き始め側）。
public enum JsonUIPanelEdge: String, Sendable, Hashable, CaseIterable {
    /// 下から出るシート（既定）。
    case bottom
    /// 書き始め側から出る引き出し。
    case start
    /// 書き終わり側から出る引き出し。
    case end
}
