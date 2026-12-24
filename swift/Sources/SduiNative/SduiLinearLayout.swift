#if canImport(SwiftUI)
import SwiftUI

/// `column` / `row` の子が、ほかの子を測った残りを分け合うか（`SduiComponent.stretches`）。ノードの View が付ける。
struct SduiStretchKey: LayoutValueKey {
    static let defaultValue = false
}

/// 残りを分け合う子の、主軸の長さの上限（`maxWidth` / `maxHeight`）。無ければ分けた長さちょうどにする。
struct SduiStretchLimitKey: LayoutValueKey {
    static let defaultValue: CGFloat = .infinity
}

/// 置いた場所で場所も間隔も取らない子（`panel`。仕様 13 節）。並べ方は大きさ 0 として扱い、前後の間隔も数えない。
struct SduiOutOfFlowKey: LayoutValueKey {
    static let defaultValue = false
}

/// 何も描かない pager（項目も `empty` も無く、`aspectRatio` のあるもの）を並べ方の外に置く。pager のほかのノードには掛けない
/// （外側の値が、中の `panel` の付けた値を上書きしないように）。
struct SduiPagerFlow: ViewModifier {
    let isPager: Bool
    let vanishes: Bool

    @ViewBuilder
    func body(content: Content) -> some View {
        if isPager {
            content.layoutValue(key: SduiOutOfFlowKey.self, value: vanishes)
        } else {
            content
        }
    }
}

/// 交わる向きの大きさを、ほかの子に合わせる子（`SduiComponent.followsCrossAxis`。高さの無い `row` の中の `pager` など）。
/// 並べ方の [SduiLinearLayout.hugsCross] が真のときだけ効く。
struct SduiCrossFollowKey: LayoutValueKey {
    static let defaultValue = false
}

/// `column`（縦）・`row`（横）の並べ方（仕様 12・13 節）。Compose の `Column`・`Row` と同じ順に測る。
///
/// 1. 残りを分け合わない子（`SduiStretchKey` が偽）を、前から順に「残りの長さ」を提案して測る。
/// 2. 分け合う子（`spacer`・主軸の `fill`・入力系など）に、最後の残りを等分して渡す。
///
/// 3. [hugsCross] が真なら、交わる向きをほかの子に合わせる子（`SduiCrossFollowKey`）を、ほかの子の交わる向きの
///    最大の長さで測り直す（自分の大きさでは並べ方を広げない。仕様 13 節）。
///
/// SwiftUI の `VStack`・`HStack` は、伸び縮みする子に「残り ÷ 子の数」を提案して決める。文字や、交わる向きを親に収める
/// `column`・`row`（`SduiContainerFrame`）は伸び縮みする子に見えるので、入るはずの文字が折り返し、`divider` と並んだ
/// `row` の高さが半分になっていた。主軸に上限が無い（`scroll` の中など）ときは、分け合う子も中身の大きさにする。
struct SduiLinearLayout: Layout {
    enum Axis { case vertical, horizontal }

