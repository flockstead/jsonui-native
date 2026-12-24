#if os(iOS)
import SduiNativeCore
import SwiftUI
import UIKit

/// 並びの中身の後ろに敷く、見えない `UIView`。外側の `UIScrollView` を見つけて長押しを 1 つだけ付ける（SwiftUI の長押し＋ドラッグは、
/// iOS 16・17 で `ScrollView` のスクロールを止める。並びの側に付けるので、つかんだ行が画面の外へ流れて消えても続く）。
struct SduiReorderProbe: UIViewRepresentable {
    let box: SduiReorderBox
    let reorder: SduiReorder
    let entries: [SduiListEntry]
    let spacing: Double

    func makeCoordinator() -> SduiReorderDriver { SduiReorderDriver(box: box) }

    func makeUIView(context: Context) -> SduiReorderProbeView {
        let view = SduiReorderProbeView()
        view.isUserInteractionEnabled = false
        view.driver = context.coordinator
        return view
    }

    func updateUIView(_ view: SduiReorderProbeView, context: Context) {
        let changed = box.entries != entries
        box.show(entries, reorder: reorder, spacing: spacing)
        // 動かしている間に項目が替わったら、届いた並びを優先して取り消す（自分が書いた値なら続ける）。
        // 描いている最中に描き直しの合図を出さないように、描き終わってから取り消す。
        if changed, box.move != nil {
            let driver = context.coordinator
            Task { @MainActor in driver.entriesChanged() }
        }
    }

    static func dismantleUIView(_ view: SduiReorderProbeView, coordinator: SduiReorderDriver) {
        coordinator.detach()
    }
}

/// 窓に載ったら、外側の `UIScrollView` を探して渡す。
final class SduiReorderProbeView: UIView {
    weak var driver: SduiReorderDriver?

    override func didMoveToWindow() {
        super.didMoveToWindow()
        guard window != nil else {
            driver?.detach()
            return
        }
        var view = superview
        while let current = view {
            if let scroll = current as? UIScrollView {
                driver?.attach(to: scroll, probe: self)
                return
            }
            view = current.superview
        }
    }
}

/// 長押しした行を指に付けて動かし、端で並びを流す。どこに置くか・速さはコア（``SduiListReorder``）が決める。
/// つかんだ行は、写し（スナップショット）を並びの上に置いて動かす（表・コレクションの並べ替えと同じ）。
@MainActor
final class SduiReorderDriver: NSObject, UIGestureRecognizerDelegate {
    private let box: SduiReorderBox
    private weak var scroll: UIScrollView?
    private weak var probe: UIView?
    private var press: UILongPressGestureRecognizer?
    /// 動かしている指。
    private weak var holding: UILongPressGestureRecognizer?
    /// 長押しが受けている指。つかんだら、同じ指を受けているほかの動き（行の押す・スクロール）を取り消す。
    private weak var touch: UITouch?
    /// 動かしている間だけ止めたスクロール（つかむ前から止まっていたなら触らない）。
    private var stoppedPan = false
    /// 離した後、置いた所へ動き終わるまで留めるスクロール量。見えている先頭の行を動かすと、SwiftUI が覚えた項目
    /// （`scrollPosition(id:)`）を追って流すことがあるため。
    private var pinned: CGFloat?
    private var lifted: UIView?
    private var link: CADisplayLink?
    private var lastFrame: CFTimeInterval = 0
    /// 指から、つかんだ行の上端まで。
    private var grab = 0.0
    /// つかんだときの、枠の中の指の位置。
    private var picked = 0.0

    init(box: SduiReorderBox) {
        self.box = box
    }

