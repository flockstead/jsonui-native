#if canImport(SwiftUI)
import SwiftUI
#if os(iOS)
import UIKit
#elseif os(macOS)
import AppKit
#endif

extension SduiColor {
    /// sRGB の色。
    var swiftUI: Color {
        Color(
            .sRGB,
            red: Double(red) / 255,
            green: Double(green) / 255,
            blue: Double(blue) / 255,
            opacity: Double(alpha) / 255
        )
    }
}

extension View {
    /// 仕様 12 節の順番（外側から `opacity` → `shadow` → `border` → 角丸で切り抜き → `background` → 枠 → `padding` → 中身）で
    /// スタイルを掛ける。SwiftUI のモディファイアは後に書いたものが外側になるので、内側から順に書く。
    /// [containsAccessibility] が真なら、枠を読み上げの入れ物にする（``AccessibilityContainer``。真にするかは
    /// ``SduiAccessibilityContainer`` がノードの定義から決める）。
    /// [followsCross] があれば、その向きに並べる親の交わる向き（横なら高さ、縦なら幅）で、外枠（`padding` を含む）を親の提案
    /// ちょうどにする（交わる向きをほかの子に合わせる子。中身は 0 まで縮む。仕様 13 節）。
    /// [limits] が真なら、幅・高さの下限・上限の枠で包む（``SduiStyle/writesLimits(_:)``）。
    func sduiStyle(
        _ style: SduiStyle, alignment: Alignment = .topLeading, containsAccessibility: Bool = false, followsCross: SduiAxis? = nil,
        limits: Bool = false
    ) -> some View {
        modifier(SduiStyleModifier(
            style: style, alignment: alignment, containsAccessibility: containsAccessibility, followsCross: followsCross, limits: limits
        ))
    }

    /// 文字の見た目を掛ける。指定なしのものはプラットフォームの既定のまま。
    /// [paintsGradient] が真なら、`color` のグラデーションで文字の枠全体を塗る（`text`・`button`・`markdown`。仕様 12 節）。
    /// 偽なら、グラデーションでも最初の色の 1 色で塗る（入力・選択の部品）。
    /// [shrinks] が真なら、`maxLines` に入りきらない文字を `minimumScaleFactor` まで縮め、`textOverflow: "clip"` なら … なしで切る（`text`・`button` だけ。仕様 12 節）。
    func sduiTextStyle(_ style: SduiTextStyle, paintsGradient: Bool = false, shrinks: Bool = false) -> some View {
        modifier(SduiTextStyleModifier(style: style, paintsGradient: paintsGradient, shrinks: shrinks))
    }
}

/// 文字の見た目。大きさの指定が無ければ 17、色の指定が無ければ環境の `primary`。大きさ・行の高さ・文字の間隔は
/// Dynamic Type に従って拡大する（Compose の sp と同じ）。
private struct SduiTextStyleModifier: ViewModifier {
    let style: SduiTextStyle
    let paintsGradient: Bool
    let shrinks: Bool
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize
    @Environment(\.layoutDirection) private var layoutDirection
    @Environment(\.sduiFonts) private var fonts

    func body(content: Content) -> some View {
        content
            .font(style.font(scale: scaled, fonts: fonts))
            .modifier(SduiTextFill(color: style.color, gradient: paintsGradient ? style.colorGradient : nil, skips: clips && clipGradient != nil))
            .multilineTextAlignment(style.textAlign?.swiftUI ?? .leading)
            // maxLines が無いときは掛けない（nil を掛けると、外側の picker などが掛けた 1 行の指定を内側から打ち消す）。
            .modifier(SduiLineLimit(
                maxLines: style.maxLines, minimumScaleFactor: shrinks ? style.minimumScaleFactor : nil, clips: clips, clipGradient: clipGradient
            ))
            .lineSpacing(lineSpacing)
            .tracking(style.letterSpacing.map { CGFloat(scaled($0)) } ?? 0)
            .underline(style.textDecoration == .underline)
            .strikethrough(style.textDecoration == .strikethrough)
    }

    /// 入りきらない文字を … なしで切るか（仕様 12 節の textOverflow）。
    private var clips: Bool { shrinks && style.clipsOverflow }

