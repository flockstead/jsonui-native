import Foundation

/// 縦の `scroll` の子を、上に貼り付く子（ノードの `sticky`。仕様 1.1 節）で区切ったひとかたまり。Kotlin の `JsonUIScrollSection` と同じ。
///
/// 貼り付く子は、次の貼り付く子が来るまで、スクロールしても上端に残る（次の貼り付く子が来たら押し出される）。
/// レンダラはひとかたまりを、SwiftUI では `LazyVStack` の `Section`（`pinnedViews: .sectionHeaders`）、Compose では
/// `LazyColumn` の `stickyHeader` と `items` に写す。
public struct JsonUIScrollSection: Sendable, Hashable {
    /// 貼り付く子の番号（`children` の添字）。最初の貼り付く子より前の子のかたまりでは `nil`。
    public internal(set) var header: Int?
    /// `header` に続く、貼り付かない子の番号（並びどおり）。空のこともある。
    public internal(set) var rows: [Int]

    init(header: Int?, rows: [Int]) {
        self.header = header
        self.rows = rows
    }

    /// `children` を貼り付く子で区切る。空にはしない: 貼り付く子が無ければ（`sticky` を書いた子が無い・どれも偽）、`header` が
    /// `nil` のかたまり 1 つ（子が無ければ `rows` も空）。レンダラは自分でスクロールする縦の `scroll` を、貼り付く子の有無によらず
    /// 遅延の並び（`LazyVStack`・`LazyColumn`）で描き、見えている子だけを組み立てる（仕様 1.1 節）。ただし中身の幅を取る縦の
    /// `scroll` で `sticky` を書いた子が無ければ、区切りを使わずに子を全部描く（仕様 13 節）。
    /// `sticky` は `visible` と同じ読み方（`null`・`false` だけが偽。仕様 5.3 節）で、子のスコープ（`scroll` と同じ）で評価する。
    /// 最初の貼り付く子より前に子があれば、`header` が `nil` のかたまりを先頭に置く（前に子が無ければ置かない）。
    public static func sections(of children: [JsonUINode], in scope: JsonUIScope, report: JsonUIIssueReporter? = nil) -> [JsonUIScrollSection] {
        guard children.contains(where: { $0.sticky != nil }) else { return [JsonUIScrollSection(header: nil, rows: Array(children.indices))] }
        let flags = children.map { $0.sticky?.evaluate(in: scope, report: report).isTruthy ?? false }
        var result: [JsonUIScrollSection] = []
        var current = JsonUIScrollSection(header: nil, rows: [])
        for (index, sticky) in flags.enumerated() {
            if sticky {
                if current.header != nil || !current.rows.isEmpty { result.append(current) }
                current = JsonUIScrollSection(header: index, rows: [])
            } else {
                current.rows.append(index)
            }
        }
        result.append(current)
        return result
    }

    /// 貼り付く子を `inset`（`scroll` の `stickyInset`。上に重ねた固定のヘッダーの高さ）の所に貼り付けるために、OS の並びが
    /// 置いた位置から下へずらす長さ（pt / dp）。OS の並び（`LazyVStack`・`LazyColumn`）は貼り付く子を上端（0）に貼り付けるので、
    /// レンダラは描くときにこれだけずらす（並びの大きさは変えない）。Kotlin の `JsonUIScrollSection.stickyShift` と同じ。
    ///
    /// 置く位置は `min(max(natural, inset), max(next, inset) - size)`（`next` が無ければ `max(natural, inset)`）。`inset` に来るまでは
    /// 並びのまま動き、来たら `inset` に貼り付き、次の貼り付く子が `inset` + 高さまで来たら押し出される（次の子も `inset` より上へは描かないので、
    /// `max(next, inset)` に接して押し出され、2 つの間に隙間を空けない）。`inset` が 0 以下なら 0
    /// （OS の並びのまま）。
    ///
    /// - Parameters:
    ///   - placed: OS の並びが置いた上端（スクロールの枠の上端から測る。上端に貼り付いていれば 0、押し出されていれば負）。
    ///   - natural: 貼り付かなかったときの上端（すぐ後の子の上端 − `size`）。すぐ後の子が置かれておらず分からないなら `nil`
    ///     で、`placed` が 0 より大きければ `placed`、そうでなければ上へ通り過ぎた（`inset` に貼り付く）とみなす。
    ///   - size: 貼り付く子の高さ。
    ///   - next: 次の貼り付く子の上端（置かれていなければ `nil`）。
    ///   - inset: `stickyInset`。
    public static func stickyShift(placed: Double, natural: Double?, size: Double, next: Double?, inset: Double) -> Double {
        guard inset > 0 else { return 0 }
        let start = natural ?? (placed > 0 ? placed : -Double.infinity)
        var position = max(start, inset)
        if let next { position = min(position, max(next, inset) - size) }
        return position - placed
    }

    /// 貼り付く子ごとに、``stickyShift(placed:natural:size:next:inset:)`` でずらす長さを決める（0 のものは入れない）。
    /// レンダラは並びに置かれた子の枠を測って渡すだけにし、材料の組み立てを両 OS でそろえる。Kotlin の
    /// `JsonUIScrollSection.stickyShifts` と同じ。
    ///
    /// - `placed` は見出しの枠の上端、`size` はその高さ。枠が無い（置かれていない）見出しは入れない。
    /// - `natural` は、すぐ後の子（添字 + 1。かたまりの最初の子か、行の無いかたまりなら次の見出し）の上端 − `size`。その子が
    ///   置かれていなければ `nil`。
    /// - `next` は、並びで次の貼り付く子の上端。置かれていなければ `nil`。
    ///
    /// - Parameters:
    ///   - headers: 貼り付く子の添字（``sections(of:in:report:)`` の `header`）。並びは問わない（小さい順に見る）。
    ///   - frames: 今置かれている子の枠（並びの位置。ずらす前。スクロールの枠の、貼り付く線から測る）。
    ///   - inset: `stickyInset`。
    public static func stickyShifts(headers: [Int], frames: [Int: JsonUIScrollSpy.Frame], inset: Double) -> [Int: Double] {
        guard inset > 0 else { return [:] }
        let ordered = Set(headers).sorted()
        var result: [Int: Double] = [:]
        for (offset, header) in ordered.enumerated() {
            guard let placed = frames[header] else { continue }
            let size = placed.bottom - placed.top
            let natural = frames[header + 1].map { $0.top - size }
            let next = ordered.dropFirst(offset + 1).first.flatMap { frames[$0] }?.top
            let shift = stickyShift(placed: placed.top, natural: natural, size: size, next: next, inset: inset)
            if shift != 0 { result[header] = shift }
        }
        return result
    }
}
