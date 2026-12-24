/// `column` / `row` の中で子の大きさをどう決めるかの判定（仕様 13 節）。両方のレンダラが描く前にこれで決める
/// （Kotlin の `SduiMainAxisSizing.kt` と同じ。表は `schema/samples/layout/sizing.json`、模型は `formal/layout`）。
extension SduiComponent {
    /// `column` / `row`（並べる向き [axis]）の中で、ほかの子を測った残りを分け合うか（主軸の `fill`・`spacer` など）。
    ///
    /// 主軸に固定の大きさがあれば分け合わない。`spacer`・中身のある `list`・`grid`・`pager`・`swipeCards`・`scroll` は分け合い、
    /// 入力系と `divider`・`markdown`・`html`・`marquee`・バーの `progress`・円でない `skeleton` は `row` の中で分け合い、`column` の中では
    /// `height` が `fill` のときに分け合う。`column` の中の `height` の無い `pager` に `aspectRatio` があれば、比で高さが決まるので分け合わない
    /// （14.3 節）。それ以外は主軸の大きさが `fill` のときだけ。交わる向きの `scroll`（`column` の中の横・`row` の中の縦）は主軸が `fill` のときだけ。
    ///
    /// - Parameters:
    ///   - mainUnbounded: 親の主軸の大きさに上限が無い（外側の `scroll` の向き）。`scroll`・`list`・`grid`・`marquee` と、空の並びの
    ///     `empty` による分け合いは、上限が無ければ中身の大きさを取る（Compose が使う。SwiftUI の並べ方は上限の無い向きでは
    ///     分け合う子も中身の大きさで測るので、`false` を渡す）。
    ///   - emptyFills: 項目の無い `list`・`grid`・`pager` で、`empty` の主軸が `fill` か（主軸の大きさが無いときだけ呼ぶ）。
    package func stretches(
        style: SduiStyle, axis: SduiAxis, mainUnbounded: Bool = false, emptyFills: @autoclosure () -> Bool = false
    ) -> Bool {
        let main = axis == .horizontal ? style.width : style.height
        if case .fixed = main { return false }
        if case .pager = self, axis == .vertical, main == nil, style.aspectRatio != nil { return false }
        // emptyFills は empty の props を評価するので、主軸の大きさが無く、空の並びのときだけ呼ぶ。
        var emptyShares: Bool { !mainUnbounded && (main == .fill || (main == nil && emptyFills())) }
        switch self {
        case .spacer: return true
        case let .scroll(scroll): return !mainUnbounded && (scroll.axis == axis || main == .fill)
        case let .list(list): return !mainUnbounded && (!list.entries.isEmpty || emptyShares)
        case let .grid(grid): return !mainUnbounded && (!grid.entries.isEmpty || emptyShares)
        case let .pager(pager): return !pager.entries.isEmpty || emptyShares
        case let .swipeCards(cards): return !cards.entries.isEmpty
        case .marquee: return !mainUnbounded && (axis == .horizontal || main == .fill)
        case .divider, .markdown, .table, .chart, .textField, .toggle, .picker, .datePicker, .calendar, .slider: return axis == .horizontal || main == .fill
        case let .progress(progress): return progress.shape == .bar ? axis == .horizontal || main == .fill : main == .fill
        case let .skeleton(skeleton): return skeleton.shape == .circle ? main == .fill : axis == .horizontal || main == .fill
        default: return main == .fill
        }
    }

    /// `column` の中の横の `scroll`・`row` の中の縦の `scroll` で、主軸の長さ（`row` の中なら `width`）が無いか。
    /// そのときは残りを分け合わず、中身の大きさを取る（仕様 13 節）。
    package func hugsCrossAxis(style: SduiStyle, axis: SduiAxis) -> Bool {
        guard case let .scroll(scroll) = self, scroll.axis != axis else { return false }
        return (axis == .horizontal ? style.width : style.height) == nil
    }

    /// 交わる向きの長さの決まっていない `column` / `row`（並べる向き [axis]）の中で、交わる向き（`row` の中なら高さ）を
    /// ほかの子に合わせるか（仕様 13 節の「交わる向きをほかの子に合わせる子」）。交わる向きの長さが親に従うもの（項目のある
    /// `list`・`grid`・`pager`・`swipeCards`、`scroll`、交わる向きが `fill` の子）で、交わる向きの固定の長さ・上限（`maxHeight` / `maxWidth`）と `aspectRatio` の無いもの。
    /// 親がそういう並べ方かは呼ぶ側が確かめる。
    package func followsCrossAxis(style: SduiStyle, axis: SduiAxis) -> Bool {
        guard style.aspectRatio == nil else { return false }
        // 上限があれば、ほかの子に合わせず、上限までの自分の大きさを取る（仕様 12 節）。
        guard (axis == .horizontal ? style.maxHeight : style.maxWidth) == nil else { return false }
        let cross = axis == .horizontal ? style.height : style.width
        if cross == .fill { return true }
        // 固定の長さ（と今後増えうる指定）があれば、それを取る。
        guard cross == nil else { return false }
        switch self {
        case let .list(list): return !list.entries.isEmpty
        case let .grid(grid): return !grid.entries.isEmpty
        case let .pager(pager): return !pager.entries.isEmpty
        case let .swipeCards(cards): return !cards.entries.isEmpty
        case .scroll: return true
        default: return false
        }
    }
}