    /// … なしで切る文字のグラデーション（切った後の範囲に掛ける。``SduiTextClip``）。
    private var clipGradient: AnyShapeStyle? {
        guard clips, paintsGradient, let gradient = style.colorGradient, gradient.stops.count >= 2 else { return nil }
        return gradient.swiftUI(rightToLeft: layoutDirection == .rightToLeft)
    }

    /// 行の高さを、SwiftUI の行の間隔（行と行の間に足す量）に直す。1 行目の上と最後の行の下には足さない（Compose も同じ形）。
    /// 書体の本来の行の高さより小さい値は詰めない（SwiftUI は行の間隔を負にできない。仕様 12 節）。
    private var lineSpacing: CGFloat {
        guard let lineHeight = style.lineHeight else { return 0 }
        let size = CGFloat(scaled(style.fontSize ?? SduiTextStyle.defaultFontSize))
        return max(0, CGFloat(scaled(lineHeight)) - naturalLineHeight(size: size))
    }

    /// 書体の本来の行の高さ。serif・rounded は系の書体の形（design）を変えたもので測る。
    private func naturalLineHeight(size: CGFloat) -> CGFloat {
        #if os(iOS)
        let system = UIFont.systemFont(ofSize: size)
        func designed(_ design: UIFontDescriptor.SystemDesign) -> UIFont {
            system.fontDescriptor.withDesign(design).map { UIFont(descriptor: $0, size: size) } ?? system
        }
        switch style.fontFamily {
        case .monospace: return UIFont.monospacedSystemFont(ofSize: size, weight: .regular).lineHeight
        case .serif: return designed(.serif).lineHeight
        case .rounded: return designed(.rounded).lineHeight
        case let .custom(name): return fonts[Array(name.unicodeScalars)].flatMap { UIFont(name: $0, size: size) }?.lineHeight ?? system.lineHeight
        case .system, nil: return system.lineHeight
        }
        #elseif os(macOS)
        let system = NSFont.systemFont(ofSize: size)
        func designed(_ design: NSFontDescriptor.SystemDesign) -> NSFont {
            system.fontDescriptor.withDesign(design).flatMap { NSFont(descriptor: $0, size: size) } ?? system
        }
        let font: NSFont = switch style.fontFamily {
        case .monospace: NSFont.monospacedSystemFont(ofSize: size, weight: .regular)
        case .serif: designed(.serif)
        case .rounded: designed(.rounded)
        case let .custom(name): fonts[Array(name.unicodeScalars)].flatMap { NSFont(name: $0, size: size) } ?? system
        case .system, nil: system
        }
        return font.ascender - font.descender + font.leading
        #else
        return size * 1.2
        #endif
    }

    private func scaled(_ size: Double) -> Double {
        sduiScaledTextSize(size, dynamicTypeSize: dynamicTypeSize)
    }
}

/// 文字の大きさ・行の高さ・文字の間隔を、利用者の文字の大きさの設定（Dynamic Type）に合わせる（Compose の sp と同じ）。
func sduiScaledTextSize(_ size: Double, dynamicTypeSize: DynamicTypeSize) -> Double {
    #if os(iOS)
    let traits = UITraitCollection(preferredContentSizeCategory: UIContentSizeCategory(dynamicTypeSize))
    return Double(UIFontMetrics(forTextStyle: .body).scaledValue(for: CGFloat(size), compatibleWith: traits))
    #else
    return size
    #endif
}

/// 型の推論が重くならないよう、段ごとに値を作ってから掛ける。
private struct SduiStyleModifier: ViewModifier {
    let style: SduiStyle
    /// 枠（`width`・`height`）が中身より大きいときの中身の置き場所。並べるものは自分の揃えで置く（Compose の Column・Row・Box が
    /// 枠いっぱいの中で子を揃えるのと同じ）。それ以外は左上。
    let alignment: Alignment
    /// 枠を読み上げの入れ物にするか（``AccessibilityContainer``）。
    let containsAccessibility: Bool
    /// 外枠の交わる向きの長さを親の提案ちょうどにするときの、親の並べる向き（``SduiProposedCross``）。
    let followsCross: SduiAxis?
    /// 幅・高さの下限・上限の枠で包むか。
    let limits: Bool
    /// 上のバーを隠した画面のルートか（背景を状態バーの帯まで広げる。``SwiftUI/EnvironmentValues/sduiExtendsBackgroundToTop``）。
    @Environment(\.sduiExtendsBackgroundToTop) private var extendsToTop
    @Environment(\.layoutDirection) private var layoutDirection