    let axis: Axis
    let spacing: CGFloat
    /// 交わる向きの揃え（`column` は横、`row` は縦）。
    let crossAlignment: Alignment
    /// 交わる向きの長さが決まっていない（`row` の `height` が無い・`row` の直接の子の `column` の `width` が無い）か。真なら、`SduiCrossFollowKey` の子は並べ方を広げず、
    /// ほかの子で決まる長さに広がる。
    var hugsCross = false
    /// `firstFit` の候補の中か。真なら、主軸に上限なしで測られたとき（入るかを見るとき）に、残りを分け合う子をいちばん長い子の長さで数える
    /// （描くときは同じ長さになるので、どの子も中身が切れずに入る長さ。Compose の `SduiFitLinear` と同じ）。
    var sharesEvenly = false
    /// 主軸に上限が無い所か（外側の `scroll`・`marquee` の中で、間に大きさの決まった枠が無い）。真なら、主軸に長さを提案されても上限と
    /// みなさない。SwiftUI は、上限なしで測った長さをそのまま提案して並べ直すので、みなすと、測ったときは中身の大きさだった `fill` の子が
    /// 並べるときだけ等分になり、並び全体が測った長さからはみ出す。
    var mainUnbounded = false

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let sizes = measure(proposal: proposal, subviews: subviews).sizes
        return total(zip(subviews, sizes).filter { !$0.0[SduiOutOfFlowKey.self] }.map(\.1))
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        let (sizes, proposals) = measure(proposal: proposal, subviews: subviews)
        let crossLength = cross(of: bounds.size)
        var position = main(of: CGPoint(x: bounds.minX, y: bounds.minY))
        for (index, subview) in subviews.enumerated() {
            if subview[SduiOutOfFlowKey.self] {
                subview.place(at: CGPoint(x: bounds.minX, y: bounds.minY), anchor: .topLeading, proposal: .zero)
                continue
            }
            let size = sizes[index]
            let offset = crossOffset(child: cross(of: size), in: crossLength)
            let point: CGPoint = axis == .vertical
                ? CGPoint(x: bounds.minX + offset, y: position)
                : CGPoint(x: position, y: bounds.minY + offset)
            // 測ったときと同じ提案で置く。測った大きさ（文字なら折り返した行のいちばん長い幅）を提案し直すと、文字は別の所で
            // 折り返して 1 行増えることがあり、測った高さに収まらず末尾が切れる（日本語と英字が混ざる説明文は、幅 370 で
            // 3 行・幅 349.67 だったのに、幅 350.67 では 4 行になった）。
            subview.place(at: point, anchor: .topLeading, proposal: proposals[index])
            position += main(of: size) + spacing
        }
    }

    /// 子の大きさと、その大きさを測った提案（並べる順）。
    private func measure(proposal: ProposedViewSize, subviews: Subviews) -> (sizes: [CGSize], proposals: [ProposedViewSize]) {
        guard !subviews.isEmpty else { return ([], []) }
        let mainLimit: CGFloat? = {
            let value = axis == .vertical ? proposal.height : proposal.width
            guard !mainUnbounded, let value, value.isFinite else { return nil }
            return value
        }()
        let crossProposal: CGFloat? = axis == .vertical ? proposal.width : proposal.height
        var sizes = [CGSize](repeating: .zero, count: subviews.count)
        var proposals = [ProposedViewSize](repeating: .zero, count: subviews.count)
        let inFlow = subviews.filter { !$0[SduiOutOfFlowKey.self] }.count
        var remaining = mainLimit.map { max(0, $0 - spacing * CGFloat(max(0, inFlow - 1))) }
        var stretching: [Int] = []
        // 主軸で提案した長さ（交わる向きをほかの子に合わせる子を、同じ主軸の提案で測り直すため）。
        var mainProposals = [CGFloat?](repeating: nil, count: subviews.count)
        for (index, subview) in subviews.enumerated() {
            if subview[SduiOutOfFlowKey.self] { continue }
            if subview[SduiStretchKey.self], mainLimit != nil {
                stretching.append(index)
                continue
            }
            mainProposals[index] = remaining
            proposals[index] = propose(main: remaining, cross: crossProposal)
            let size = subview.sizeThatFits(proposals[index])
            sizes[index] = size
            if let left = remaining { remaining = max(0, left - main(of: size)) }
        }
        if sharesEvenly, mainLimit == nil {
            let sharing = subviews.indices.filter { subviews[$0][SduiStretchKey.self] && !subviews[$0][SduiOutOfFlowKey.self] }
            let longest = sharing.map { main(of: sizes[$0]) }.max() ?? 0
            for index in sharing {
                sizes[index] = axis == .vertical ? CGSize(width: sizes[index].width, height: longest) : CGSize(width: longest, height: sizes[index].height)
            }
        }
        if !stretching.isEmpty, let left = remaining {
            let share = left / CGFloat(stretching.count)
            for index in stretching {
                mainProposals[index] = share
                proposals[index] = propose(main: share, cross: crossProposal)
                let measured = subviews[index].sizeThatFits(proposals[index])
                // 主軸は分けた長さちょうどにする（Compose の weight と同じ）。上限のある子は上限まで（余りはほかの子に配らない）。
                // 交わる向きは子の大きさ。
                let length = min(share, subviews[index][SduiStretchLimitKey.self])
                sizes[index] = axis == .vertical
                    ? CGSize(width: measured.width, height: length)
                    : CGSize(width: length, height: measured.height)
            }
        }
        guard hugsCross else { return (sizes, proposals) }
        let followers = subviews.indices.filter { subviews[$0][SduiCrossFollowKey.self] && !subviews[$0][SduiOutOfFlowKey.self] }
        guard !followers.isEmpty else { return (sizes, proposals) }
        // ほかの子の交わる向きの最大（ほかに子が無ければ 0）。合わせる子はこの長さちょうどにし、主軸は測ったときのまま。
        let others = subviews.indices.filter { !followers.contains($0) && !subviews[$0][SduiOutOfFlowKey.self] }
        let crossLength = others.map { cross(of: sizes[$0]) }.max() ?? 0
        for index in followers {
            let measured = subviews[index].sizeThatFits(propose(main: mainProposals[index], cross: crossLength))
            // 分け合う子の主軸は、分けた長さ（上限なしなら、いちばん長い子にそろえた長さ）のまま。
            let sharesEqually = sharesEvenly && mainLimit == nil && subviews[index][SduiStretchKey.self]
            let mainLength = stretching.contains(index) || sharesEqually ? main(of: sizes[index]) : main(of: measured)
            sizes[index] = axis == .vertical
                ? CGSize(width: crossLength, height: mainLength)
                : CGSize(width: mainLength, height: crossLength)
            // 交わる向きをほかの子に合わせる子は、合わせた大きさちょうどで置く（今までどおり）。
            proposals[index] = ProposedViewSize(sizes[index])
        }
        return (sizes, proposals)
    }

    private func total(_ sizes: [CGSize]) -> CGSize {
        guard !sizes.isEmpty else { return .zero }
        let mainTotal = sizes.reduce(0) { $0 + main(of: $1) } + spacing * CGFloat(sizes.count - 1)
        let crossMax = sizes.map { cross(of: $0) }.max() ?? 0
        return axis == .vertical ? CGSize(width: crossMax, height: mainTotal) : CGSize(width: mainTotal, height: crossMax)
    }

    private func propose(main: CGFloat?, cross: CGFloat?) -> ProposedViewSize {
        axis == .vertical ? ProposedViewSize(width: cross, height: main) : ProposedViewSize(width: main, height: cross)
    }

    private func main(of size: CGSize) -> CGFloat { axis == .vertical ? size.height : size.width }
    private func cross(of size: CGSize) -> CGFloat { axis == .vertical ? size.width : size.height }
    private func main(of point: CGPoint) -> CGFloat { axis == .vertical ? point.y : point.x }

    /// 交わる向きで、子を揃えの位置に置くときのずれ。はみ出す子も揃えで置く（中央ならはみ出しを両側に分ける）。
    private func crossOffset(child: CGFloat, in length: CGFloat) -> CGFloat {
        let position: CGFloat
        if axis == .vertical {
            switch crossAlignment.horizontal {
            case .center: position = 0.5
            case .trailing: position = 1
            default: position = 0
            }
        } else {
            switch crossAlignment.vertical {
            case .center: position = 0.5
            case .bottom: position = 1
            default: position = 0
            }
        }
        return (length - child) * position
    }
}
#endif
