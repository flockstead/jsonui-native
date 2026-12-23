#if canImport(SwiftUI)
import JsonUICore
import SwiftUI

/// `swipeCards`（仕様 14.4 節）。1 項目を 1 枚のカードとして、`template` を `item`・`index` を足したスコープで描き、
/// いちばん上から `visibleCount` 枚を重ねる。いちばん上のカードは指に付いて動いて傾き、離したときに `JsonUISwipeDeck.decide` で
/// 払い切ったと決めたら、その向きに飛ばしてから `commit` で番号を書いてアクションを実行する（Compose と同じ）。残りが無ければ `empty`。
/// いちばん上の番号は `JsonUISwipeDeck.current` で決める。
///
/// 左右は画面の向き（書字方向で入れ替えない）なので、カードを動かす層は左から右に固定し、カードの中身だけを元の書字方向で描く。
struct JsonUISwipeCardsView: View {
    let node: JsonUINode
    let location: String
    let locals: [String: JsonValue]
    let itemKeys: [String]
    let context: JsonUIRenderContext
    let cards: JsonUIComponent.SwipeCards
    /// `bind` の値から決めたいちばん上の番号。`bind` が無ければ `nil`（番号はこのビューの中で持つ）。
    let boundTop: Int?
    /// 番号を書いてアクションを実行する。書けたか（`bind` が無ければ真）を返す。
    let commit: (JsonUISwipeDirection, JsonUIListEntry) -> Bool

    @Environment(\.layoutDirection) private var layoutDirection
    /// `bind` が無いときの、いちばん上の番号。
    @State private var localTop = 0
    /// 払い終えて `bind` に書いた番号。`bind` の値が変わったら捨てる（描き直しが Store に追いつく前の 1 コマで、
    /// 払ったカードが元の位置に戻って見えないように。Compose と同じ）。
    @State private var pending: Int?
    /// いちばん上のカードの指の動き（画面の向き。右・下が正）。
    @State private var drag: CGSize = .zero
    /// 飛ばしている間は真（次のカードを動かさない）。
    @State private var flying = false
    /// 飛ばし終えるのを待つ処理（画面から消えたら取り消し、払わなかったことにする）。
    @State private var flight: Task<Void, Never>?
    /// iOS 16 で離したときの速さを見積もる、直近の指の位置（時刻と横の動き）。
    @State private var samples: [(time: Date, x: Double)] = []
    /// `swipeCard` から払う口（描き直しの合図にしないので、`@State` の値でなく箱に持つ）。
    @State private var handle = SwipeHandle()

    /// `swipeCard`（仕様 14.4 節）から払う口。出ている間、`id` で画面の表に入れ、払い方は描くたびに今のものにする。
    /// 出ている分岐（空・カード）の数を数え、0 から 1 になったときだけ入れ、1 から 0 になったときだけ外す（分岐が入れ替わるときの
    /// `onAppear`・`onDisappear` の順に左右されず、出た順も変わらない。Compose と同じく 1 回だけ入れる）。
    @MainActor
    final class SwipeHandle {
        let token = UUID()
        var swipe: (@MainActor (JsonUISwipeDirection) -> Bool)?
        var shown = 0
    }

    var body: some View {
        let count = cards.entries.count
        let current = JsonUISwipeDeck.current(bound: boundTop, local: localTop, pending: pending, count: count)
        // 描画中に書くが、描き直しの合図ではない（箱は購読されない）。
        let _ = current >= count || node.slots["template"] == nil ? (handle.swipe = nil) : ()
        Group {
            if current >= count {
                if let empty = node.slots["empty"] {
                    // 入れ物で包み、空の部品が付ける layoutValue（親の並べ方の外にいるので「分け合わない」）を外へ出さない。
                    // 出すと、column の並べ方が swipeCards の「分け合う」の代わりにそれを読み、残りを全部渡して下の子を押し出す（#481）。
                    // 項目が 1 つ以上あるとき（払い切った後も）は、枠をカードの分岐と同じにする（主軸は分け合いの取り分、交わる向きは
                    // 親いっぱい）。小さい空の部品は左上に置き、枠より大きければ枠を広げずにはみ出す（column の中でも row の中でも。
                    // 仕様 14.4 節）。項目が無いときは分け合わないので（list と同じ）、空の部品の大きさを取る。Compose の空の分岐も同じ。
                    ZStack(alignment: .topLeading) {
                        AnyView(JsonUINodeView(node: empty, location: "\(location).empty", locals: locals, itemKeys: itemKeys, context: context))
                    }
                    .modifier(CardFrame(enabled: count > 0))
                }
            } else if let template = node.slots["template"] {
                GeometryReader { geometry in
                    deck(template, current: current, size: geometry.size)
                }
                .environment(\.layoutDirection, .leftToRight)
                .onDisappear {
                    // 飛ばしている途中で消えたら、払わなかったことにする（書かず、アクションも実行しない。Compose と同じ）。
                    flight?.cancel()
                    flight = nil
                    flying = false
                    drag = .zero
                }
            }
        }
        .onChange(of: boundTop) { _ in pending = nil }
        .onAppear {
            guard let id = node.id else { return }
            let handle = handle
            handle.shown += 1
            if handle.shown == 1 { context.model.swipeTargets.register(id, token: handle.token) { handle.swipe?($0) ?? false } }
        }
        .onDisappear {
            guard let id = node.id else { return }
            handle.shown = max(handle.shown - 1, 0)
            if handle.shown == 0 { context.model.swipeTargets.unregister(id, token: handle.token) }
        }
    }

