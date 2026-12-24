#if canImport(SwiftUI)
import SduiNativeCore
import SwiftUI

/// 前に項目が入っても、見ている項目の位置を保つ（`onStartReached` を持つ縦の `list`・`grid`。仕様 14.1 節）。
/// SwiftUI の `ScrollView` は、中身の前に項目が入るとスクロール量をそのまま保つので、見ていた項目が下へずれる
/// （Compose の Lazy の並びは、見えている先頭の項目をキーで覚えて位置を保つ）。そこで、見えている先頭の項目と、
/// 枠の上端からの距離を覚えておき、その項目の添字が変わったら、同じ距離に戻す。SwiftUI に触らない純粋な型（テストで直に確かめる）。
/// 模型と証明は `formal/layout` の `KeepPosition.lean`、模型が決めた表は `schema/samples/layout/keep-position.json`。
struct SduiKeepPosition {
    typealias ID = [Unicode.Scalar]

    /// 項目の枠。`minY` はスクロールの枠の上端から項目の上端までの距離（上へはみ出していれば負）、`height` は高さ（pt）。
    struct Row: Equatable {
        var minY: Double
        var height: Double
    }

    /// スクロールの枠。`height` は枠の高さ、`top`・`bottom` は上下の余白（安全領域。`scrollTo` は余白の内側に合わせる）。
    struct Frame: Equatable {
        var height: Double
        var top: Double = 0
        var bottom: Double = 0
    }

    /// 戻す先。`id` の項目を、`scrollTo` の `anchor` の縦の位置 `anchorY` に合わせる。
    struct Restore: Equatable {
        var id: ID
        var anchorY: Double
        /// 戻す前に書き留めた、項目の上端の枠の上端からの距離（SwiftUI が自分で保てたかを確かめるのに使う）。
        var minY: Double = 0
    }

    /// 描いている項目の枠。
    private(set) var rows: [ID: Row] = [:]
    var frame = Frame(height: 0)
    /// 描いている項目の並び（前の描画の）。
    private(set) var ids: [ID] = []
    /// `ids` の集合。
    private var known: Set<ID> = []
    /// 次の並びを描く前に書き留めた、見えている先頭の項目（``willDraw(_:)``）。
    private var pending: (ids: [ID], top: (id: ID, row: Row))?

    /// `id` の項目が描かれたことを、まだ `onStartReached` に伝えないか。前の描画の並びに無い項目（前に足したばかりで、
    /// 位置を戻す前に一瞬描かれた項目）なら真。初めの並びを受け取る前は、どの項目も伝える（開いたときの先頭は読む）。
    /// SwiftUI は、足した項目の `onAppear` と並びの `onChange` のどちらを先に呼ぶかを決めていないので、順に頼らずに決める。
    func holds(_ id: ID) -> Bool {
        !ids.isEmpty && !known.contains(id)
    }

    mutating func row(_ id: ID, _ row: Row?) {
        rows[id] = row
    }

    /// 見えている先頭の項目（下端が枠の上端より下にある項目のうち、いちばん上）を、並び `order`（前の描画の並び）の中から選ぶ。
    /// 足したばかりの項目をもう測っていても、`order` に無いので選ばない。並びの前から回し、いま選んでいるものより 0.5pt を超えて
    /// 上にあるものが来たときだけ選び直すので、グリッドで同じ高さに並ぶ項目は並びのいちばん前（Compose の Lazy の並びが覚える、
    /// 見えている先頭の要素と同じ）を選ぶ。辞書を回す順に頼ると、同じ行のどの項目を選ぶかが描くたびに変わる。
    func top(in order: [ID]) -> (id: ID, row: Row)? {
        var best: (id: ID, row: Row)?
        for id in order {
            guard let row = rows[id], row.minY + row.height > 0, row.height > 0 else { continue }
            guard let current = best else {
                best = (id, row)
                continue
            }
            if row.minY < current.row.minY - 0.5 { best = (id, row) }
        }
        return best
    }