    func attach(to scroll: UIScrollView, probe: UIView) {
        self.probe = probe
        guard self.scroll !== scroll else { return }
        detach()
        self.scroll = scroll
        self.probe = probe
        let press = UILongPressGestureRecognizer(target: self, action: #selector(pressed(_:)))
        press.delegate = self
        scroll.addGestureRecognizer(press)
        self.press = press
    }

    func detach() {
        finish()
        if let press { press.view?.removeGestureRecognizer(press) }
        press = nil
        scroll = nil
    }

    func entriesChanged() {
        guard box.move != nil, !box.written else { return }
        // 指の動きも終わらせる（pressed(_:) に cancelled が来る）。
        cancelTouches(of: press)
        finish()
    }

    // MARK: 指

    func gestureRecognizerShouldBegin(_ recognizer: UIGestureRecognizer) -> Bool {
        guard lifted == nil, let probe, box.row(at: Double(recognizer.location(in: probe).y)) != nil else { return false }
        return box.reorder?.ready() == true
    }

    func gestureRecognizer(_ recognizer: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool {
        self.touch = touch
        return true
    }

    func gestureRecognizer(_ recognizer: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool {
        true
    }

    @objc private func pressed(_ press: UILongPressGestureRecognizer) {
        switch press.state {
        case .began: begin(press)
        case .changed: follow()
        case .ended: drop()
        case .cancelled, .failed: cancel()
        default: break
        }
    }

    private func begin(_ press: UILongPressGestureRecognizer) {
        guard let scroll, let probe else { return }
        let y = Double(press.location(in: probe).y)
        // 写しは、行を隠す前に撮る。
        guard let frame = box.row(at: y)?.frame else { return }
        let rect = probe.convert(
            CGRect(x: 0, y: frame.lowerBound, width: Double(probe.bounds.width), height: frame.upperBound - frame.lowerBound), to: scroll
        )
        guard let copy = scroll.resizableSnapshotView(from: rect, afterScreenUpdates: false, withCapInsets: .zero),
              let move = box.pickUp(at: y)
        else { return }
        for other in touch?.gestureRecognizers ?? [] where other !== self.press { cancelTouches(of: other) }
        stoppedPan = scroll.panGestureRecognizer.isEnabled
        scroll.panGestureRecognizer.isEnabled = false
        copy.frame = rect
        copy.isUserInteractionEnabled = false
        copy.layer.shadowOpacity = 0.2
        copy.layer.shadowRadius = 8
        copy.layer.shadowOffset = CGSize(width: 0, height: 2)
        scroll.addSubview(copy)
        lifted = copy
        holding = press
        UIView.animate(withDuration: 0.15) { copy.transform = CGAffineTransform(scaleX: 1.02, y: 1.02) }
        UIImpactFeedbackGenerator(style: .medium).impactOccurred()
        grab = y - move.start
        picked = position(in: scroll)
        let link = CADisplayLink(target: self, selector: #selector(tick(_:)))
        link.add(to: .main, forMode: .common)
        lastFrame = 0
        self.link = link
    }

    /// 枠の中の指の位置（見えている範囲の上端が 0。バーなどに隠れた余白は除く）。
    private func position(in scroll: UIScrollView) -> Double {
        guard let holding else { return 0 }
        return Double(holding.location(in: scroll).y - scroll.bounds.minY - scroll.adjustedContentInset.top)
    }

    private func follow() {
        guard let holding, let scroll, let probe, let lifted, box.move != nil else { return }
        let top = Double(holding.location(in: probe).y) - grab
        lifted.center.y = probe.convert(CGPoint(x: 0, y: top), to: scroll).y + lifted.bounds.height / 2
        let visible = probe.convert(scroll.bounds, from: scroll)
        guard visible.minY <= visible.maxY else { return }
        box.drag(top: top, visible: Double(visible.minY) ... Double(visible.maxY))
    }

    /// 端にいる間、並びを流す。
    @objc private func tick(_ link: CADisplayLink) {
        guard let scroll, lifted != nil else { return }
        if let pinned {
            // 離した後に人がスクロールし始めたら、そちらに任せる。
            if scroll.isTracking || scroll.isDragging { self.pinned = nil } else if scroll.contentOffset.y != pinned { scroll.contentOffset.y = pinned }
            return
        }
        let elapsed = lastFrame == 0 ? 0 : link.timestamp - lastFrame
        lastFrame = link.timestamp
        let inset = scroll.adjustedContentInset
        let height = Double(scroll.bounds.height - inset.top - inset.bottom)
        let speed = SduiListReorder.edgeSpeed(at: position(in: scroll), picked: picked, start: 0, end: height)
        guard speed != 0, elapsed > 0 else { return }
        let first = -inset.top
        let last = max(first, scroll.contentSize.height + inset.bottom - scroll.bounds.height)
        let y = min(max(scroll.contentOffset.y + CGFloat(speed * min(elapsed, 0.1)), first), last)
        guard y != scroll.contentOffset.y else { return }
        scroll.contentOffset.y = y
        follow()
    }

    private func drop() {
        guard box.move != nil, lifted != nil else { return finish() }
        follow()
        let target = box.move?.destination(box.frames)
        pinned = scroll?.contentOffset.y
        _ = box.drop()
        // 書かなかったら、つかんだ所へ戻す。
        settle(to: box.written ? target : box.move?.start)
    }

    private func cancel() {
        guard box.move != nil, lifted != nil else { return finish() }
        box.back()
        settle(to: box.move?.start)
    }

    /// 写しを置く所（並びの中身の座標の上端）へ動かし、終わったら本物の行を出す。
    private func settle(to top: Double?) {
        if pinned == nil { stopLink() }
        resumeScroll()
        guard let lifted, let scroll, let probe, let top else { return finish() }
        let y = probe.convert(CGPoint(x: 0, y: top), to: scroll).y + lifted.bounds.height / 2
        UIView.animate(withDuration: 0.2) {
            lifted.transform = .identity
            lifted.center.y = y
            lifted.layer.shadowOpacity = 0
        } completion: { [weak self] _ in
            // 動いている間に別の行をつかむことはない（gestureRecognizerShouldBegin）。
            self?.finish()
        }
    }

    private func finish() {
        stopLink()
        resumeScroll()
        pinned = nil
        lifted?.removeFromSuperview()
        lifted = nil
        box.end()
    }

    private func stopLink() {
        link?.invalidate()
        link = nil
    }

    private func resumeScroll() {
        if stoppedPan { scroll?.panGestureRecognizer.isEnabled = true }
        stoppedPan = false
    }

    /// 受け取り中の指を取り消す（使える状態は変えない）。
    private func cancelTouches(of recognizer: UIGestureRecognizer?) {
        guard let recognizer, recognizer.isEnabled else { return }
        recognizer.isEnabled = false
        recognizer.isEnabled = true
    }
}
#endif