    /// 上から `visibleCount` 枚を、下のカードから順に重ねる。
    private func deck(_ template: JsonUINode, current: Int, size: CGSize) -> some View {
        let shown = Array(cards.entries[current...].prefix(cards.visibleCount))
        let progress = JsonUISwipeDeck.progress(offset: Double(drag.width), width: Double(size.width), threshold: cards.threshold)
        installSwipe(shown.first, width: Double(size.width))
        return ZStack(alignment: .topLeading) {
            ForEach(Array(shown.enumerated().reversed()), id: \.element.id) { depth, entry in
                card(template, entry, depth: depth, progress: progress, size: size)
            }
        }
        .frame(width: size.width, height: size.height, alignment: .topLeading)
    }

    /// 1 枚のカード。いちばん上かどうかで修飾子を付け外しせず、値だけを変える（下のカードが上に来ても中身の状態を保つ）。
    private func card(_ template: JsonUINode, _ entry: JsonUIListEntry, depth: Int, progress: Double, size: CGSize) -> some View {
        let isTop = depth == 0
        let width = Double(size.width)
        let scope = locals.merging(entry.locals) { _, inner in inner }
        return ZStack(alignment: .topLeading) {
            AnyView(JsonUINodeView(
                node: template, location: "\(location).template", locals: scope, itemKeys: itemKeys + [entry.key], context: context
            ))
            .frame(width: size.width, height: size.height, alignment: .topLeading)
            if isTop {
                swipeOverlay("leftOverlay", .left, scope: scope, entry: entry, size: size)
                swipeOverlay("rightOverlay", .right, scope: scope, entry: entry, size: size)
            }
        }
        .environment(\.layoutDirection, layoutDirection)
        .frame(width: size.width, height: size.height, alignment: .topLeading)
        .contentShape(Rectangle())
        .scaleEffect(JsonUISwipeDeck.stackScale(depth: depth, progress: progress))
        .offset(y: JsonUISwipeDeck.stackOffset(depth: depth, progress: progress))
        .rotationEffect(.degrees(isTop ? JsonUISwipeDeck.rotation(offset: Double(drag.width), width: width) : 0))
        .offset(isTop ? drag : .zero)
        .gesture(dragGesture(entry, width: width), including: isTop && !flying ? .all : .subviews)
        .allowsHitTesting(isTop && !flying)
        .zIndex(Double(-depth))
        // いちばん上のカードを 1 つの要素として読み上げ、払う操作を付ける。下のカードは読み上げない。
        // カードの中の枠は読み上げの入れ物にしない（入れ物があると、まとまりが分かれて払う操作が出ない。#472）。
        .environment(\.jsonUIAccessibilityGrouped, true)
        .accessibilityElement(children: .combine)
        .accessibilityHidden(!isTop)
        .accessibilityAction(named: Text(cards.leftLabel)) { if isTop { fly(.left, entry, width: width, from: drag) } }
        .accessibilityAction(named: Text(cards.rightLabel)) { if isTop { fly(.right, entry, width: width, from: drag) } }
    }

    /// `swipeCard` の払い方を、今のいちばん上のカードで差し替える（飛ばしている途中・カードが無ければ払わない）。
    private func installSwipe(_ top: JsonUIListEntry?, width: Double) {
        handle.swipe = { direction in
            // 描いたときのカードが、もう払った番号なら払わない（描き直す前に来たとき）。番号は今の state で見る。
            let count = cards.entries.count
            guard let top, !flying,
                  top.index >= JsonUISwipeDeck.current(bound: boundTop, local: localTop, pending: pending, count: count)
            else { return false }
            fly(direction, top, width: width, from: drag)
            return true
        }
    }

