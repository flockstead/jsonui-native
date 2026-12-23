#if canImport(SwiftUI)
import JsonUICore
import SwiftUI

/// 下から並べる縦の `list`（`anchor: "bottom"`。仕様 14.1 節）で、SwiftUI から届く材料をコアの ``JsonUIBottomAnchor`` へ渡し、
/// 返った動きを「下端の印へ動かす（アニメーションの有無）」に直す。SwiftUI に触らない純粋な型（テストで直に確かめる）。
///
/// - コアの `layout` を呼ぶのは、項目が変わった（``entries(last:count:now:)``）・見える高さか余白（キーボード）が変わった
///   （``measured(_:now:)``）・末尾の項目の高さが変わった（``lastRow(key:height:now:)``）ときだけ。中身の長さの変化では呼ばない
///   （Lazy の並びは、スクロールの途中で描いていない項目の高さを見積もり直すので、そのたびに下端へ引き戻さない）。
/// - 位置だけが変わったときは、ユーザーのスクロールなら `scrolled`。ユーザーのスクロールかは、iOS 18 以降はスクロールの
///   段階（``scrollPhase(user:touching:animating:now:)``）で分かる。分からない（iOS 16・17）ときは、ここで動かした直後
///   （``settle``）を除いてユーザーのものとする。
/// - プログラムで動かしている間（JSON の `scrollTo`＝``programmaticMove(animated:now:)``、iOS 18 以降はステータスバーのタップなど
///   ここで動かしていないアニメーション）は、位置を渡さず、`layout` も保留する。動き終わったら（``tick(now:)``）、止まった位置を
///   1 回だけ `scrolled` に渡し、保留した `layout` を呼ぶ（下端への `scrollTo` は追い直し、上端・項目への `scrollTo` は追うのをやめる）。
/// - アニメーションで下端へ動かしている間に末尾の項目が伸びたら、動かし終わってから 1 回だけ `layout` を呼ぶ（伸びるたびに動かし直さない）。
struct JsonUIBottomAnchorDriver {
    /// スクロールの形。`offset` は上端からのスクロール量、`content` は中身の長さ（余白を含む）、`viewport` は見える長さ、
    /// `insets` は上下の余白（安全領域・キーボード）の和（pt）。
    struct Geometry: Equatable {
        var offset: Double
        var content: Double
        var viewport: Double
        var insets: Double = 0
    }

    /// 下端の印へ動かす。
    enum Move: Equatable {
        case scroll(animated: Bool)
    }

    /// アニメーションで動かす長さ（秒。`scrollTo` と同じ）。
    static let animation = Double(JsonUIScrollRequest.animationMillis) / 1000
    /// ここで動かした後、位置の変化をユーザーのものとみなさない長さ（秒。ユーザーのスクロールか分からないときだけ使う）。
    /// プログラムで動かした後、止まった位置を測り終えるのを待つ長さも同じ。
    static let settle = 0.1
    /// 初めて下端へ動かしてから、下端に合わせ終えたことを測れなくても、合わせ終えたとみなす長さ（秒）。
    static let placementLimit = 0.5

    private(set) var anchor = JsonUIBottomAnchor()
    private(set) var geometry: Geometry?
    private var last: String?
    private var count = 0
    /// 末尾の項目のキー（Unicode スカラーの並び）と、測った高さ。
    private var lastHeight: (key: [Unicode.Scalar], height: Double)?
    /// 指で触っている。
    private var touching = false
    /// ユーザーがスクロールしている最中か（iOS 18 以降のスクロールの段階から。分からなければ `nil`）。
    private var userScrolling: Bool?
    /// アニメーションで下端へ動かし終わる時刻。
    private var animatingUntil = -Double.infinity
    /// ここで動かした分の位置の変化が届き終わる時刻。
    private var movingUntil = -Double.infinity
    /// JSON の `scrollTo` で動かし終わる時刻（止まった位置を測り終えるまでを含む）。
    private var programmaticUntil = -Double.infinity
    /// ここで動かしていないアニメーション（ステータスバーのタップ・アニメーションの `scrollTo`）が動いている（iOS 18 以降）。
    private var systemMoving = false
    /// スクロールの段階がアニメーションだった（iOS 18 以降）。
    private var phaseAnimating = false
    /// プログラムで動かし終わったら、止まった位置を `scrolled` に渡す。
    private var settlePending = false
    /// 動かし終わったら `layout` を呼ぶ。
    private var layoutPending = false
    /// 初めて下端へ動かした時刻（まだなら `nil`）。
    private var placingSince: Double?
    /// 開いたときに下端へ合わせ終えた（``holdsStart(now:)``）。
    private var placed = false