    func body(content: Content) -> some View {
        let insets: EdgeInsets = style.padding.map(\.swiftUI) ?? EdgeInsets()
        // 長さは 10000pt まで（コア）。@3x でも 30000px で、Compose のような制約の上限（32766px）には届かない。
        let width: CGFloat? = style.width?.fixed.map { CGFloat($0) }
        let height: CGFloat? = style.height?.fixed.map { CGFloat($0) }
        let maxWidth: CGFloat? = style.width?.isFill == true ? .infinity : nil
        let maxHeight: CGFloat? = style.height?.isFill == true ? .infinity : nil
        // 角は円弧（Compose の RoundedCornerShape と同じ形）。左右は書字方向に従う。
        let shape = SduiCornerShape(style.cornerRadii, rightToLeft: layoutDirection == .rightToLeft)
        let borderColor: Color = style.border?.color.swiftUI ?? .clear
        let borderWidth: CGFloat = CGFloat(style.border?.width ?? 0)
        let opacity: Double = style.opacity ?? 1
        // 色・グラデーションを安全領域の外まで広げる辺（`backgroundIgnoresSafeArea`。上のバーを隠した画面のルートは状態バーの
        // 帯まで。すりガラスは帯を塗らない）。
        let fillEdges: Edge.Set = style.extendedBackgroundEdges.edgeSet
            .union(extendsToTop && style.extendsToStatusBar ? .top : [])

        // 枠の中の置き場所は、SwiftUI の既定（中央）に頼らず決める（左上か、並べるものの揃え。Compose と同じ）。
        // 子の背景は広げない。
        let padded = content.environment(\.sduiExtendsBackgroundToTop, false).padding(insets).modifier(AspectRatio(ratio: style.aspectRatio, alignment: alignment))
        let framed = padded
            .frame(width: width, height: height, alignment: alignment)
            .frame(maxWidth: maxWidth, maxHeight: maxHeight, alignment: alignment)
            .modifier(SduiSizeLimits(enabled: limits, style: style, alignment: alignment))
            .modifier(SduiProposedCross(parentAxis: followsCross))
        let filled = framed
            .background(BackgroundFill(color: style.background, gradient: style.backgroundGradient).modifier(BackgroundIgnoresSafeArea(edges: fillEdges)))
            .modifier(Blur(blur: style.blur))
            .modifier(MaterialBackground(material: style.material, edges: style.extendedBackgroundEdges.edgeSet))
            .modifier(AccessibilityContainer(enabled: containsAccessibility))
        // ぼかしは枠の外にはみ出させない（Compose と同じ）。角丸が無くても枠で切る。
        return filled
            .modifier(Clip(shape: shape, enabled: style.cornerRadii != nil || style.blur != nil))
            .modifier(Border(shape: shape, color: borderColor, width: borderWidth, enabled: style.border != nil))
            .modifier(BoxShadow(shadow: style.shadow, shape: shape))
            .opacity(opacity)
            .modifier(IgnoresSafeArea(edges: style.ignoresSafeArea))
    }
}

/// 幅・高さの下限と上限（仕様 12 節。Compose の `sduiLimits` と同じ）。親が渡す大きさより広げず、上限までの大きさを中へ提案する。
/// 中身が下限より小さければ [alignment] で置く。数の幅・高さには、読むときに当て終わっている。
private struct SduiSizeLimits: ViewModifier {
    let enabled: Bool
    let style: SduiStyle
    let alignment: Alignment

    // 掛けないときは包まない（``SduiProposedCross`` と同じ理由）。
    @ViewBuilder
    func body(content: Content) -> some View {
        if enabled {
            Frame(
                width: Limit(min: style.minWidth, max: style.maxWidth), height: Limit(min: style.minHeight, max: style.maxHeight),
                alignment: alignment
            ) { content }
        } else {
            content
        }
    }

    /// 1 つの向きの下限と上限。
    private struct Limit {
        let min: CGFloat?
        let max: CGFloat?

