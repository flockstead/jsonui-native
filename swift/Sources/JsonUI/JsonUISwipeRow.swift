#if canImport(SwiftUI)
import JsonUICore
import SwiftUI
#if canImport(UIKit)
import UIKit
#endif

/// 一覧で開いている行を 1 つにする（別の行を払い始めたら、開いていた行を閉じる）。縦の `list` ごとに持つ。
@MainActor
final class JsonUISwipeCoordinator: ObservableObject {
    /// 開いている（払っている）行のキー。
    @Published var active: String?
}

/// 縦の `list` の行（`template` のルート）の `swipeActions`（仕様 14.1 節）。行を横に払うと、行の端からボタンを出す。
/// ずれ・落ち着く先・ボタンの幅はコアの ``JsonUISwipeGesture`` が決める。ボタンを押すと行を閉じてから `select` に側と添字を渡し、
/// `fullSwipe` で払い切ったら、すぐに先頭のボタンを渡し、行を払い切った所まで動かし終えてから閉じる。開いている間に行を押すと
/// 閉じるだけ（行の `onTap` は走らない）。読み上げでは、払う代わりに行の操作の一覧から選べる（選ぶと行を閉じる）。
///
/// 見出しは描くたびに、Store の今の値で評価する（`now`・`state` の合図を購読し、見出しが読む値が変わったら描き直す）。
/// 中身の向きは変えずに、外側の枠だけ左から右の向きで置く（ずれ・指の動きを画面の向きのまま扱う）。
struct JsonUISwipeRow<Content: View>: View {
    let actions: JsonUISwipeActions
    /// 行のキー（開いている行を 1 つにするのに使う）。
    let rowKey: String
    /// 見出しを評価する文脈と、行の `item`・`index`。
    let context: JsonUIRenderContext
    let locals: [String: JsonValue]
    /// 見出しを評価するとき `env` を Store の今の値にするか（`env.now` だけを読むときも）。
    let readsEnv: Bool
    /// 行の `swipeActions` の場所（`body.template.swipeActions` など）。
    let location: String
    @ObservedObject var coordinator: JsonUISwipeCoordinator
    @ObservedObject var nowTicker: JsonUIRedrawTicker
    @ObservedObject var envTicker: JsonUIRedrawTicker
    @ObservedObject var stateTicker: JsonUIRedrawTicker
    @ObservedObject var dataTicker: JsonUIRedrawTicker
    let select: (JsonUISwipeSide, Int) -> Void
    @ViewBuilder let content: () -> Content

    @Environment(\.layoutDirection) private var direction
    /// 今のずれ（書き終わりの向きが正。``JsonUISwipeGesture`` と同じ）。
    @State private var offset: Double = 0
    /// 指を置いたときのずれ（落ち着いていたずれ）。
    @State private var settled: Double = 0
    /// 払っている最中か（縦の動きで始まった指は払わない）。
    @State private var tracking: Bool?
    /// 払い切って閉じるのを待っているか（その間は行を押しても閉じるだけ。指では動かさない）。
    @State private var finishing = false
    @State private var width: Double = 0

    private var rtl: Bool { direction == .rightToLeft }

    var body: some View {
        let titles = evaluateTitles()
        content()
            .environment(\.layoutDirection, direction)
            .overlay {
                // 開いている間は、行を押すと閉じるだけにする（行の onTap を走らせない）。
                if settled != 0 || finishing {
                    Color.clear.contentShape(Rectangle()).onTapGesture { close() }
                }
            }
            // ずれと下のボタンは、動いている途中の値で描く（閉じる動きの間もボタンを残す）。
            .modifier(SwipeLayer(offset: offset, rtl: rtl) { revealed in
                SwipeButtons(actions: actions, titles: titles, revealed: revealed, rtl: rtl, direction: direction) { side, index in
                    close()
                    select(side, index)
                }
            })
            .modifier(SwipeGestureModifier(changed: changed, ended: ended, cancelled: cancelled))
            .background(GeometryReader { proxy in
                Color.clear
                    .onAppear { width = proxy.size.width }
                    .onChange(of: proxy.size.width) { width = $0 }
            })
            .environment(\.layoutDirection, .leftToRight)
            .modifier(SwipeAccessibility(actions: actions, titles: titles) { side, index in
                close()
                select(side, index)
            })
            .onChange(of: coordinator.active) { active in
                if active != rowKey, offset != 0 { close() }
            }
    }

