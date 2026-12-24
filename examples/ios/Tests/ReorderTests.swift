import SduiNative
import SwiftUI
import UIKit
import XCTest

/// 縦の `list` の `reorder`（仕様 14.1 節）を本物の `ScrollView` で動かす。Android は `SduiReorderTest` が同じ流れを見る。
/// テストから指は作れないので、並びに付いた長押しの認識に、位置と状態を決めた代わりの指を渡す（つかむまでの長さは OS のもの）。
@MainActor
final class ReorderTests: XCTestCase {
    /// 位置と状態を決められる長押し。
    private final class Finger: UILongPressGestureRecognizer {
        var phase = UIGestureRecognizer.State.possible
        /// 枠（スクロールする範囲の見えている所）の中の位置。
        var point = CGPoint.zero
        weak var scroll: UIScrollView?

        override var state: UIGestureRecognizer.State {
            get { phase }
            set { phase = newValue }
        }

        override func location(in view: UIView?) -> CGPoint {
            guard let scroll else { return .zero }
            let origin = scroll.bounds.origin
            return scroll.convert(CGPoint(x: origin.x + point.x, y: origin.y + scroll.adjustedContentInset.top + point.y), to: view)
        }
    }

    @MainActor
    private final class Log: SduiActionHandler {
        var lines: [String] = []

        func handle(_ action: SduiAction) async -> SduiActionResult {
            guard case let .track(name, _) = action, let text = name.stringValue else { return .notHandled }
            lines.append(text)
            return .handled()
        }
    }