        init(min: Double?, max: Double?) {
            self.min = min.map { CGFloat($0) }
            self.max = max.map { CGFloat($0) }
        }

        /// 中へ提案する長さ。
        func proposal(_ offered: CGFloat?) -> CGFloat? {
            guard let max else { return offered }
            return offered.map { Swift.min($0, max) } ?? max
        }

        /// 中身の長さ [length] を、下限（親が渡す長さ [offered] まで）と上限に収めた長さ。
        func length(_ length: CGFloat, offered: CGFloat?) -> CGFloat {
            let floor = Swift.min(min ?? 0, offered ?? .infinity)
            return Swift.max(Swift.min(length, max ?? .infinity), floor)
        }
    }

    private struct Frame: Layout {
        let width: Limit
        let height: Limit
        let alignment: Alignment

        func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
            guard let child = subviews.first else { return .zero }
            let size = child.sizeThatFits(inner(proposal))
            return CGSize(
                width: width.length(size.width, offered: proposal.width), height: height.length(size.height, offered: proposal.height)
            )
        }

        func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
            guard let child = subviews.first else { return }
            // 測ったときと同じ提案で置く（下限まで広げた枠を提案し直すと、fill の子が広がる）。
            let proposal = inner(proposal)
            let size = child.sizeThatFits(proposal)
            let x: CGFloat = switch alignment.horizontal {
            case .center: bounds.midX - size.width / 2
            case .trailing: bounds.maxX - size.width
            default: bounds.minX
            }
            let y: CGFloat = switch alignment.vertical {
            case .center: bounds.midY - size.height / 2
            case .bottom: bounds.maxY - size.height
            default: bounds.minY
            }
            child.place(at: CGPoint(x: x, y: y), anchor: .topLeading, proposal: proposal)
        }

        private func inner(_ proposal: ProposedViewSize) -> ProposedViewSize {
            ProposedViewSize(width: width.proposal(proposal.width), height: height.proposal(proposal.height))
        }
    }
}

/// [parentAxis] の向きに並べる親の交わる向き（横なら高さ、縦なら幅）を、親の提案ちょうどにする（提案が無い・無限のときは
/// 中身の長さ）。中身には同じ提案を渡し、左上に置く。`padding` の内側に掛けると padding が縮まないので、padding の外（枠の段）に
/// 掛ける（Compose の制約と同じく、中身は 0 まで縮む）。
private struct SduiProposedCross: ViewModifier {
    let parentAxis: SduiAxis?

    // 掛けないときは包まない（自前の Layout で包むと、何も描かないノード（EmptyView）も枠を持って描かれてしまう）。
    // 切り替わるのは項目の有無・大きさの指定が変わったときだけで、そのときは中身も描き直す。
    @ViewBuilder
    func body(content: Content) -> some View {
        if let parentAxis {
            Frame(parentAxis: parentAxis) { content }
        } else {
            content
        }
    }

    private struct Frame: Layout {
        let parentAxis: SduiAxis

        func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
            guard let child = subviews.first else { return .zero }
            let size = child.sizeThatFits(proposal)
            if parentAxis == .horizontal {
                guard let height = proposal.height, height.isFinite else { return size }
                return CGSize(width: size.width, height: max(0, height))
            }
            guard let width = proposal.width, width.isFinite else { return size }
            return CGSize(width: max(0, width), height: size.height)
        }

        func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
            subviews.first?.place(at: bounds.origin, anchor: .topLeading, proposal: ProposedViewSize(bounds.size))
        }
    }
}

/// 安全領域を無視して広げる（仕様 12 節の `ignoresSafeArea`）。いちばん外に掛ける（背景も一緒に広げる）。
/// キーボードの分は無視しない（入力欄がキーボードに隠れないように。`.container` だけ）。
private struct IgnoresSafeArea: ViewModifier {
    let edges: SduiSafeAreaEdges?

    @ViewBuilder
    func body(content: Content) -> some View {
        switch edges {
        case nil: content
        case .top?: content.ignoresSafeArea(.container, edges: .top)
        case .bottom?: content.ignoresSafeArea(.container, edges: .bottom)
        case .all?: content.ignoresSafeArea(.container, edges: .vertical)
        }
    }
}