    /// 両側のボタンの見出し（Store の今の値で評価する）。
    private func evaluateTitles() -> (leading: [String], trailing: [String]) {
        // 合図を読んで、変わったら描き直す（値は使わない）。
        _ = nowTicker.tick &+ envTicker.tick &+ stateTicker.tick &+ dataTicker.tick
        let scope = context.refreshing(env: readsEnv, state: true, data: true).scope.adding(locals)
        func titles(_ items: [JsonUIMenuItem], _ side: JsonUISwipeSide) -> [String] {
            items.enumerated().map { i, item in
                item.title(in: scope, report: context.report, location: "\(location).\(side.rawValue).\(i)")
            }
        }
        return (titles(actions.leading, .leading), titles(actions.trailing, .trailing))
    }

    /// 書き終わりの向きのずれを、画面の右向きのずれに直す。
    private func physical(_ value: Double) -> Double { rtl ? -value : value }

    /// 指が動いた。`horizontal` は、横に動いたと分かってから始まる指（UIKit の横のパン）か。
    private func changed(_ translation: CGSize, horizontal: Bool) {
        guard !finishing else { return }
        if tracking == nil {
            // 縦の動きで始まった指は払わない（スクロールに任せる）。
            tracking = horizontal || abs(translation.width) > abs(translation.height)
            if tracking == true {
                settled = offset
                if coordinator.active != rowKey { coordinator.active = rowKey }
            }
        }
        guard tracking == true else { return }
        offset = JsonUISwipeGesture.dragged(
            settled + physical(translation.width), leading: actions.leading.count, trailing: actions.trailing.count,
            fullSwipe: actions.fullSwipe, width: width
        )
    }

    /// 指の動きが取り消された（OS が奪った）。離したときと違い、速さで開閉を決めず、払い始める前の位置へ戻す。
    private func cancelled() {
        defer { tracking = nil }
        guard tracking == true, !finishing else { return }
        if settled == 0 {
            close()
        } else {
            withAnimation(Self.animation) { offset = settled }
        }
    }

    private func ended(_ velocity: Double) {
        defer { tracking = nil }
        guard tracking == true, !finishing else { return }
        let settle = JsonUISwipeGesture.settle(
            offset, velocity: physical(velocity), leading: actions.leading.count, trailing: actions.trailing.count,
            fullSwipe: actions.fullSwipe, width: width
        )
        let target = JsonUISwipeGesture.offset(of: settle, leading: actions.leading.count, trailing: actions.trailing.count, width: width)
        switch settle {
        case .closed:
            close()
        case .open:
            settled = target
            withAnimation(Self.animation) { offset = target }
        case let .full(side):
            // 払い切ったら必ず押したことにする（行を消すのはアクションの結果。仕様 14.1 節）。動きは見た目だけ。
            settled = 0
            finishing = true
            select(side, 0)
            withAnimation(Self.animation) { offset = target }
            Task { @MainActor in
                try? await Task.sleep(nanoseconds: UInt64(JsonUISwipeGesture.settleMillis) * 1_000_000)
                finishing = false
                close()
            }
        }
    }

    private func close() {
        settled = 0
        withAnimation(Self.animation) { offset = 0 }
        if coordinator.active == rowKey { coordinator.active = nil }
    }

    /// 落ち着く先へ動かす動き（長さはコアの ``JsonUISwipeGesture/settleMillis``、easeOut。Compose と同じ）。
    private static var animation: Animation {
        .timingCurve(0, 0, 0.58, 1, duration: Double(JsonUISwipeGesture.settleMillis) / 1000)
    }
}

/// 行をずらし、ずらした分の下にボタンを描く。動いている途中の値（`animatableData`）で描くので、閉じる動きの間もボタンが残る。
private struct SwipeLayer<Buttons: View>: ViewModifier, Animatable {
    var offset: Double
    let rtl: Bool
    let buttons: (Double) -> Buttons

    // ViewModifier に付いて型が MainActor になるので、Animatable の要求は nonisolated で満たす（`offset` は Sendable な
    // 値なので、同じモジュールからは隔離なしで読み書きできる）。
    nonisolated var animatableData: Double {
        get { offset }
        set { offset = newValue }
    }

