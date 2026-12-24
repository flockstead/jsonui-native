import SduiNative
import SwiftUI
import UIKit
import XCTest

/// 使えない入力（仕様 13.1 節）は、ノードの背景・枠線・`padding` を含めて全体を不透明度 0.4 で描く（`button` と同じ）。
/// 前は中身だけを薄くし、ノードの背景は濃いままだった（Compose は背景も薄くしていた）。OS の部品（`switch` の `toggle`・
/// 1 つの値の `slider`）は OS の使えない見た目のままで、背景は薄くしない。Compose の同じ確かめは `SduiDisabledInputTest`。
@MainActor
final class DisabledInputTests: XCTestCase {
    func testDisabledSliderInRangeDimsItsBackground() throws {
        try check("範囲の slider", type: "slider", props: #""min": 0, "max": 10, "range": true"#)
    }

    func testDisabledCalendarDimsItsBackground() throws {
        try check("calendar", type: "calendar", props: #""locale": "ja""#)
    }

    func testDisabledPickerDimsItsBackground() throws {
        try check("picker", type: "picker", props: #""options": [{"value": "a", "label": "A"}]"#)
    }

    func testDisabledDatePickerDimsItsBackground() throws {
        try check("datePicker", type: "datePicker", props: #""placeholder": "日付""#)
    }

    func testDisabledCheckboxDimsItsBackground() throws {
        try check("checkbox", type: "toggle", props: #""label": "同意する", "variant": "checkbox""#)
    }

    /// OS の部品は OS の使えない見た目のまま（ノードの背景は薄くしない。仕様 13.1 節）。
    func testDisabledSystemControlsKeepTheirBackground() throws {
        for (name, type, props) in [("switch", "toggle", #""label": "通知""#), ("slider", "slider", #""min": 0, "max": 10"#)] {
            let disabled = try colors(type: type, props: props, disabled: true)
            XCTAssertGreaterThan(disabled.red, Self.enough, "\(name)（使えない）の背景が薄くなった")
        }
    }

    /// 使えない `textField`（`disabled`・`bind` が無い）は、載せた後も OS の欄が使えないまま（指でもキーボードでも打てない）。
    func testDisabledTextFieldStaysDisabled() throws {
        let window = try show("""
        {"version": 1, "state": {"v": ""},
         "body": {"type": "column", "children": [
           {"type": "textField", "props": {"bind": "v", "placeholder": "使える"}},
           {"type": "textField", "props": {"bind": "v", "placeholder": "使えない", "disabled": true}},
           {"type": "textField", "props": {"placeholder": "bind なし"}}
         ]}}
        """)
        defer { hide(window) }
        func fields(_ view: UIView) -> [UITextField] { ((view as? UITextField).map { [$0] } ?? []) + view.subviews.flatMap(fields) }
        let enabled = Dictionary(fields(window).map { ($0.placeholder ?? "", $0.isEnabled) }) { first, _ in first }
        XCTAssertEqual(enabled, ["使える": true, "使えない": false, "bind なし": false])
    }

    /// 背景がはっきり塗られたと言える画素の数（`padding` 20 の帯だけで、2 倍の絵でこれより十分多い）。
    private static let enough = 400

    /// 使えるときは赤（#FF0000）の背景のまま、使えないときは白の上に 0.4 の赤（#FF9999）になり、赤のままの画素が無い。
    private func check(_ name: String, type: String, props: String) throws {
        let enabled = try colors(type: type, props: props, disabled: false)
        XCTAssertGreaterThan(enabled.red, Self.enough, "\(name)（使える）の背景が赤でない")
        let disabled = try colors(type: type, props: props, disabled: true)
        XCTAssertEqual(disabled.red, 0, "\(name)（使えない）の背景が薄くなっていない")
        XCTAssertGreaterThan(disabled.pale, Self.enough, "\(name)（使えない）の背景が 0.4 の赤でない")
    }

    /// 赤い背景・`padding` 20 の入力を白い地に描き、赤（#FF0000）の画素と、白の上の 0.4 の赤（#FF9999）の画素を数える。
    private func colors(type: String, props: String, disabled: Bool) throws -> (red: Int, pale: Int) {
        let json = """
        {"version": 1, "state": {"v": null},
         "body": {"type": "column", "props": {"width": "fill", "height": "fill", "background": "#FFFFFF"}, "children": [
           {"type": "\(type)",
            "props": {\(props), "bind": "v", "disabled": \(disabled), "width": "fill", "background": "#FF0000", "padding": 20}}
         ]}}
        """
        let window = try show(json)
        defer { hide(window) }
        guard let pixels = ScreenshotFile.pixels(ScreenshotFile.capture(window)) else {
            XCTFail("窓を絵にできない")
            return (0, 0)
        }
        var red = 0
        var pale = 0
        for i in stride(from: 0, to: pixels.bytes.count, by: 4) {
            let r = Int(pixels.bytes[i]), g = Int(pixels.bytes[i + 1]), b = Int(pixels.bytes[i + 2])
            guard r >= 250 else { continue }
            if g <= 5, b <= 5 { red += 1 }
            if abs(g - 153) <= 6, abs(b - 153) <= 6 { pale += 1 }
        }
        return (red, pale)
    }

    /// 画面を窓に出し、描き終わるまで待つ。
    private func show(_ json: String) throws -> UIWindow {
        let document = try SduiDocument.parse(Data(json.utf8))
        guard let scene = UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene }).first else {
            throw XCTSkip("窓の場面が無い（テストはアプリの中で回す）")
        }
        let window = UIWindow(windowScene: scene)
        window.overrideUserInterfaceStyle = .light
        window.rootViewController = UIHostingController(rootView: SduiView(document: document))
        window.makeKeyAndVisible()
        RunLoop.main.run(until: Date().addingTimeInterval(0.5))
        return window
    }

    private func hide(_ window: UIWindow) {
        window.isHidden = true
        window.rootViewController = nil
    }
}
