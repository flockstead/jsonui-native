#if canImport(SwiftUI)
import SduiNativeCore
import SwiftUI

/// 縦の `list` の行の並べ替え（仕様 14.1 節の `reorder`）。``SduiNodeView`` が作り、``SduiCollectionView`` が指の動きにつなぐ。
@MainActor
struct SduiReorder {
    let rule: SduiListReorder
    /// 描いている項目と `bind` が同じ並びか（違えば報告して偽。行をつかませない）。
    let ready: () -> Bool
    /// `from` 番を `to` 番へ動かした配列を書いて `onReorder` を実行する。書けたか。
    let commit: (_ from: Int, _ to: Int) -> Bool
}

/// 動かしている行。並びは離すまで元のままにし、間の行をずらして描く（どの行が消えて作り直されても、並びの枠が動かない）。
/// SwiftUI に触らない純粋な型（テストで直に確かめる）。
struct SduiReorderMove: Equatable {
    /// つかんだ行の番号（元の並び）。
    var from: Int
    /// 今離すと置く番号。
    var to: Int
    /// つかんだ行の枠（元の並び。並びの中身の座標）。
    var start: Double
    var height: Double
    /// 行どうしの間隔。
    var spacing: Double

    /// `index` 番（元の並び）の行をずらす量。
    func shift(of index: Int) -> Double {
        if index > from, index <= to { return -(height + spacing) }
        if index < from, index >= to { return height + spacing }
        return 0
    }

    /// 今の並び（間の行をずらした後）の枠。`frames` は元の並びの番号ごとの枠。
    func rows(_ frames: [Int: ClosedRange<Double>]) -> [SduiListReorder.Row] {
        frames.compactMap { index, frame in
            guard index != from else { return nil }
            let shift = shift(of: index)
            let now = shift < 0 ? index - 1 : shift > 0 ? index + 1 : index
            return SduiListReorder.Row(index: now, start: frame.lowerBound + shift, end: frame.upperBound + shift)
        }
    }

    /// 置く所の上端。`to` の行の枠が分からなければ、つかんだ所。
    func destination(_ frames: [Int: ClosedRange<Double>]) -> Double {
        guard to != from, let frame = frames[to] else { return start }
        return to > from ? frame.upperBound - height : frame.lowerBound
    }
}

/// 並べ替えの状態。並びごとに 1 つ持つ。置く番号が変わったときだけ描き直す（指の 1 コマごとの動きは UIKit の側で描く）。
@MainActor
final class SduiReorderBox: ObservableObject {
    /// 動かしている行（離した後、置いた所へ動き終わるまでを含む）。
    @Published private(set) var move: SduiReorderMove?
    /// 離して書いたか（書いた後は、新しい並びの ``SduiReorderMove/to`` 番を隠す）。
    private(set) var written = false
    /// つかんだときの項目。
    private var base: [SduiListEntry] = []
    /// 描いている行の枠（並びの中身の座標。項目の ID ごと）。見える範囲から外れて消えた行は忘れる（古い枠が今の行に重ならないように）。
    var measured: [SduiListEntry.ID: ClosedRange<Double>] = [:]
    /// 自分の並べ替えで届くはずの並び。前に項目が入ったのと見分け、見ている項目の位置へ戻さない（``SduiKeepPositionModifier``）。
    private(set) var arriving: [SduiListEntry.ID]?
    let space = UUID()

    // 今の描画の値（``SduiReorderContent`` が入れる）。
    var entries: [SduiListEntry] = []
    var spacing: Double = 0
    var reorder: SduiReorder?

    /// 今の描画の値を受け取る。
    func show(_ entries: [SduiListEntry], reorder: SduiReorder, spacing: Double) {
        self.entries = entries
        self.reorder = reorder
        self.spacing = spacing
    }

    /// 描いている行の枠（今の並びの番号ごと）。
    var frames: [Int: ClosedRange<Double>] {
        Dictionary(entries.compactMap { entry in measured[entry.id].map { (entry.index, $0) } }) { first, _ in first }
    }