    /// プログラムで動かしている最中か。
    private func programMoving(_ now: Double) -> Bool {
        now < programmaticUntil || systemMoving
    }

    /// 項目が変わった（出たときも）。`last` は末尾の項目のキー、`count` は項目の数。
    mutating func entries(last: String?, count: Int, now: Double) -> Move? {
        self.last = last
        self.count = count
        if count > 0, programMoving(now) {
            layoutPending = true
            return nil
        }
        return layout(now: now)
    }

    /// スクロールの形を測った。
    mutating func measured(_ next: Geometry, now: Double) -> Move? {
        let previous = geometry
        geometry = next
        notePlacement(now: now)
        guard let previous else { return count > 0 && !programMoving(now) ? layout(now: now) : nil }
        let resized = abs(next.viewport - previous.viewport) > 0.5 || abs(next.insets - previous.insets) > 0.5
        if programMoving(now) {
            if resized { layoutPending = true }
            return nil
        }
        // ユーザーのスクロールは、大きさの変化より先に渡す（下端から離れたのを、layout より先に覚える）。
        // 分からないときは、ここで動かした直後と、見える高さが変わったとき（キーボードで位置もずれる）の位置の変化を、
        // ユーザーのものとしない。中身の長さだけが変わった（末尾が伸びた・見積もり直した）ときは、位置が動いていなければ渡さない。
        let byUser = userScrolling ?? (!resized && now >= movingUntil)
        if abs(next.offset - previous.offset) > 0.5, byUser {
            anchor.scrolled(offset: next.offset, content: next.content, viewport: next.viewport)
        }
        return resized ? layout(now: now) : nil
    }

    /// 末尾の項目（キー `key`）の高さを測った。同じ項目の高さが変わったら `layout`（足したばかりの項目の最初の高さでは呼ばない）。
    mutating func lastRow(key: String, height: Double, now: Double) -> Move? {
        let scalars = Array(key.unicodeScalars)
        guard let previous = lastHeight, previous.key == scalars else {
            lastHeight = (scalars, height)
            return nil
        }
        guard abs(previous.height - height) > 0.5 else { return nil }
        lastHeight = (scalars, height)
        if programMoving(now) || now < animatingUntil {
            layoutPending = true
            return nil
        }
        return layout(now: now)
    }

    /// スクロールの段階が変わった（iOS 18 以降）。`user` はユーザーが動かしている（慣性を含む）、`touching` は指で触っている、
    /// `animating` はアニメーションで動いている。
    mutating func scrollPhase(user: Bool, touching: Bool, animating: Bool, now: Double) -> Move? {
        // ユーザーのスクロールが止まった: 止まった位置を 1 回だけ渡す（触っている間に中身だけが伸びて、位置は動かずに
        // 下端から離れたときも、離れたことを覚える）。
        if userScrolling == true, !user, let geometry {
            anchor.scrolled(offset: geometry.offset, content: geometry.content, viewport: geometry.viewport)
        }
        userScrolling = user
        self.touching = touching
        anchor.dragging(touching)
        if animating {
            phaseAnimating = true
            // ここで動かしたアニメーションでなければ、プログラムの動き（ステータスバーのタップなど）。
            if now >= animatingUntil {
                systemMoving = true
                settlePending = true
            }
            return nil
        }
        if phaseAnimating {
            phaseAnimating = false
            animatingUntil = min(animatingUntil, now)
        }
        systemMoving = false
        return tick(now: now)
    }

    /// ユーザーが指で触り始めた・離した。
    mutating func dragging(_ active: Bool) {
        touching = active
        anchor.dragging(active)
    }

    /// 項目が変わったら、すぐ下端へ動かすか（下端に付いていて、指で触っておらず、プログラムで動かしていない）。
    /// 項目の変化を伝える前でも後でも同じ答えになる（動かしたなら下端にいる。保留したなら、動き終わりに止まった位置で決める）。
    /// 前に項目が入っても位置を保つ処理（``JsonUIKeepPosition``）が、下端へ動かすほうに任せるかを決めるのに使う。
    func followsEntries(now: Double) -> Bool {
        anchor.atBottom && !touching && !programMoving(now)
    }

    /// JSON の `scrollTo` で動かし始めた。動き終わる（止まった位置を測り終える）時刻を返す。その時刻に ``tick(now:)`` を呼ぶ。
    mutating func programmaticMove(animated: Bool, now: Double) -> Double {
        programmaticUntil = max(programmaticUntil, now + (animated ? Self.animation : 0) + Self.settle)
        settlePending = true
        return programmaticUntil
    }

