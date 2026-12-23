#if canImport(SwiftUI)
import JsonUICore
import SwiftUI
#if canImport(UIKit)
import UIKit
#endif

/// 窓の大きさ（窓の座標。`.global` の枠と比べる）。取れなければ `nil`。
enum JsonUIWindowBounds {
    @MainActor
    static func current() -> CGRect? {
        #if canImport(UIKit) && !os(watchOS)
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        let windows = scenes.flatMap(\.windows)
        return (windows.first { $0.isKeyWindow } ?? windows.first)?.bounds
        #else
        return nil
        #endif
    }
}

/// 中身に渡す、スクロールが見せている範囲（`.global`。バーの裏を除く）。外側のスクロールの範囲と重ねる。
enum JsonUIAppearViewport: Equatable {
    /// スクロールの中ではない（窓全体で判定する）。
    case none
    /// スクロールの中だが、まだ測っていない（判定を待つ。最初のコマで窓全体と比べて、バーの裏で動き終わらないように）。
    case pending
    case rect(CGRect)
}

private struct JsonUIAppearViewportKey: EnvironmentKey {
    static let defaultValue: JsonUIAppearViewport = .none
}

extension EnvironmentValues {
    var jsonUIAppearViewport: JsonUIAppearViewport {
        get { self[JsonUIAppearViewportKey.self] }
        set { self[JsonUIAppearViewportKey.self] = newValue }
    }
}

/// `ScrollView` そのものに付ける（ほかの修飾子より先に）。中身の `appear` に、このスクロールが見せている範囲を渡す
/// （``JsonUIAppearModifier`` が窓と重ねて判定する）。範囲はスクロールの枠から、中身の余白にした分（バーの裏）を除いたもの。
/// バーの裏は、iOS 18 以降はスクロールの実の形（`ScrollGeometry.contentInsets`）から除く（スクロールをガラスのタブのバーの下まで敷く
/// ことがある。#471 と同じ）。それより前は枠をそのまま使う：安全領域の内側に置いたスクロールの枠は、もうバーの分を含まない
/// （`GeometryProxy.safeAreaInsets` は枠の外側の余白なので、引くと 2 重になり、上端の子を見えていないとみなす）。
/// Compose はスクロールが中身を切り取った後の枠（`boundsInWindow`）で同じ範囲を出す。
struct JsonUIAppearViewportModifier: ViewModifier {
    @Environment(\.jsonUIAppearViewport) private var outer
    @State private var frame: CGRect?
    @State private var contentInsets: EdgeInsets?

    func body(content: Content) -> some View {
        insetsReader(content)
            .onGeometryChange(for: CGRect.self, of: { $0.frame(in: .global) }) { frame = $0 }
            .environment(\.jsonUIAppearViewport, combined)
            .environment(\.jsonUIScrollBounds, frame)
    }

    @ViewBuilder
    private func insetsReader(_ content: Content) -> some View {
        #if compiler(>=6.0)
        if #available(iOS 18.0, macOS 15.0, *), !JsonUIOldOS.forced {
            content.onScrollGeometryChange(for: EdgeInsets.self) { $0.contentInsets } action: { _, new in
                contentInsets = new
            }
        } else {
            content
        }
        #else
        content
        #endif
    }

    /// 自分の見せている範囲と外側のスクロールの範囲の重なり。
    private var combined: JsonUIAppearViewport {
        guard let own else { return .pending }
        switch outer {
        case .none: return .rect(own)
        case .pending: return .pending
        case let .rect(outer):
            let both = own.intersection(outer)
            return .rect(both.isNull ? .zero : both)
        }
    }

    private var own: CGRect? {
        guard let frame else { return nil }
        let insets = contentInsets ?? EdgeInsets()
        return CGRect(
            x: frame.minX + insets.leading, y: frame.minY + insets.top,
            width: max(frame.width - insets.leading - insets.trailing, 0), height: max(frame.height - insets.top - insets.bottom, 0)
        )
    }
}

/// `onGeometryChange` で最後に測った値。測り直さずに使い直すために持つ（`@State` の値にすると、測るたびに描き直す）。
/// `onGeometryChange` は値が変わったときしか呼ばないので、消えて同じ枠で出直した（次の画面から戻った・タブを戻した）ときに送り直すのにも使う。
final class JsonUILastMeasured<Value> {
    var value: Value?
}

/// `appear` を書いたノードにだけ ``JsonUIAppearModifier`` を掛ける。書いていないノードには `@State`・環境の購読を作らない
/// （見える範囲の環境はスクロールのたびに変わるので、全部のノードが購読すると、そのたびに全部を描き直す）。
/// `appear` は画面の JSON の値（式ではない）なので、有り無しが変わるのは画面を差し替えたときだけ。
struct JsonUIAppearIfNeeded: ViewModifier {
    let appear: JsonUITransition?
    let key: String
    let model: JsonUIScreenModel