    /// `y`（並びの中身の座標）にある行の番号と枠。
    func row(at y: Double) -> (index: Int, frame: ClosedRange<Double>)? {
        entries.lazy.compactMap { entry in self.measured[entry.id].map { (index: entry.index, frame: $0) } }.first { $0.frame.contains(y) }
    }

    /// `from` 番を `to` 番へ動かした配列を書く。書けたか。
    func commit(_ from: Int, _ to: Int) -> Bool {
        var ids = entries.map(\.id)
        if ids.indices.contains(from), ids.indices.contains(to) { ids.insert(ids.remove(at: from), at: to) }
        arriving = ids
        guard reorder?.commit(from, to) == true else {
            arriving = nil
            return false
        }
        return true
    }

    /// 並びが `ids` に替わった。自分の並べ替えで替わったか。
    func arrived(_ ids: [SduiListEntry.ID]) -> Bool {
        defer { arriving = nil }
        return arriving == ids
    }

    /// `entries` を描くときに使う ``move``。並びが替わった（書いた値が届いた・ほかから替わった）ら `nil`＝ずらさない。
    func move(for entries: [SduiListEntry]) -> SduiReorderMove? {
        move != nil && entries == base ? move : nil
    }

    /// `entries` を描くときに隠す行の番号（指に付けて描いている間）。
    func hidden(in entries: [SduiListEntry]) -> Int? {
        guard let move else { return nil }
        if entries == base { return move.from }
        return written ? move.to : nil
    }

    /// `y`（並びの中身の座標）にある行をつかむ。行の上でなければ `nil`。
    func pickUp(at y: Double) -> SduiReorderMove? {
        guard let (index, frame) = row(at: y) else { return nil }
        base = entries
        written = false
        let move = SduiReorderMove(
            from: index, to: index, start: frame.lowerBound, height: frame.upperBound - frame.lowerBound, spacing: spacing
        )
        self.move = move
        return move
    }

    /// 動かしている行の上端が `top` になった。`visible` は見えている範囲（どちらも並びの中身の座標）。
    func drag(top: Double, visible: ClosedRange<Double>) {
        guard var next = move, entries == base else { return }
        let near = frames.filter { $0.value.overlaps(visible) }
        next.to = SduiListReorder.target(of: next.to, start: top, end: top + next.height, rows: next.rows(near))
        guard next.to != move?.to else { return }
        withAnimation(.easeInOut(duration: 0.2)) { move = next }
    }

    /// 離す。書けたか。書かなければ、ずらした行を戻す。
    func drop() -> Bool {
        guard let move, entries == base else { return false }
        // 書いた値が届いて描き直すより前に、隠す行を決めておく。
        written = move.to != move.from
        if written, commit(move.from, move.to) { return true }
        written = false
        back()
        return false
    }

    /// ずらした行を元に戻す（つかんだ行は隠したまま）。
    func back() {
        guard var next = move, next.to != next.from else { return }
        next.to = next.from
        withAnimation(.easeInOut(duration: 0.2)) { move = next }
    }

    /// 終わり。隠した行を出す。
    func end() {
        written = false
        base = []
        if move != nil { move = nil }
    }
}

/// 並べ替えられる行 1 つ。枠を測り、動かしている間はずらす・隠す。読み上げでは「上へ」「下へ」を行の操作の一覧に出す。
struct SduiReorderRow: ViewModifier {
    /// `nil` なら何もしない。
    let box: SduiReorderBox?
    let reorder: SduiReorder?
    let id: SduiListEntry.ID
    let index: Int
    let count: Int
    let shift: Double
    let hidden: Bool
    /// 行が払える（もう 1 つの要素にまとまっている）か。
    let grouped: Bool
    @State private var last = SduiLastMeasured<ClosedRange<Double>>()