    /// 動かし終わったころに呼ぶ。プログラムの動きが終わっていれば、止まった位置を 1 回だけ渡し、保留した `layout` を呼ぶ。
    mutating func tick(now: Double) -> Move? {
        notePlacement(now: now)
        guard !programMoving(now) else { return nil }
        if settlePending {
            settlePending = false
            if let geometry {
                anchor.scrolled(offset: geometry.offset, content: geometry.content, viewport: geometry.viewport)
            }
        }
        guard layoutPending, now >= animatingUntil else { return nil }
        return layout(now: now)
    }

    /// 先頭に近づいたとき（`onStartReached`）の判定を止めておくか。開いたときに下端へ合わせ終えるまで止める
    /// （合わせる前の最初の描画では先頭の項目が描かれるので、それで読み足さない。Compose は最初から下端に並べる）。
    /// 合わせ終えたのは、初めて下端へ動かした後、ここで動かした分が届き終わってから測った形が下端にあるとき
    /// （見える高さが 0 の形は数えない）か、初めて動かしてから ``placementLimit`` たったとき。項目が無くなって
    /// 作り直すまで、一度合わせ終えたら止めない。
    func holdsStart(now: Double) -> Bool {
        guard !placed else { return false }
        guard let placingSince else { return true }
        return now < placingSince + Self.placementLimit && !placedByGeometry(now: now)
    }

    /// 測った形で、下端に合わせ終えたか。
    private func placedByGeometry(now: Double) -> Bool {
        guard placingSince != nil, now >= movingUntil, let geometry, geometry.viewport > 0 else { return false }
        return JsonUIBottomAnchor.isAtBottom(
            offset: geometry.offset, content: geometry.content, viewport: geometry.viewport
        ) == true
    }

    private mutating func notePlacement(now: Double) {
        if !placed, !holdsStart(now: now) { placed = true }
    }

    private mutating func layout(now: Double) -> Move? {
        layoutPending = false
        let geometry = geometry ?? Geometry(offset: .nan, content: .nan, viewport: .nan)
        let action = anchor.layout(
            last: last, count: count, offset: geometry.offset, content: geometry.content, viewport: geometry.viewport
        )
        switch action {
        case .stay:
            return nil
        case .jump, .follow:
            if placingSince == nil { placingSince = now }
            movingUntil = max(movingUntil, now + Self.settle)
            return .scroll(animated: false)
        case .followAnimated:
            animatingUntil = now + Self.animation
            movingUntil = animatingUntil + Self.settle
            return .scroll(animated: true)
        }
    }
}

/// ``JsonUIBottomAnchorDriver`` の置き場。描き直しの合図にしないので、`@State` の値でなく箱に持つ（`@StateObject` で 1 回だけ作る。
/// 変化を知らせることはない）。
@MainActor
final class JsonUIBottomAnchorBox: ObservableObject {
    private(set) var driver = JsonUIBottomAnchorDriver()
    /// 開いたときに下端へ合わせ終えるたびに 1 つ増える（箱が知らせる変化はこれだけ。項目が無くなって作り直すまでに 1 回）。
    /// 止めていた先頭の判定を、見えている行で伝え直す合図にする（``holdsStart``）。
    @Published private(set) var placements = 0
    /// ``placements`` を増やした。
    private var announced = false
    /// 合わせ終えたかを確かめに起きる予定を立てた。
    private var placementWake = false
    /// iOS 16・17 で中身の位置を測る座標の名前（入れ子の並びと分ける）。
    let space = UUID()
    /// iOS 16・17 で測った、スクロールの枠の大きさと安全領域・中身の枠。
    var frame: (viewport: CGFloat, top: CGFloat, bottom: CGFloat) = (0, 0, 0)
    var content: (minY: CGFloat, height: CGFloat)?
    /// 下端の印へ動かす（``JsonUIBottomAnchorModifier`` が付ける。引数はアニメーションの有無）。
    var scroll: ((Bool) -> Void)?

    /// 項目が変わったら、すぐ下端へ動かすか（``JsonUIBottomAnchorDriver/followsEntries(now:)``）。
    var followsEntries: Bool { driver.followsEntries(now: Self.now) }

    /// 先頭に近づいたときの判定を止めておくか（``JsonUIBottomAnchorDriver/holdsStart(now:)``）。
    var holdsStart: Bool { driver.holdsStart(now: Self.now) }