    func body(content: Content) -> some View {
        content
            .offset(x: rtl ? -offset : offset)
            // ボタンは行の枠（ずらす前の枠。高さは行のまま）の下に置く。払っていない間は何も描かず、行の外にはみ出す影も切らない。
            .background { if offset != 0 { buttons(offset) } }
            .modifier(ClipWhileSwiped(active: offset != 0))
    }
}

private struct ClipWhileSwiped: ViewModifier {
    let active: Bool

    func body(content: Content) -> some View {
        // if/else で clipped を付け外しすると、払い始めた瞬間に中身が作り直され、行に付けた UIKit のパンが外れて取り消される
        // （ゆっくり払うと行が開かなかった）。形だけを変え、ビューの構造は変えない。
        content.clipShape(SwipeClip(active: active))
    }
}

/// 払っている間は行の枠、払っていない間は十分に大きい枠（何も切らない。行の外にはみ出す影も残す）。
private struct SwipeClip: Shape {
    var active: Bool

    func path(in rect: CGRect) -> Path {
        Path(active ? rect : rect.insetBy(dx: -100_000, dy: -100_000))
    }
}

/// 片側のボタン。`revealed`（書き終わりの向きが正）が正なら `leading`、負なら `trailing` を出す。幅はコアの
/// ``JsonUISwipeGesture/buttonWidths(count:revealed:fullSwipe:)``、並びは行の端に近い方から JSON の順。外側は左から右の向きなので、
/// 画面の右の端から出す側は並びを逆にする。
private struct SwipeButtons: View {
    let actions: JsonUISwipeActions
    let titles: (leading: [String], trailing: [String])
    let revealed: Double
    let rtl: Bool
    let direction: LayoutDirection
    let press: (JsonUISwipeSide, Int) -> Void
    @Environment(\.jsonUIIcons) private var icons

    var body: some View {
        let side: JsonUISwipeSide = revealed > 0 ? .leading : .trailing
        let items = side == .leading ? actions.leading : actions.trailing
        let names = side == .leading ? titles.leading : titles.trailing
        let widths = JsonUISwipeGesture.buttonWidths(count: items.count, revealed: abs(revealed), fullSwipe: actions.fullSwipe)
        // 画面の左の端から出すか（左から右の言語の leading、右から左の言語の trailing）。
        let fromLeft = (side == .leading) != rtl
        let order = fromLeft ? Array(items.indices) : Array(items.indices.reversed())
        HStack(spacing: 0) {
            ForEach(order, id: \.self) { i in
                button(items[i], title: names.indices.contains(i) ? names[i] : "")
                    .frame(width: widths.indices.contains(i) ? widths[i] : 0)
                    .onTapGesture { press(side, i) }
            }
        }
        // 合計が行の幅を越えても、出す側の端に付ける。
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: fromLeft ? .leading : .trailing)
    }

    /// 1 つのボタン。行の高さいっぱいの色の面に、アイコンと見出しを白で描く（iOS の行の払う操作と同じ色。元に戻せない操作は赤）。
    private func button(_ item: JsonUIMenuItem, title: String) -> some View {
        ZStack {
            (item.role == .destructive ? Color.red : Color.gray)
            VStack(spacing: 4) {
                if let image = image(item.icon) {
                    image.font(.system(size: 18, weight: .semibold))
                }
                Text(verbatim: title)
                    .font(.subheadline.weight(.medium))
                    .lineLimit(1)
            }
            .foregroundColor(.white)
            .padding(.horizontal, 6)
            .environment(\.layoutDirection, direction)
        }
        .frame(maxHeight: .infinity)
        .clipped()
        .contentShape(Rectangle())
        // 読み上げは行の操作の一覧から選ぶ（出ている間だけのボタンは読み上げの並びに入れない。Compose と同じ）。
        .accessibilityHidden(true)
    }

    private func image(_ name: String?) -> Image? {
        guard let name else { return nil }
        // 名前は正規化せず、コードポイントの並びで引く（icon・menu と同じ。仕様 13.5 節）。
        if let app = icons[Array(name.unicodeScalars)] { return app.renderingMode(.template) }
        return JsonUIBuiltInIcons.symbol(for: name).map { Image(systemName: $0) }
    }
}