    func body(content: Content) -> some View {
        if let box, let rule = reorder?.rule {
            content
                .opacity(hidden ? 0 : 1)
                .offset(y: shift)
                .onGeometryChange(for: CGRect.self) { $0.frame(in: .named(box.space)) } action: { frame in
                    let top = Double(frame.minY), bottom = Double(frame.maxY)
                    // 数でない枠では範囲を作れない。
                    last.value = top <= bottom ? top ... bottom : nil
                    box.measured[id] = last.value
                }
                // 消えたら忘れる。同じ枠で出直したときは onGeometryChange が呼ばないので、最後の枠を送り直す。
                .onAppear { if let frame = last.value { box.measured[id] = frame } }
                .onDisappear { box.measured[id] = nil }
                .modifier(SduiReorderAccessibility(box: box, rule: rule, index: index, count: count, grouped: grouped))
        } else {
            content
        }
    }
}

/// 読み上げの「上へ」「下へ」（長押しして動かす代わり）。
private struct SduiReorderAccessibility: ViewModifier {
    let box: SduiReorderBox
    let rule: SduiListReorder
    let index: Int
    let count: Int
    let grouped: Bool

    func body(content: Content) -> some View {
        // 払える行と同じく、行を 1 つの要素にまとめて操作を載せる（SduiSwipeRow の SwipeAccessibility）。
        // 端の行だけ操作が少ない。出し分けは操作の中だけにし、行が端へ動いてもビューの形を変えない（変えると行が作り直される）。
        if grouped {
            content.accessibilityActions { actions }
        } else {
            content.environment(\.sduiAccessibilityGrouped, true).environment(\.sduiAccessibilityCombined, true)
                .accessibilityElement(children: .combine)
                .accessibilityActions { actions }
        }
    }

    @ViewBuilder private var actions: some View {
        if index > 0 { button(rule.moveUpLabel, to: index - 1) }
        if index < count - 1 { button(rule.moveDownLabel, to: index + 1) }
    }

    private func button(_ label: String, to target: Int) -> some View {
        Button {
            if box.reorder?.ready() == true { _ = box.commit(index, target) }
        } label: {
            Text(verbatim: label)
        }
    }
}

/// 並びの中身（`ScrollView` のすぐ中）に付ける。行の枠の座標を決め、長押しして動かす指を受け取る（iOS だけ）。
struct SduiReorderContent: ViewModifier {
    /// `nil` なら何もしない。
    let box: SduiReorderBox?
    let reorder: SduiReorder?
    let entries: [SduiListEntry]
    let spacing: Double

    func body(content: Content) -> some View {
        if let box, let reorder {
            #if os(iOS)
            content
                .coordinateSpace(name: box.space)
                .background(SduiReorderProbe(box: box, reorder: reorder, entries: entries, spacing: spacing))
            #else
            // 指で動かすのは iOS だけ。読み上げの操作は同じように使える（箱は変化を知らせないので、描き直しは起きない）。
            let _ = box.show(entries, reorder: reorder, spacing: spacing)
            content.coordinateSpace(name: box.space)
            #endif
        } else {
            content
        }
    }
}

extension SduiNodeView {
    /// `list` のノードの ``SduiReorder``（`reorder` が無ければ `nil`）。
    func reorderAction(_ list: SduiComponent.List, propsLocation: String) -> SduiReorder? {
        guard let rule = list.reorder else { return nil }
        let at = "\(propsLocation).reorder"
        let entries = list.entries
        let store = context.model.store
        let report = context.report
        return SduiReorder(rule: rule) {
            guard SduiListReorder.mismatched(store.value(at: rule.bind), items: entries.map(\.item)) else { return true }
            report?(SduiIssue(.invalidProp, at: "\(at).bind", "'bind' is not the same array as 'items'; the rows cannot be reordered"))
            return false
        } commit: { from, to in
            guard let value = SduiListReorder.moved(store.value(at: rule.bind), items: entries.map(\.item), from: from, to: to),
                  context.model.commitInput(
                      value, to: rule.bind, onChange: nil, at: location, gateKey: gateKey("onReorder"),
                      propsLocation: at, locals: locals, runner: context.runner, report: report
                  )
            else { return false }
            // onReorder では、動かした項目と新しい番号を item・index で読める。
            fire("onReorder", extra: ["item": entries[from].item, "index": .number(Double(to))])
            return true
        }
    }
}
#endif