    /// iOS 16・17: 枠と中身の枠から、スクロールの形を組み立てる（`scrollState` の推し方と同じ）。
    var fallbackGeometry: JsonUIBottomAnchorDriver.Geometry? {
        guard let content, frame.viewport > 0 else { return nil }
        return .init(
            offset: Double(frame.top - content.minY),
            content: Double(content.height + frame.top + frame.bottom),
            viewport: Double(frame.viewport),
            insets: Double(frame.top + frame.bottom)
        )
    }

    /// ドライバに材料を渡し、返った動きどおりに動かす。
    func update(_ step: (inout JsonUIBottomAnchorDriver, Double) -> JsonUIBottomAnchorDriver.Move?) {
        let now = Self.now
        let move = step(&driver, now)
        notePlacement(now: now)
        guard case let .scroll(animated) = move else { return }
        scroll?(animated)
        // 初めて下端へ動かした: 動かした分が届き終わるころと、測れなくても合わせ終えたとみなすころに確かめる。
        if !placementWake {
            placementWake = true
            wake(after: JsonUIBottomAnchorDriver.settle)
            wake(after: JsonUIBottomAnchorDriver.placementLimit)
        }
        // アニメーションの間に保留した layout を、動かし終わったら呼ぶ。
        if animated { wake(after: JsonUIBottomAnchorDriver.animation) }
    }

    /// JSON の `scrollTo` で動かす前に呼ぶ。動き終わったら、止まった位置で下端にいるかを覚え直す。
    func programmaticMove(animated: Bool) {
        let now = Self.now
        let until = driver.programmaticMove(animated: animated, now: now)
        wake(after: until - now)
    }

    /// 項目が無くなった。次に並んだら、初めて並んだときと同じく下端から見せる（測った形も捨てる）。
    func reset() {
        driver = JsonUIBottomAnchorDriver()
        content = nil
        announced = false
        placementWake = false
    }

    /// 合わせ終えたら、1 回だけ ``placements`` を増やす（描き直しの途中で知らせないよう、次の機会に回す）。
    private func notePlacement(now: Double) {
        guard !announced, !driver.holdsStart(now: now) else { return }
        announced = true
        Task { @MainActor [weak self] in self?.placements += 1 }
    }

    private func wake(after seconds: Double) {
        Task { [weak self] in
            do {
                try await Task.sleep(nanoseconds: UInt64(max(seconds, 0) * 1_000_000_000) + 1_000_000)
            } catch {
                // 取り消された（このタスクは取り消さないが、念のため）。動きの判定は次の材料で続く。
                return
            }
            self?.update { driver, now in driver.tick(now: now) }
        }
    }

    static var now: Double { ProcessInfo.processInfo.systemUptime }
}

/// 下から並べる縦の `list` の `ScrollView` に付ける。中身には ``JsonUIBottomAnchorContent``、末尾の項目には
/// ``JsonUIBottomAnchorLastRow`` を付ける。`box` が `nil` なら何もしない（上から並べる・同じ向きの scroll の中）。
struct JsonUIBottomAnchorModifier: ViewModifier {
    let box: JsonUIBottomAnchorBox?
    let lastKey: String?
    let count: Int
    let proxy: ScrollViewProxy
    let owner: String

    private struct Entries: Equatable {
        let last: [Unicode.Scalar]?
        let count: Int
    }

    func body(content: Content) -> some View {
        if let box {
            tracked(content, box: box)
                .onAppear {
                    attach(box)
                    box.update { driver, now in driver.entries(last: lastKey, count: count, now: now) }
                }
                .onChange(of: Entries(last: lastKey.map { Array($0.unicodeScalars) }, count: count)) { entries in
                    attach(box)
                    // 新しい並びは引数から取る（`onChange` の閉包は前の描画の `self` を持つ）。
                    let last = entries.last.map { scalars in
                        var key = String.UnicodeScalarView()
                        key.append(contentsOf: scalars)
                        return String(key)
                    }
                    box.update { driver, now in driver.entries(last: last, count: entries.count, now: now) }
                }
        } else {
            content
        }
    }

    /// 下端の印へ動かす処理を、箱に付ける（`proxy` と持ち主は描き直しても変わらない）。
    private func attach(_ box: JsonUIBottomAnchorBox) {
        let proxy = proxy
        let owner = owner
        box.scroll = { animated in
            JsonUIScrollAnchor.scroll(proxy, owner: owner, to: .bottom, axis: .vertical, animated: animated)
        }
    }