extension SduiStyle {
    /// 上のバーを隠した画面のルートとして、背景を状態バーの帯まで広げるか（仕様 1.4 節。Kotlin の `extendsToStatusBar` と同じ）。
    /// `ignoresSafeArea: top` なら枠ごと広がっているので広げない。角丸・`blur`・`opacity` は枠で切る・層に描くので塗らない。
    var extendsToStatusBar: Bool {
        ignoresSafeArea != .top && ignoresSafeArea != .all && cornerRadii == nil && blur == nil && opacity == nil
    }
}

extension Optional where Wrapped == SduiSafeAreaEdges {
    /// SwiftUI の辺の集まり（`nil` は空）。
    var edgeSet: Edge.Set {
        switch self {
        case .top?: .top
        case .bottom?: .bottom
        case .all?: .vertical
        case nil: []
        }
    }
}

/// 塗り（色・グラデーション）を安全領域の外まで広げる（仕様 12 節の `backgroundIgnoresSafeArea` と、上のバーを隠した画面の
/// ルートの状態バーの帯。仕様 1.4 節）。塗りの形ごと広げるので、グラデーションは広げた範囲全体を 1 つの範囲として塗る。
/// ノードが画面の端（安全領域の線）に接していなければ広がらない。
private struct BackgroundIgnoresSafeArea: ViewModifier {
    let edges: Edge.Set

    @ViewBuilder
    func body(content: Content) -> some View {
        if edges.isEmpty {
            content
        } else {
            content.ignoresSafeArea(.container, edges: edges)
        }
    }
}

/// 文字の色（仕様 12 節）。グラデーションは文字の枠（`Text` の大きさ。広い枠の中で寄せた文字のかたまり）全体に 1 つ掛ける。
/// 色の指定が無ければ環境の色のまま。
private struct SduiTextFill: ViewModifier {
    let color: SduiColor?
    let gradient: SduiGradient?
    /// 色を掛けない（外側の ``SduiTextClip`` が塗る）。
    let skips: Bool
    @Environment(\.layoutDirection) private var layoutDirection

    func body(content: Content) -> some View {
        if skips { content } else { filled(content) }
    }

    @ViewBuilder
    private func filled(_ content: Content) -> some View {
        // 2 色未満はグラデーションにしない（Compose と同じ。JSON の読み方では 2 色以上）。
        if let gradient, gradient.stops.count >= 2 {
            content.foregroundStyle(gradient.swiftUI(rightToLeft: layoutDirection == .rightToLeft))
        } else {
            content.foregroundColor(color?.swiftUI)
        }
    }
}

extension SduiGradient {
    /// グラデーション（仕様 12 節）。線形は `from` から `to` へ、放射状は塗る枠と同じ縦横比の楕円（`EllipticalGradient`。半径は
    /// 枠の幅・高さ × `radius`）。`start` / `end` と放射状の中心の横の位置は、画面の向きで左右を決める。
    func swiftUI(rightToLeft: Bool) -> AnyShapeStyle {
        let stops = stops.map { Gradient.Stop(color: $0.color.swiftUI, location: CGFloat($0.location)) }
        if let radial {
            let center = radial.center(rightToLeft: rightToLeft)
            return AnyShapeStyle(EllipticalGradient(
                stops: stops,
                center: UnitPoint(x: CGFloat(center.x), y: CGFloat(center.y)),
                startRadiusFraction: 0,
                endRadiusFraction: CGFloat(radial.radius)
            ))
        }
        return AnyShapeStyle(LinearGradient(
            stops: stops,
            startPoint: from.unitPoint(rightToLeft: rightToLeft),
            endPoint: to.unitPoint(rightToLeft: rightToLeft)
        ))
    }
}

/// 背景（仕様 12 節）。色かグラデーション。グラデーションの `start` / `end` は画面の向きで左右を決める。
private struct BackgroundFill: View {
    let color: SduiColor?
    let gradient: SduiGradient?
    @Environment(\.layoutDirection) private var layoutDirection

    var body: some View {
        if let gradient {
            Rectangle().fill(gradient.swiftUI(rightToLeft: layoutDirection == .rightToLeft))
        } else {
            color.map(\.swiftUI) ?? Color.clear
        }
    }
}