    /// `leftOverlay` / `rightOverlay` を、その向きに動かしている間だけ進み具合の濃さで重ねる。
    @ViewBuilder
    private func swipeOverlay(
        _ slot: String, _ direction: JsonUISwipeDirection, scope: [String: JsonValue], entry: JsonUIListEntry, size: CGSize
    ) -> some View {
        let opacity = JsonUISwipeDeck.overlayOpacity(direction, offset: Double(drag.width), width: Double(size.width), threshold: cards.threshold)
        if let node = node.slots[slot], opacity > 0 {
            AnyView(JsonUINodeView(node: node, location: "\(location).\(slot)", locals: scope, itemKeys: itemKeys + [entry.key], context: context))
                .frame(width: size.width, height: size.height, alignment: .topLeading)
                .opacity(opacity)
                .allowsHitTesting(false)
                .accessibilityHidden(true)
        }
    }

    /// いちばん上のカードを指に付けて動かし、離したら払い切るか戻すかを決める。
    /// 動きは窓の座標で測る（カードの座標で測ると、動かしたカードにつられて動きが揺れる）。
    private func dragGesture(_ entry: JsonUIListEntry, width: Double) -> some Gesture {
        DragGesture(minimumDistance: 10, coordinateSpace: .global)
            .onChanged { value in
                guard !flying else { return }
                drag = value.translation
                samples = Self.recent(samples + [(time: value.time, x: Double(value.translation.width))])
            }
            .onEnded { value in
                guard !flying else { return }
                let velocity = Self.velocity(value, samples: samples)
                samples = []
                if let direction = JsonUISwipeDeck.decide(
                    offset: Double(value.translation.width), velocity: velocity, width: width, threshold: cards.threshold
                ) {
                    fly(direction, entry, width: width, from: value.translation)
                } else {
                    withAnimation(.easeOut(duration: Double(JsonUISwipeDeck.settleMillis) / 1000)) { drag = .zero }
                }
            }
    }

    /// 速さの見積もりに使う直近 0.1 秒の位置だけを残す。
    private static func recent(_ samples: [(time: Date, x: Double)]) -> [(time: Date, x: Double)] {
        guard let last = samples.last else { return [] }
        return samples.filter { last.time.timeIntervalSince($0.time) <= 0.1 }
    }

    /// 離したときの横の速さ（1 秒あたりの pt）。iOS 17 からは `velocity`、それより前は直近 0.1 秒の位置の変化から見積もる。
    private static func velocity(_ value: DragGesture.Value, samples: [(time: Date, x: Double)]) -> Double {
        if #available(iOS 17, macOS 14, tvOS 17, watchOS 10, *), !JsonUIOldOS.forced {
            return Double(value.velocity.width)
        }
        guard let first = samples.first else { return 0 }
        let seconds = value.time.timeIntervalSince(first.time)
        guard seconds > 0 else { return 0 }
        return (Double(value.translation.width) - first.x) / seconds
    }

    /// `direction` へ飛ばし、飛び終えたら番号を進めて `commit` する。縦は今の位置のまま。
    private func fly(_ direction: JsonUISwipeDirection, _ entry: JsonUIListEntry, width: Double, from start: CGSize) {
        guard !flying else { return }
        flying = true
        drag = start
        let millis = JsonUISwipeDeck.flyOutMillis
        withAnimation(.easeOut(duration: Double(millis) / 1000)) {
            drag = CGSize(width: JsonUISwipeDeck.exitOffset(direction, width: width), height: start.height)
        }
        flight = Task { @MainActor in
            try? await Task.sleep(nanoseconds: UInt64(millis) * 1_000_000)
            guard !Task.isCancelled else { return }
            let bound = cards.bind != nil
            var transaction = Transaction()
            transaction.disablesAnimations = true
            // 番号は flying を戻す前に進める（同じフレームで来た swipeCard が、払ったカードをもう一度払わないように）。
            withTransaction(transaction) {
                if bound { pending = entry.index + 1 } else { localTop = entry.index + 1 }
                drag = .zero
                flying = false
            }
            flight = nil
            if !commit(direction, entry), bound {
                withTransaction(transaction) { pending = nil }
            }
        }
    }
}
/// 払い切った後の空の部品の枠（カードの分岐と同じ。最小 0 で、親いっぱい）。[enabled] が偽なら空の部品の大きさのまま。
private struct CardFrame: ViewModifier {
    let enabled: Bool

    @ViewBuilder
    func body(content: Content) -> some View {
        if enabled {
            content.frame(minWidth: 0, maxWidth: .infinity, minHeight: 0, maxHeight: .infinity, alignment: .topLeading)
        } else {
            content
        }
    }
}
#endif