    @ViewBuilder
    private func tracked(_ content: Content, box: JsonUIBottomAnchorBox) -> some View {
        #if compiler(>=6.0)
        if #available(iOS 18.0, macOS 15.0, *), !JsonUIOldOS.forced {
            content
                // 最初のフレームから下端を見せる（中身が短いときは上から並べたまま）。
                .defaultScrollAnchor(.bottom, for: .initialOffset)
                .onScrollGeometryChange(for: JsonUIBottomAnchorDriver.Geometry.self) { geometry in
                    let top = Double(geometry.contentInsets.top)
                    let bottom = Double(geometry.contentInsets.bottom)
                    return .init(
                        offset: Double(geometry.contentOffset.y) + top,
                        content: Double(geometry.contentSize.height) + top + bottom,
                        viewport: Double(geometry.containerSize.height),
                        insets: top + bottom
                    )
                } action: { _, geometry in
                    box.update { driver, now in driver.measured(geometry, now: now) }
                }
                .onScrollPhaseChange { _, phase in
                    box.update { driver, now in
                        driver.scrollPhase(
                            user: phase == .tracking || phase == .interacting || phase == .decelerating,
                            touching: phase == .tracking || phase == .interacting,
                            animating: phase == .animating,
                            now: now
                        )
                    }
                }
        } else {
            fallback(content, box: box)
        }
        #else
        fallback(content, box: box)
        #endif
    }

    /// iOS 16・17: 枠の大きさ・安全領域（キーボードで変わる）と、中身の枠（``JsonUIBottomAnchorContent``）から測る。
    /// 指で触っているか・ステータスバーのタップで動いているかは分からない（触っている間に項目が来たら、下端にいれば動かす。
    /// ステータスバーのタップで動いた分はユーザーのスクロールとして渡す）。
    private func fallback(_ content: Content, box: JsonUIBottomAnchorBox) -> some View {
        content
            .coordinateSpace(name: box.space)
            .onGeometryChange(for: JsonUIBottomAnchorViewport.self) { proxy in
                JsonUIBottomAnchorViewport(
                    height: proxy.size.height, top: proxy.safeAreaInsets.top, bottom: proxy.safeAreaInsets.bottom
                )
            } action: { viewport in
                box.frame = (viewport.height, viewport.top, viewport.bottom)
                Self.measureFallback(box)
            }
    }

    /// iOS 16・17 で測り直した形を渡す。
    static func measureFallback(_ box: JsonUIBottomAnchorBox) {
        guard let geometry = box.fallbackGeometry else { return }
        box.update { driver, now in driver.measured(geometry, now: now) }
    }
}

/// iOS 16・17 で測るスクロールの枠の高さと上下の安全領域（キーボードで変わる）。
struct JsonUIBottomAnchorViewport: Equatable, Sendable {
    let height: CGFloat
    let top: CGFloat
    let bottom: CGFloat
}

/// iOS 16・17 で測る中身の枠の縦の位置と高さ。
struct JsonUIBottomAnchorSpan: Equatable, Sendable {
    let minY: CGFloat
    let height: CGFloat
}

/// 下から並べる縦の `list` の中身に付け、iOS 16・17 で中身の枠を測る（iOS 18 以降はスクロールの実の形を使うので測らない）。
struct JsonUIBottomAnchorContent: ViewModifier {
    let box: JsonUIBottomAnchorBox?

    func body(content: Content) -> some View {
        if let box, !Self.usesScrollGeometry {
            let space = box.space
            // 縦の位置と高さだけを見る（横の位置・幅が変わっても測り直さない）。
            content.onGeometryChange(for: JsonUIBottomAnchorSpan.self) { proxy in
                let frame = proxy.frame(in: .named(space))
                return JsonUIBottomAnchorSpan(minY: frame.minY, height: frame.height)
            } action: { span in
                box.content = (span.minY, span.height)
                JsonUIBottomAnchorModifier.measureFallback(box)
            }
        } else {
            content
        }
    }

    /// スクロールの実の形を測れる（iOS 18 以降）。
    static var usesScrollGeometry: Bool {
        #if compiler(>=6.0)
        if #available(iOS 18.0, macOS 15.0, *), !JsonUIOldOS.forced { return true }
        #endif
        return false
    }
}

/// 下から並べる縦の `list` の末尾の項目に付け、高さを測る（伸びた・縮んだら下端に付け直す）。`box` が `nil` なら何もしない。
struct JsonUIBottomAnchorLastRow: ViewModifier {
    let box: JsonUIBottomAnchorBox?
    let key: String

    func body(content: Content) -> some View {
        if let box {
            content.onGeometryChange(for: CGFloat.self) { $0.size.height } action: { update(box, $0) }
        } else {
            content
        }
    }

    private func update(_ box: JsonUIBottomAnchorBox, _ height: CGFloat) {
        box.update { driver, now in driver.lastRow(key: key, height: Double(height), now: now) }
    }
}
#endif