extension SduiStackAlignment {
    /// 枠の中の点。計算はコア（`point(rightToLeft:)`。共有の表で確かめる）。
    func unitPoint(rightToLeft: Bool) -> UnitPoint {
        let p = point(rightToLeft: rightToLeft)
        return UnitPoint(x: CGFloat(p.x), y: CGFloat(p.y))
    }
}

/// 背景と中身を枠の中でぼかす（仕様 12 節の `blur`）。ぼかしの標準偏差は `blur ÷ 2`（影と同じ）。
private struct Blur: ViewModifier {
    let blur: Double?

    func body(content: Content) -> some View {
        if let blur, blur > 0 {
            // opaque: false で端を透明にぼかす。はみ出しは外側の Clip が切る。
            content.blur(radius: CGFloat(blur / 2), opaque: false)
        } else {
            content
        }
    }
}

/// 背景の下に敷くすりガラス（仕様 12 節の `material`）。
private struct MaterialBackground: ViewModifier {
    let material: SduiMaterial?
    /// 安全領域の外まで広げる辺（`backgroundIgnoresSafeArea`）。
    var edges: Edge.Set = []

    func body(content: Content) -> some View {
        switch material {
        case .ultraThin: content.background(.ultraThinMaterial, ignoresSafeAreaEdges: edges)
        case .thin: content.background(.thinMaterial, ignoresSafeAreaEdges: edges)
        case .regular: content.background(.regularMaterial, ignoresSafeAreaEdges: edges)
        case .thick: content.background(.thickMaterial, ignoresSafeAreaEdges: edges)
        case nil: content
        }
    }
}

/// [enabled] なら枠を読み上げの入れ物にする。掛けるかは ``SduiAccessibilityContainer`` がノードの定義から決める
/// （式の値では変わらないので、付け外しで子が作り直されない）。要素はまとめないので、読み上げる順番と内容は変わらない。
private struct AccessibilityContainer: ViewModifier {
    let enabled: Bool

    func body(content: Content) -> some View {
        if enabled {
            content.accessibilityElement(children: .contain)
        } else {
            content
        }
    }
}

private struct AccessibilityGroupedKey: EnvironmentKey {
    static let defaultValue = false
}

private struct AccessibilityCombinedKey: EnvironmentKey {
    static let defaultValue = false
}

extension EnvironmentValues {
    /// ライブラリが行・カードを 1 つの読み上げの要素にまとめている（`.combine`）か。`sduiAccessibilityGrouped` は `onTap` などでも真になる。
    var sduiAccessibilityCombined: Bool {
        get { self[AccessibilityCombinedKey.self] }
        set { self[AccessibilityCombinedKey.self] = newValue }
    }

    /// 祖先が子孫の読み上げをまとめる・役割を足すか（子孫の枠を読み上げの入れ物にしない。``SduiAccessibilityContainer``）。
    var sduiAccessibilityGrouped: Bool {
        get { self[AccessibilityGroupedKey.self] }
        set { self[AccessibilityGroupedKey.self] = newValue }
    }
}

/// 角丸か `blur` を指定したときだけ切り抜く（どちらも無ければ、枠をはみ出す中身も切らない）。
private struct Clip: ViewModifier {
    let shape: SduiCornerShape
    let enabled: Bool

    func body(content: Content) -> some View {
        if enabled {
            content.clipShape(shape)
        } else {
            content
        }
    }
}

/// 枠の外側に落とす影（仕様 12 節）。CSS の `box-shadow` と同じく、角丸の枠の形の影を枠の外側にだけ描く
/// （背景が半透明でも、枠の内側には影を描かない。中身の形には沿わない）。Compose と同じ形にするため。
private struct BoxShadow: ViewModifier {
    let shadow: SduiShadow?
    let shape: SduiCornerShape
    @Environment(\.layoutDirection) private var layoutDirection

    func body(content: Content) -> some View {
        if let shadow {
            content.background(ShadowLayer(shadow: shadow, shape: shape, rightToLeft: layoutDirection == .rightToLeft))
        } else {
            content
        }
    }
}