    /// 高さ 50 の行を `count` 個並べ、`body` に、並びと行の位置（画面の座標の上端）を渡す。
    private func show(
        count: Int, height: Int = 300, items: String = "state.rows", extra: String = "", inner: String = "",
        body: (_ scroll: UIScrollView, _ tops: Tops, _ log: Log, _ window: UIWindow) throws -> Void
    ) throws {
        let probe = #"{"type": "probe", "props": {"text": "${item.id}", "width": "fill", "height": 50}}"#
        let template = inner.isEmpty ? probe : #"{"type": "column", "props": {"width": "fill"}, "children": [\#(probe)\#(inner)]}"#
        let rows = (0 ..< count).map { #"{"id": "\#($0)"}"# }.joined(separator: ",")
        let document = try SduiDocument.parse(Data("""
        {"version": 1, "state": {"rows": [\(rows)], "others": [{"id": "0"}, {"id": "1"}]},
         "body": {"type": "list", "props": {"items": "${\(items)}", "key": "id", "reorder": {"bind": "rows", "locale": "ja"}, "width": 300, "height": \(height)},
           \(extra)
           "onReorder": {"type": "track", "name": "${item.id}→${index} ${state.rows[0].id}"},
           "template": \(template)}}
        """.utf8))
        let tops = Tops()
        let log = Log()
        var components = SduiComponents()
        components.register("probe") { node in
            let name = node.props.string("text") ?? ""
            return AnyView(Text(verbatim: "行\(name)").frame(maxWidth: .infinity, maxHeight: .infinity).background(GeometryReader { proxy in
                Color.white.onAppear { tops.values[name] = proxy.frame(in: .global).minY }
                    .onChange(of: proxy.frame(in: .global).minY) { tops.values[name] = $0 }
                    .onDisappear { tops.values[name] = nil }
            }))
        }
        guard let scene = UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene }).first else {
            throw XCTSkip("窓の場面が無い（テストはアプリの中で回す）")
        }
        let window = UIWindow(windowScene: scene)
        window.rootViewController = UIHostingController(rootView: SduiView(document: document).sduiActionHandler(log).sduiComponents(components))
        window.makeKeyAndVisible()
        defer {
            window.isHidden = true
            window.rootViewController = nil
        }
        XCTAssertTrue(DeviceFlowTests.waitUntil(seconds: 10) { tops.values["0"] != nil && press(in: window) != nil }, "並びに長押しが付かない")
        DeviceFlowTests.wait(seconds: 0.3)
        let scroll = try XCTUnwrap(press(in: window)?.view as? UIScrollView)
        try body(scroll, tops, log, window)
    }

    @MainActor
    private final class Tops {
        var values: [String: CGFloat] = [:]
    }

    /// 並び（`UIScrollView`）に付いた、並べ替えの長押し。
    private func press(in view: UIView) -> UILongPressGestureRecognizer? {
        if view is UIScrollView {
            let found = view.gestureRecognizers?.compactMap { $0 as? UILongPressGestureRecognizer }
                .first { $0.delegate?.responds(to: Self.pressed) == true }
            if let found { return found }
        }
        return view.subviews.lazy.compactMap { self.press(in: $0) }.first
    }

    private static let pressed = Selector(("pressed:"))

    private func send(_ finger: Finger, _ phase: UIGestureRecognizer.State, y: CGFloat) throws {
        let scroll = try XCTUnwrap(finger.scroll)
        let driver = try XCTUnwrap(press(in: scroll)?.delegate as? NSObject)
        finger.phase = phase
        finger.point = CGPoint(x: 40, y: y)
        driver.perform(Self.pressed, with: finger)
        DeviceFlowTests.wait(seconds: 0.3)
    }

    /// 長押しがその位置から始まるか（行の上で、並びが `bind` と同じときだけ）。
    private func canBegin(_ finger: Finger, y: CGFloat) -> Bool {
        finger.point = CGPoint(x: 40, y: y)
        guard let scroll = finger.scroll else { return false }
        return press(in: scroll)?.delegate?.gestureRecognizerShouldBegin?(finger) == true
    }

    private func finger(on scroll: UIScrollView) -> Finger {
        let finger = Finger(target: nil, action: nil)
        finger.scroll = scroll
        return finger
    }

    func testDraggingARowWritesTheNewOrderOnce() throws {
        try show(count: 5) { scroll, tops, log, _ in
            let first = try XCTUnwrap(tops.values["0"])
            let finger = finger(on: scroll)
            try send(finger, .began, y: 25)
            try send(finger, .changed, y: 125)
            XCTAssertEqual(log.lines, [], "離す前に書いた")
            try send(finger, .ended, y: 125)
            XCTAssertTrue(DeviceFlowTests.waitUntil(seconds: 4) { !log.lines.isEmpty })
            DeviceFlowTests.wait(seconds: 0.5)
            XCTAssertEqual(log.lines, ["0→2 1"])
            XCTAssertEqual(tops.values["1"] ?? .nan, first, accuracy: 1)
            XCTAssertEqual(tops.values["0"] ?? .nan, first + 100, accuracy: 1)
            XCTAssertTrue(scroll.panGestureRecognizer.isEnabled, "離した後にスクロールできない")
        }
    }

    func testCancellingAndDroppingAtTheSamePlaceWriteNothing() throws {
        try show(count: 5) { scroll, tops, log, _ in
            let first = try XCTUnwrap(tops.values["0"])
            let finger = finger(on: scroll)
            try send(finger, .began, y: 25)
            try send(finger, .changed, y: 125)
            try send(finger, .cancelled, y: 125)
            XCTAssertTrue(DeviceFlowTests.waitUntil(seconds: 4) { self.canBegin(finger, y: 75) }, "取り消した後にもう一度つかめない")
            try send(finger, .began, y: 75)
            try send(finger, .changed, y: 80)
            try send(finger, .ended, y: 80)
            DeviceFlowTests.wait(seconds: 0.5)
            XCTAssertEqual(log.lines, [])
            XCTAssertEqual(tops.values["0"] ?? .nan, first, accuracy: 1)
            XCTAssertTrue(scroll.panGestureRecognizer.isEnabled)
        }
    }

    func testHoldingAtTheEdgeFlowsTheList() throws {
        try show(count: 20) { scroll, _, log, _ in
            let finger = finger(on: scroll)
            try send(finger, .began, y: 25)
            try send(finger, .changed, y: 298)
            // 端にいる間に、並びの最後まで流れる（つかんだ行は画面の外へ出て消えている）。
            XCTAssertTrue(DeviceFlowTests.waitUntil(seconds: 8) { scroll.contentOffset.y >= scroll.contentSize.height - scroll.bounds.height - 1 }, "流れない")
            DeviceFlowTests.wait(seconds: 0.3)
            try send(finger, .ended, y: 298)
            XCTAssertTrue(DeviceFlowTests.waitUntil(seconds: 4) { !log.lines.isEmpty })
            XCTAssertEqual(log.lines, ["0→19 1"])
        }
    }

    func testVoiceOverActionsMoveTheRow() throws {
        let original = try AccessibilitySwitch.isEnabled()
        try AccessibilitySwitch.setEnabled(true)
        defer { try? AccessibilitySwitch.setEnabled(original) }
        try show(count: 3) { _, _, log, window in
            let names: @MainActor (String) -> [String] = { label in
                (UIKitHostingTests.element(labeled: label, in: window)?.accessibilityCustomActions ?? []).map { $0.name }
            }
            XCTAssertTrue(DeviceFlowTests.waitUntil(seconds: 4) { !names("行1").isEmpty }, "行の操作が無い")
            XCTAssertEqual(names("行0"), ["下へ移動"])
            XCTAssertEqual(Set(names("行1")), ["上へ移動", "下へ移動"])
            XCTAssertEqual(names("行2"), ["上へ移動"])
            let action = try XCTUnwrap(UIKitHostingTests.element(labeled: "行1", in: window)?.accessibilityCustomActions?.first { $0.name == "上へ移動" })
            if let handler = action.actionHandler { _ = handler(action) } else { _ = action.target?.perform(action.selector, with: action) }
            XCTAssertTrue(DeviceFlowTests.waitUntil(seconds: 4) { !log.lines.isEmpty })
            XCTAssertEqual(log.lines, ["1→0 1"])
        }
    }

    /// 1 つの要素にまとめた行の中の、文字のリンク（`spans`・`html`）も操作の一覧から開ける。
    func testVoiceOverActionsOpenTheLinksOfTheRow() throws {
        let original = try AccessibilitySwitch.isEnabled()
        try AccessibilitySwitch.setEnabled(true)
        defer { try? AccessibilitySwitch.setEnabled(original) }
        let inner = #"""
        ,{"type": "text", "props": {"spans": [{"text": "続けると"}, {"text": "利用規約", "link": "terms"}]}, "onLink": {"type": "track", "name": "${link}${item.id}"}},
        {"type": "html", "props": {"text": "<a href='https://example.com/'>こちら</a>"}, "onLink": {"type": "track", "name": "${link}"}}
        """#
        try show(count: 2, inner: inner) { _, _, log, window in
            let row: @MainActor () -> NSObject? = {
                UIKitHostingTests.element(in: window) { $0.accessibilityCustomActions?.contains { $0.name == "利用規約" } == true && $0.accessibilityLabel?.contains("行0") == true }
            }
            XCTAssertTrue(DeviceFlowTests.waitUntil(seconds: 4) { row() != nil }, "リンクの操作が無い")
            // 並べ替えの操作も残り、リンクは 1 回ずつ。
            let names = (row()?.accessibilityCustomActions ?? []).map(\.name)
            XCTAssertEqual(names.sorted(), ["利用規約", "こちら", "下へ移動"].sorted())
            for name in ["利用規約", "こちら"] {
                let action = try XCTUnwrap(row()?.accessibilityCustomActions?.first { $0.name == name }, name)
                if let handler = action.actionHandler { _ = handler(action) } else { _ = action.target?.perform(action.selector, with: action) }
            }
            XCTAssertTrue(DeviceFlowTests.waitUntil(seconds: 4) { log.lines.count == 2 })
            XCTAssertEqual(log.lines, ["terms0", "https://example.com/"])
        }
    }

    func testOnlyRowsOfTheSameArrayAreHeld() throws {
        try show(count: 3) { scroll, _, _, _ in
            let finger = finger(on: scroll)
            XCTAssertTrue(canBegin(finger, y: 25))
            XCTAssertFalse(canBegin(finger, y: 200), "行の無い所をつかめる")
        }
        try show(count: 3, items: "state.others") { scroll, _, _, _ in
            XCTAssertFalse(canBegin(finger(on: scroll), y: 25), "bind と違う並びをつかめる")
        }
    }

    /// 見えている先頭の行を下へ動かしても、`onStartReached` の「見ている項目の位置を保つ」で並びが流れない。
    func testMovingTheTopRowKeepsTheScrollPosition() throws {
        let start = #""onStartReached": {"type": "track", "name": "start"},"#
        try show(count: 20, extra: start) { scroll, _, log, _ in
            scroll.setContentOffset(CGPoint(x: 0, y: 200), animated: false)
            DeviceFlowTests.wait(seconds: 0.5)
            let before = scroll.contentOffset.y
            let finger = finger(on: scroll)
            try send(finger, .began, y: 25)
            try send(finger, .changed, y: 145)
            try send(finger, .ended, y: 145)
            XCTAssertTrue(DeviceFlowTests.waitUntil(seconds: 4) { log.lines.contains { $0.contains("→") } })
            DeviceFlowTests.wait(seconds: 0.8)
            XCTAssertEqual(log.lines.filter { $0 != "start" }, ["4→6 0"])
            XCTAssertEqual(scroll.contentOffset.y, before, accuracy: 1)
        }
    }

    /// 動かしている間に画面が消えたら、写しと動きを片づける。
    func testLeavingTheScreenWhileHoldingCleansUp() throws {
        try show(count: 5) { scroll, _, log, window in
            let driver = try XCTUnwrap(press(in: scroll)?.delegate as? NSObject)
            let finger = finger(on: scroll)
            try send(finger, .began, y: 25)
            try send(finger, .changed, y: 125)
            // 動かしている間は持っている（名前を変えたら、下の検査が空振りする前にここで落ちる）。
            XCTAssertTrue(holds("link", in: driver), "動きの合図（CADisplayLink）が始まっていない")
            XCTAssertTrue(holds("lifted", in: driver), "写しが無い")
            window.rootViewController = UIViewController()
            XCTAssertTrue(DeviceFlowTests.waitUntil(seconds: 4) { !holds("link", in: driver) }, "動きの合図（CADisplayLink）が残っている")
            XCTAssertFalse(holds("lifted", in: driver), "写しが残っている")
            XCTAssertNil(press(in: scroll), "長押しが並びに残っている")
            XCTAssertTrue(scroll.panGestureRecognizer.isEnabled, "スクロールが止まったまま")
            XCTAssertEqual(log.lines, [])
        }
    }

    /// `driver` の変数 `name` に値が入っているか。解放されたかでは見ない（`delegate` を読むと自動解放の参照が
    /// テストの終わりまで残り、片づいていても解放されない）。
    private func holds(_ name: String, in driver: NSObject) -> Bool {
        guard let value = Mirror(reflecting: driver).children.first(where: { $0.label == name })?.value else { return false }
        let optional = Mirror(reflecting: value)
        return optional.displayStyle != .optional || !optional.children.isEmpty
    }
}