/// 読み上げでは、払う代わりに行の操作の一覧からボタンを選べるようにする（`leading` の後に `trailing`）。
private struct SwipeAccessibility: ViewModifier {
    let actions: JsonUISwipeActions
    let titles: (leading: [String], trailing: [String])
    let select: (JsonUISwipeSide, Int) -> Void

    func body(content: Content) -> some View {
        let entries = titles.leading.enumerated().map { (JsonUISwipeSide.leading, $0.offset, $0.element) }
            + titles.trailing.enumerated().map { (JsonUISwipeSide.trailing, $0.offset, $0.element) }
        // 行を 1 つの要素にまとめ、その要素に操作を載せる（まとめないと、行の中の要素ごとに分かれて操作が出ない。Compose と同じ）。
        // 行の中の枠は読み上げの入れ物にしない（入れ物があると、まとまりが分かれて操作が出ない。#472）。
        let combined = content.environment(\.jsonUIAccessibilityGrouped, true).accessibilityElement(children: .combine)
        return entries.reduce(AnyView(combined)) { view, entry in
            AnyView(view.accessibilityAction(named: Text(verbatim: entry.2)) { select(entry.0, entry.1) })
        }
    }
}

/// 行を横に払う指の動き。`changed` に指の動き（画面の向き）と、横に動いたと分かってから始まった指か、`ended` に離したときの
/// 横の速さ（pt 毎秒、右が正）を渡す。iOS 18 以降は UIKit の横のパン（横に動き始めたときだけ始まる。縦はスクロールに渡す）、
/// それより前と macOS はスクロールと同時に受け取るドラッグ（縦に動き始めた指は行の側で無視する）。
private struct SwipeGestureModifier: ViewModifier {
    let changed: (CGSize, Bool) -> Void
    let ended: (Double) -> Void
    let cancelled: () -> Void

    func body(content: Content) -> some View {
        #if os(iOS) && compiler(>=6.0)
        if #available(iOS 18.0, *), !JsonUIOldOS.forced {
            content.gesture(HorizontalPan(changed: { changed($0, true) }, ended: ended, cancelled: cancelled))
        } else {
            content.simultaneousGesture(drag)
        }
        #else
        content.simultaneousGesture(drag)
        #endif
    }

    private var drag: some Gesture {
        DragGesture(minimumDistance: 12)
            .onChanged { changed($0.translation, false) }
            .onEnded { value in ended(Self.velocity(value)) }
    }

    /// 離したときの横の速さ。iOS 17・macOS 14 からは測った値、それより前は止まると予想した所までの残りから見積もる。
    private static func velocity(_ value: DragGesture.Value) -> Double {
        if #available(iOS 17.0, macOS 14.0, *), !JsonUIOldOS.forced {
            return Double(value.velocity.width)
        }
        return Double(value.predictedEndTranslation.width - value.translation.width) * 2
    }
}

#if os(iOS) && compiler(>=6.0)
/// 横に動き始めたときだけ始まるパン（縦の動きでは始まらず、スクロールに渡す。iOS の行の払う操作と同じ分け方）。
@available(iOS 18.0, *)
private struct HorizontalPan: UIGestureRecognizerRepresentable {
    let changed: (CGSize) -> Void
    let ended: (Double) -> Void
    let cancelled: () -> Void

    func makeCoordinator(converter: CoordinateSpaceConverter) -> Delegate { Delegate() }

    func makeUIGestureRecognizer(context: Context) -> UIPanGestureRecognizer {
        let pan = UIPanGestureRecognizer()
        pan.delegate = context.coordinator
        return pan
    }

    func handleUIGestureRecognizerAction(_ recognizer: UIPanGestureRecognizer, context: Context) {
        let view = recognizer.view
        switch recognizer.state {
        case .began, .changed:
            let t = recognizer.translation(in: view)
            changed(CGSize(width: t.x, height: t.y))
        case .ended:
            ended(Double(recognizer.velocity(in: view).x))
        case .cancelled, .failed:
            cancelled()
        default:
            break
        }
    }

    @MainActor
    final class Delegate: NSObject, UIGestureRecognizerDelegate {
        func gestureRecognizerShouldBegin(_ recognizer: UIGestureRecognizer) -> Bool {
            guard let pan = recognizer as? UIPanGestureRecognizer else { return true }
            let v = pan.velocity(in: pan.view)
            return abs(v.x) > abs(v.y)
        }
    }
}
#endif
#endif