private struct ShadowLayer: View {
    let shadow: SduiShadow
    /// 枠の形（角丸の向きは書字方向に合わせてある）。
    let shape: SduiCornerShape
    let rightToLeft: Bool

    var body: some View {
        // x の正は書き終わり側（仕様 12 節）。右から左の画面では左へずらす。
        let x = CGFloat(rightToLeft ? -shadow.x : shadow.x)
        let y = CGFloat(shadow.y)
        // ぼかしの標準偏差は blur の半分（Figma・CSS と同じ）。SwiftUI の radius は標準偏差に当たる。
        let sigma = CGFloat(shadow.blur / 2)
        // 影が届く所（標準偏差の 3 倍とずらしの向き）まで辺ごとに広げた覆いから、枠の形をくり抜いて、外側だけを見せる。
        let spread = sigma * 3 + 1
        // EdgeInsets の leading / trailing は画面の向きに従うので、向きを反転する前の x で決める。
        let along = CGFloat(shadow.x)
        let reach = EdgeInsets(
            top: -(spread + max(0, -y)), leading: -(spread + max(0, -along)),
            bottom: -(spread + max(0, y)), trailing: -(spread + max(0, along))
        )
        // 影を落とす図形そのものは覆いの外の遠く（上）に置き、影だけを元の所へ戻す。図形を枠と同じ所に描くと、角丸の縁の
        // アンチエイリアスの画素に図形の黒がくり抜ききれずに残るため（Compose は図形を描かずに影だけを残す）。
        // 縦で離すのは、横のずらしが画面の向きで反転するかどうかに左右されないため。離す量は、図形が覆いの上端より
        // 上に出きる最小にする（大きく離すと、画面外に作る絵が大きくなる）。
        GeometryReader { proxy in
            let far = proxy.size.height + spread + abs(y) + 1
            shape
                .fill(Color.black)
                .offset(y: -far)
                .shadow(color: shadow.color.swiftUI, radius: sigma, x: x, y: y + far)
                .mask(
                    Rectangle()
                        .padding(reach)
                        .overlay(shape.blendMode(.destinationOut))
                        .compositingGroup()
                )
        }
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }
}

/// 描く位置のずらし（仕様 12 節の `offset`）。並びの大きさは変えず、描く所・押せる所・読み上げの枠を動かす。ノードの押す操作・
/// 読み上げ・`animation` より外、出現の動き・枠を測る目印より内に掛ける（Compose と同じ順）。`.offset(x:)` は書字方向で左右を
/// 返さないので、右から左の画面では符号を返す（x の正は書き終わり側）。
struct SduiOffsetModifier: ViewModifier {
    let offset: SduiOffset?
    @Environment(\.layoutDirection) private var layoutDirection

    @ViewBuilder
    func body(content: Content) -> some View {
        if let offset {
            let sign: CGFloat = layoutDirection == .rightToLeft ? -1 : 1
            content.offset(x: CGFloat(offset.x) * sign, y: CGFloat(offset.y))
        } else {
            content
        }
    }
}

/// 枠線は枠の内側に描く（Compose の border と同じ）。
private struct Border: ViewModifier {
    let shape: SduiCornerShape
    let color: Color
    let width: CGFloat
    let enabled: Bool

    func body(content: Content) -> some View {
        if enabled {
            content.overlay(shape.strokeBorder(color, lineWidth: width))
        } else {
            content
        }
    }
}

private struct AspectRatio: ViewModifier {
    let ratio: Double?
    /// 比の枠の中の置き場所（`sduiStyle` の `alignment` と同じ）。
    let alignment: Alignment

    func body(content: Content) -> some View {
        if let ratio {
            // 中身を伸び縮みする枠に入れてから比の枠に置き、文字などでも枠の大きさが比になるようにする（Compose と同じ）。
            // 枠の大きさはコアの `SduiAspectRatioFit` で決める（`aspectRatio(_:contentMode: .fit)` と同じ決め方で、比で決まる長さを
            // 長さの上限までに抑える）。
            AspectRatioFrame(ratio: ratio) {
                content.frame(maxWidth: .infinity, maxHeight: .infinity, alignment: alignment)
            }
        } else {
            content
        }
    }
}