    func body(content: Content) -> some View {
        if let appear {
            content.modifier(JsonUIAppearModifier(appear: appear, key: key, model: model))
        } else {
            content
        }
    }
}

/// ノードの出入りで `appear`・`disappear` を呼ぶ。`observes` が偽なら何も掛けない（data もイベントも無いノード）。
/// `observes` は画面の JSON から決まるので、変わるのは画面を差し替えたときだけ。
struct JsonUINodeLifecycle: ViewModifier {
    let observes: Bool
    let appear: () -> Void
    let disappear: () -> Void

    func body(content: Content) -> some View {
        if observes {
            content.modifier(JsonUIShownLifecycle(appear: appear, disappear: disappear))
        } else {
            content
        }
    }
}

private struct JsonUIRowShownKey: EnvironmentKey {
    static let defaultValue = true
}

extension EnvironmentValues {
    /// 前もって組んだ子（``JsonUIPrebuiltScrollContent``）が見える範囲にあるか。組んだだけで見えていない間は偽
    /// （`onAppear` を出さない。`LazyVStack` が組まない間と同じに扱う）。ほかの所では真。
    var jsonUIRowShown: Bool {
        get { self[JsonUIRowShownKey.self] }
        set { self[JsonUIRowShownKey.self] = newValue }
    }

    /// 前もって組んだ子が、スクロールの枠（バーの裏を含む）と重なっているか（``JsonUIPrebuiltScrollContent``。外では真）。
    /// `LazyVStack` が組む子と同じ範囲で、配置の検査の記録はこれが真の子だけを測る（#1046）。
    var jsonUIRowInBounds: Bool {
        get { self[JsonUIRowInBoundsKey.self] }
        set { self[JsonUIRowInBoundsKey.self] = newValue }
    }

    /// スクロールの枠（`.global`。バーの裏を含む）。スクロールの外・測る前は `nil`（``JsonUIAppearViewportModifier`` が渡す）。
    var jsonUIScrollBounds: CGRect? {
        get { self[JsonUIScrollBoundsKey.self] }
        set { self[JsonUIScrollBoundsKey.self] = newValue }
    }
}

private struct JsonUIRowInBoundsKey: EnvironmentKey {
    static let defaultValue = true
}

private struct JsonUIScrollBoundsKey: EnvironmentKey {
    static let defaultValue: CGRect? = nil
}

/// 描かれていて（`onAppear` から `onDisappear` の間）、かつ ``EnvironmentValues/jsonUIRowShown`` が真の間を「出ている」とみなし、
/// 出たら `appear`、出なくなったら `disappear` を呼ぶ（組むことと見えることを分ける。#1046）。
struct JsonUIShownLifecycle: ViewModifier {
    let appear: () -> Void
    let disappear: () -> Void
    @Environment(\.jsonUIRowShown) private var shown
    @State private var drawn = false
    @State private var fired = false
    /// 今の描画の `appear`・`disappear`（`onChange` の閉包は前の描画の `self` を持つ）。
    @State private var latest = JsonUILastMeasured<(appear: () -> Void, disappear: () -> Void)>()

    func body(content: Content) -> some View {
        let _ = (latest.value = (appear, disappear))
        content
            .onAppear {
                drawn = true
                update(drawn: true, shown: shown)
            }
            .onDisappear {
                drawn = false
                update(drawn: false, shown: shown)
            }
            // 新しい値は引数から取る（iOS 16 の `onChange` の閉包は前の描画の `self` を持つ）。
            .onChange(of: shown) { update(drawn: drawn, shown: $0) }
    }

    private func update(drawn: Bool, shown: Bool) {
        let now = drawn && shown
        guard now != fired else { return }
        fired = now
        if now { latest.value?.appear() } else { latest.value?.disappear() }
    }
}

/// ノードの `appear`（仕様 1.1 節「出現の動き」）。初めて窓の見える範囲に入るまで動き始めの見た目（``JsonUIAppear/start(of:)``）で描き、
/// 入ったら（判定は ``JsonUIAppear/reached(frame:window:)``。スクロールが見せている範囲は ``JsonUIAppear/viewport(frame:visible:window:)``）`appear` の長さと速さの変わり方で元の見た目へ動かす。場所は動かす前から取る。
/// 同じ画面では一度動いたら繰り返さない（画面のモデルに覚える）。「視差効果を減らす」・スクショのテストでは初めから元の見た目で描く。
struct JsonUIAppearModifier: ViewModifier {
    let appear: JsonUITransition?
    /// 画面の中で一意な名前（ノードの場所と項目のキー）。
    let key: String
    let model: JsonUIScreenModel
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var shown = false