    /// 次の並び `next` を描く前（並べ直す前の `body`）に、いま見えている先頭の項目と位置を書き留める。
    /// 並びの `onChange` が呼ばれる頃には、前に足した項目のぶん下へずれた枠をもう測り直していることがあり、
    /// その枠から選ぶと、ずれた位置へ「戻す」ことになって何も直らない。そこで、並べ直す前の枠を使う。
    /// 同じ並びで何度呼んでも、初めに書き留めたものを保つ。
    mutating func willDraw(_ next: [ID]) {
        guard next != ids, pending?.ids != next else { return }
        pending = top(in: ids).map { (ids: next, top: $0) }
    }

    /// 項目の並びが変わった。見えている先頭の項目の添字が変わった（前に項目が入った・消えた）なら、戻す先を返す。
    /// 項目が消えた・添字が変わらない（後ろに足した）・まだ測っていないなら `nil`。
    /// 並べ直す前に ``willDraw(_:)`` で書き留めていれば、その項目と位置を使う。
    mutating func entries(_ next: [ID]) -> Restore? {
        let previous = ids
        let noted = pending?.ids == next ? pending?.top : nil
        pending = nil
        ids = next
        known = Set(next)
        guard let top = noted ?? top(in: previous),
              let old = previous.firstIndex(of: top.id),
              let new = next.firstIndex(of: top.id),
              old != new
        else { return nil }
        return Restore(id: top.id, anchorY: Self.anchorY(minY: top.row.minY, height: top.row.height, frame: frame), minY: top.row.minY)
    }

    /// `restore` で `scrollTo` した項目が `placed` に置かれたとき、`restore.minY` に置き直す `anchor` の縦の位置（ずれが 0.5pt 以下・
    /// 測り直せないなら `nil`）。上の余白は合っているとみなし、`top + anchorY * 長さ = placed` から `scrollTo` が使った長さを求める。
    static func corrected(_ restore: Restore, placed: Double, frame: Frame) -> Double? {
        guard abs(placed - restore.minY) > 0.5, abs(restore.anchorY) > 1e-6, placed.isFinite else { return nil }
        let span = (placed - frame.top) / restore.anchorY
        guard abs(span) > 0.5, span.isFinite else { return nil }
        return (restore.minY - frame.top) / span
    }

    /// `placed` のずれが、`scrollTo` の合わせる枠の長さの違い（余白を数えないなど）で説明できるか。指や慣性で動いている最中のずれを
    /// 枠の違いと取り違えて ``corrected(_:placed:frame:)`` で直すと、行き先が大きく外れて跳ぶ。測った枠の長さとの差が、余白の和
    /// （と 1pt）までのときだけ真。
    static func explainsShift(_ restore: Restore, placed: Double, height: Double, frame: Frame) -> Bool {
        guard abs(restore.anchorY) > 1e-6 else { return false }
        let used = (placed - frame.top) / restore.anchorY
        let measured = frame.height - frame.top - frame.bottom - height
        return abs(used - measured) <= frame.top + frame.bottom + 1
    }

    /// 項目の上端を枠の上端から `minY` の所に置く `scrollTo` の `anchor` の縦の位置。`scrollTo` は項目の `anchor` の点を、
    /// 余白の内側の枠の同じ点に合わせるので、`top + y * (内側の高さ - 項目の高さ) = minY` を解く。
    /// 項目が内側とほぼ同じ高さなら解けないので、上端に合わせる（0）。
    static func anchorY(minY: Double, height: Double, frame: Frame) -> Double {
        let span = frame.height - frame.top - frame.bottom - height
        guard frame.height > 0, abs(span) > 0.5, span.isFinite, minY.isFinite else { return 0 }
        return (minY - frame.top) / span
    }
}

/// ``SduiKeepPosition`` の置き場。描き直しの合図にしないので、`@State` の値でなく箱に持つ（`@StateObject` で 1 回だけ作る）。
@MainActor
final class SduiKeepPositionBox: ObservableObject {
    var keeper = SduiKeepPosition()
    let space = UUID()
    /// 位置を戻している最中（戻した描画が終わるまで）。前に足した項目が戻す前に一瞬描かれても、`onStartReached` に
    /// 「先頭が描かれた」と伝えない（伝えると、見えていない先頭でまた読み足す。Compose では足した項目はそもそも描かれない）。
    private(set) var restoring = false
    /// 戻すたびに増やす（前の戻しの時間切れで、後の戻しの `restoring` を下ろさない）。
    private var generation = 0