/// 比の枠（``AspectRatio``）。提案された幅・高さ（無い・無限は決まっていない）から、コアの `SduiAspectRatioFit` で大きさを決め、
/// 中身をその大きさちょうどで左上に置く。
struct AspectRatioFrame: Layout {
    let ratio: Double

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let size = SduiAspectRatioFit.size(ratio: ratio, width: proposal.width.map(Double.init), height: proposal.height.map(Double.init))
        return CGSize(width: size.width, height: size.height)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        for subview in subviews {
            subview.place(at: bounds.origin, anchor: .topLeading, proposal: ProposedViewSize(bounds.size))
        }
    }
}

extension SduiEdgeInsets {
    var swiftUI: EdgeInsets {
        EdgeInsets(top: top, leading: start, bottom: bottom, trailing: end)
    }
}

extension SduiSize {
    var fixed: Double? {
        if case let .fixed(value) = self { return value }
        return nil
    }

    var isFill: Bool {
        if case .fill = self { return true }
        return false
    }
}

extension SduiTextAlign {
    /// 広い枠の中の、文字のかたまりの横の置き場所（仕様 12 節。行どうしの揃えと同じ向きに寄せる）。
    var horizontal: HorizontalAlignment {
        switch self {
        case .start: .leading
        case .center: .center
        case .end: .trailing
        }
    }

    var swiftUI: TextAlignment {
        switch self {
        case .start: .leading
        case .center: .center
        case .end: .trailing
        }
    }
}

extension SduiTextStyle {
    /// 指定なしの文字の大きさ（仕様 13 節。iOS の本文と同じ 17。Compose と同じ値を渡す）。
    static let defaultFontSize: Double = 17

    /// 拡大しないときのフォント（テスト用）。
    var font: Font { font(scale: { $0 }, fonts: [:]) }

    /// 大きさ（指定が無ければ 17）を [scale] で利用者の文字の大きさの設定に合わせる（仕様 13 節）。
    /// 環境のフォント（macOS の本文は 13、アプリが外で掛けた `.font`）には頼らない。`@font/<名前>` は [fonts] から引き、
    /// 登録が無ければ標準の書体で描く（仕様 12 節）。
    func font(scale: (Double) -> Double, fonts: [[Unicode.Scalar]: String] = [:]) -> Font {
        let size = scale(fontSize ?? Self.defaultFontSize)
        var base: Font
        switch fontFamily {
        case .serif: base = .system(size: size, weight: .regular, design: .serif)
        case .monospace: base = .system(size: size, weight: .regular, design: .monospaced)
        case .rounded: base = .system(size: size, weight: .regular, design: .rounded)
        case let .custom(name):
            if let face = fonts[Array(name.unicodeScalars)] {
                // 大きさは scale で拡大済みなので、SwiftUI に重ねて拡大させない。
                base = .custom(face, fixedSize: size)
            } else {
                base = .system(size: size)
            }
        case .system, nil: base = .system(size: size)
        }
        if let fontWeight { base = base.weight(Self.weight(fontWeight)) }
        if italic == true { base = base.italic() }
        return base
    }

    static func weight(_ value: Int) -> Font.Weight {
        switch value {
        case ..<150: .ultraLight
        case ..<250: .thin
        case ..<350: .light
        case ..<450: .regular
        case ..<550: .medium
        case ..<650: .semibold
        case ..<750: .bold
        case ..<850: .heavy
        default: .black
        }
    }
}
/// `maxLines` があるときだけ `lineLimit` を掛ける。`minimumScaleFactor` は `maxLines` があるときだけ（仕様 12 節）。
private struct SduiLineLimit: ViewModifier {
    let maxLines: Int?
    let minimumScaleFactor: Double?
    /// 入りきらない文字を … なしで切るか（`textOverflow`）。
    let clips: Bool
    let clipGradient: AnyShapeStyle?

    func body(content: Content) -> some View {
        if clips {
            content.modifier(SduiTextClip(maxLines: maxLines, gradient: clipGradient))
        } else if let maxLines {
            // 縮める割合は常に掛ける（nil は 1 = 縮めない。外側の指定を受け継がず、値の有無でビューの形を変えない）。
            content.lineLimit(maxLines).minimumScaleFactor(CGFloat(minimumScaleFactor ?? 1))
        } else {
            content
        }
    }
}
#endif