    func body(content: Content) -> some View {
        if let appear {
            let done = shown || reduceMotion || JsonUIMotion.pausedForScreenshots || model.appeared.contains(key)
            let pose = done ? JsonUIAppear.Pose.identity : JsonUIAppear.start(of: appear)
            content
                .opacity(pose.opacity)
                .scaleEffect(CGFloat(pose.scale))
                // offset は画面の向きに従う（右から左の画面では x の正が左）。
                .offset(x: CGFloat(pose.offsetX), y: CGFloat(pose.offsetY))
                // 測るのは動かす前の枠（offset は並べ方を変えないので、その外側の背景は元の位置にある）。
                .modifier(JsonUIReachedProbe(enabled: !done) {
                    guard !shown, !model.appeared.contains(key) else { return }
                    model.appeared.insert(key)
                    withAnimation(appear.animation.swiftUI) { shown = true }
                })
        } else {
            content
        }
    }
}

/// 付けたビューが初めて窓の見える範囲に入ったら `onReached` を呼ぶ（判定は ``JsonUIAppear/reached(frame:window:)``。スクロールが
/// 見せている範囲は ``JsonUIAppear/viewport(frame:visible:window:)``）。ノードの `appear` と、グラフの出たときの動き（`animate`）が使う。
/// `enabled` が偽なら測らない。Compose の `jsonUIReachedProbe` と同じ。
struct JsonUIReachedProbe: ViewModifier {
    let enabled: Bool
    let onReached: () -> Void
    @Environment(\.jsonUIAppearViewport) private var viewport
    @State private var last = JsonUILastMeasured<CGRect>()

    func body(content: Content) -> some View {
        content.background {
            if enabled {
                Color.clear
                    .onGeometryChange(for: CGRect.self, of: { $0.frame(in: .global) }) { frame in
                        last.value = frame
                        check(frame, in: viewport)
                    }
                    // 見える範囲だけが変わったときは最後の枠で見直す。枠も同じ更新で変わったときは、上の action が新しい枠で見直す
                    // （こちらが先に古い枠で見ることはあり得るが、そのときの枠は直前まで画面にあった位置なので、見えたとみなしてよい）。
                    // 新しい範囲は引数から取る（`onChange` の閉包は前の描画の `self` を持つ）。
                    .onChange(of: viewport) { viewport in
                        if let frame = last.value { check(frame, in: viewport) }
                    }
            }
        }
    }

    private func check(_ frame: CGRect, in viewport: JsonUIAppearViewport) {
        guard enabled else { return }
        // 窓が取れなければ、枠を窓とみなす（見えたことにする。描かないままにしない。Android と同じ）。
        let window = JsonUIWindowBounds.current().flatMap { $0.isEmpty ? nil : $0 } ?? frame
        // スクロールの外（タブのバーの裏など）にいる間は見えたことにしない（判定は JsonUIAppear.viewport。Android と同じ）。
        let visible: JsonUIAppear.Rect?
        switch viewport {
        case .none: visible = nil
        // 外側のスクロールをまだ測っていない。測ったら onChange(of: viewport) でもう一度見る。
        case .pending: return
        case let .rect(r): visible = Self.overlap(frame, r)
        }
        let shownRange = JsonUIAppear.viewport(frame: Self.rect(frame), visible: visible, window: Self.rect(window))
        guard JsonUIAppear.reached(frame: Self.rect(frame), window: shownRange) else { return }
        onReached()
    }

    /// 枠のうち `viewport` に入っている部分。縦・横を別々に重ね、重ならない向きは長さ 0（CGRect の intersection は長さ 0 の枠で null になる）。
    private static func overlap(_ frame: CGRect, _ viewport: CGRect) -> JsonUIAppear.Rect {
        let minX = max(frame.minX, viewport.minX)
        let minY = max(frame.minY, viewport.minY)
        return JsonUIAppear.Rect(
            x: Double(minX), y: Double(minY),
            width: Double(max(min(frame.maxX, viewport.maxX) - minX, 0)), height: Double(max(min(frame.maxY, viewport.maxY) - minY, 0))
        )
    }

    private static func rect(_ r: CGRect) -> JsonUIAppear.Rect {
        JsonUIAppear.Rect(x: Double(r.minX), y: Double(r.minY), width: Double(r.width), height: Double(r.height))
    }
}
#endif