    /// 戻したあと、Lazy の並びが戻した位置で項目を作り直し終えるまで待つ長さ（秒。下端の追いかけの `settle` と同じ考え方）。
    static let settle = 0.15
    /// iOS 17 以降で、SwiftUI が位置を保てたかを並べ直した後の枠で確かめるまで待つ長さ（秒。``settle`` より短くし、
    /// 確かめて戻す間も `restoring` を立てたままにする）。
    static let check = 0.05

    func restore(_ move: () -> Void) {
        restoring = true
        generation += 1
        let current = generation
        move()
        Task { [weak self] in
            try? await Task.sleep(nanoseconds: UInt64(Self.settle * 1_000_000_000))
            guard let self, self.generation == current else { return }
            self.restoring = false
        }
    }

    /// `id` の項目が描かれたことを、まだ `onStartReached` に伝えないか（戻している間か、前に足したばかりの項目）。
    func holds(_ id: SduiKeepPosition.ID) -> Bool {
        restoring || keeper.holds(id)
    }
}

/// 位置を保つ並びの `ScrollView` に付ける。枠の高さを測り、項目の並びが変わったら戻す。`box` が `nil` なら何もしない。
struct SduiKeepPositionModifier: ViewModifier {
    let box: SduiKeepPositionBox?
    let ids: [SduiKeepPosition.ID]
    let proxy: ScrollViewProxy
    let owner: String
    /// 下から並べる並びの下端の追いかけ。項目の変化ですぐ下端へ動かすなら、そちらに任せる。
    let bottomAnchor: SduiBottomAnchorBox?
    /// 行の並べ替え。自分の並べ替えで替わった並びでは戻さない（見ていた行を置いた先へ、並びごと流れてしまう）。
    let reordering: SduiReorderBox?
    /// iOS 17 以降の、SwiftUI が覚える見えている項目（``SduiKeepPositionNative``）。
    @State private var position: SduiScrollAnchor?

    func body(content: Content) -> some View {
        if let box {
            // 並べ直す前の枠で、見えている先頭の項目を書き留める（箱は変化を知らせないので、描き直しは起きない）。
            let _ = box.keeper.willDraw(ids)
            content
                .modifier(SduiKeepPositionNative(position: $position))
                .coordinateSpace(name: box.space)
                .onGeometryChange(for: SduiKeepPosition.Frame.self) { geometry in
                    SduiKeepPosition.Frame(
                        height: Double(geometry.size.height),
                        top: Double(geometry.safeAreaInsets.top),
                        bottom: Double(geometry.safeAreaInsets.bottom)
                    )
                } action: { box.keeper.frame = $0 }
                .onAppear { _ = box.keeper.entries(ids) }
                .onChange(of: ids) { next in
                    let moved = reordering?.arrived(next) == true
                    guard let restore = box.keeper.entries(next), !moved else { return }
                    // 下端へすぐ動かすなら任せる（下端に付いたまま前に足しても、見えている項目は動かない）。
                    if let bottomAnchor, bottomAnchor.followsEntries { return }
                    let scroll: @MainActor (Double) -> Void = { anchorY in
                        var transaction = Transaction()
                        transaction.disablesAnimations = true
                        withTransaction(transaction) {
                            proxy.scrollTo(
                                SduiScrollAnchor(owner: owner, kind: .entry(restore.id)),
                                anchor: UnitPoint(x: 0, y: anchorY)
                            )
                        }
                    }
                    let move: @MainActor () -> Void = { scroll(restore.anchorY) }
                    box.restore {
                        // iOS 16 は SwiftUI が保たないので、すぐ戻す（足した項目が見える時間を短くする）。
                        let native = SduiKeepPositionNative.isAvailable
                        if !native { move() }
                        // iOS 17 以降は SwiftUI が覚えた項目で保つので、すぐには `scrollTo` で重ねて動かさない（指で動かしている最中も保てる）。
                        // ただ、並びの上端にいる間（`header` が見えている・先頭の項目が上端にある）は、SwiftUI は覚えた項目でなく
                        // スクロール量 0 を保ち、前に足した項目のぶん見ていた項目が下へずれる。並べ直した後の枠で
                        // 保てていなければ、そのときだけ `scrollTo` で戻す。
                        Task { @MainActor in
                            try? await Task.sleep(nanoseconds: UInt64(SduiKeepPositionBox.check * 1_000_000_000))
                            if native {
                                if let row = box.keeper.rows[restore.id], abs(row.minY - restore.minY) <= 1 { return }
                                move()
                                try? await Task.sleep(nanoseconds: UInt64(SduiKeepPositionBox.check * 1_000_000_000))
                            }
                            // `scrollTo` が合わせる枠は、測った安全領域と少し違うことがある（下の余白を数えないなど）。
                            // 置かれた位置から合わせる枠の長さを測り直し、1 回だけ合わせ直す（``SduiKeepPosition/corrected(_:placed:frame:)``）。
                            guard let placed = box.keeper.rows[restore.id],
                                  SduiKeepPosition.explainsShift(restore, placed: placed.minY, height: placed.height, frame: box.keeper.frame),
                                  let again = SduiKeepPosition.corrected(restore, placed: placed.minY, frame: box.keeper.frame)
                            else { return }
                            scroll(again)
                        }
                    }
                }
        } else {
            content
        }
    }
}

/// iOS 17 以降は、SwiftUI に見えている項目を覚えさせる（`scrollPosition(id:)` と、並びの `scrollTargetLayout`）。
/// SwiftUI は前に項目が入っても、覚えた項目の位置を保つ。指で動かしている最中に前に入っても保つ
/// （`scrollTo` で戻すやり方は、指を離す前だと、指の動きが前のスクロール量で上書きして戻らない）。
struct SduiKeepPositionNative: ViewModifier {
    @Binding var position: SduiScrollAnchor?

    /// この OS で使えるか。
    static var isAvailable: Bool {
        if #available(iOS 17, macOS 14, *), !SduiOldOS.forced { return true }
        return false
    }

    func body(content: Content) -> some View {
        if #available(iOS 17, macOS 14, *), !SduiOldOS.forced {
            content.scrollPosition(id: $position)
        } else {
            content
        }
    }
}

/// 位置を保つ並びの Lazy の並びに付け、項目を `scrollPosition(id:)` の対象にする（iOS 17 以降。`enabled` が偽なら何もしない）。
struct SduiKeepPositionTargets: ViewModifier {
    let enabled: Bool

    func body(content: Content) -> some View {
        if #available(iOS 17, macOS 14, *), !SduiOldOS.forced {
            content.scrollTargetLayout(isEnabled: enabled)
        } else {
            content
        }
    }
}

/// 位置を保つ並びの項目に付け、枠を測る。消えたら忘れる。`box` が `nil` なら何もしない。
struct SduiKeepPositionRow: ViewModifier {
    let box: SduiKeepPositionBox?
    let id: SduiKeepPosition.ID
    @State private var last = SduiLastMeasured<SduiKeepPosition.Row>()

    func body(content: Content) -> some View {
        if let box {
            content
                .onGeometryChange(for: SduiKeepPosition.Row.self) { [space = box.space] geometry in
                    let frame = geometry.frame(in: .named(space))
                    return SduiKeepPosition.Row(minY: Double(frame.minY), height: Double(frame.height))
                } action: { row in
                    last.value = row
                    box.keeper.row(id, row)
                }
                // 消えると枠を忘れる。同じ枠で出直したときは onGeometryChange が呼ばないので、最後の枠を送り直す。
                .onAppear { if let row = last.value { box.keeper.row(id, row) } }
                .onDisappear { box.keeper.row(id, nil) }
        } else {
            content
        }
    }
}
#endif
