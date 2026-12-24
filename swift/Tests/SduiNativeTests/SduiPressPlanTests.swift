import XCTest
@testable import SduiNative
import SduiNativeCore

/// `onTap`・`onLongPress` のどのジェスチャを付けるか（仕様 13 節）。SwiftUI に依存しないので Linux でも回る。
final class SduiPressPlanTests: XCTestCase {
    private func plan(
        frame: Bool = true, button: Bool = false, disabled: Bool = false, tap: Bool = false, long: Bool = false, inside: Bool = false,
        menu: Bool = false
    ) -> SduiPressPlan {
        SduiPressPlan.resolve(
            tapsByFrame: frame, isButton: button, disabled: disabled, hasTap: tap, hasLongPress: long, insideLongPress: inside, hasMenu: menu
        )
    }

    func testFrameNodes() {
        XCTAssertEqual(plan(), SduiPressPlan())
        XCTAssertEqual(plan(tap: true), SduiPressPlan(framePressable: true, tap: true))
        // 長押しだけでも枠は押せる（短く押しても何もしない）。
        XCTAssertEqual(plan(long: true), SduiPressPlan(framePressable: true, longPress: true))
        XCTAssertEqual(plan(tap: true, long: true), SduiPressPlan(framePressable: true, tap: true, longPress: true))
    }

    func testButtons() {
        XCTAssertEqual(plan(frame: false, button: true, tap: true), SduiPressPlan())
        XCTAssertEqual(plan(frame: false, button: true, long: true), SduiPressPlan(longPress: true))
        // 押せないボタンは長押しも走らない。
        XCTAssertEqual(plan(frame: false, button: true, disabled: true, long: true), SduiPressPlan())
    }

    /// 入れ子では内側だけが走る: 長押しの中の押せるノードは、長押しを受けて何もしない。
    func testInsideALongPress() {
        XCTAssertEqual(plan(tap: true, inside: true), SduiPressPlan(framePressable: true, tap: true, swallowsLongPress: true))
        XCTAssertEqual(plan(frame: false, button: true, tap: true, inside: true), SduiPressPlan(swallowsLongPress: true))
        // 自分の長押しがあれば、それが走る。
        XCTAssertEqual(plan(long: true, inside: true), SduiPressPlan(framePressable: true, longPress: true))
        // 押せないもの（イベントの無い枠・押せないボタン・入力系など）は、外の長押しを止めない。
        XCTAssertEqual(plan(inside: true), SduiPressPlan())
        XCTAssertEqual(plan(frame: false, button: true, disabled: true, tap: true, inside: true), SduiPressPlan())
        XCTAssertEqual(plan(frame: false, tap: true, inside: true), SduiPressPlan())
    }

    /// menu のあるノードは押すとメニューが開く: onTap・onLongPress は走らせず、外の長押しは止める（押せないボタンは止めない）。
    func testMenus() {
        XCTAssertEqual(plan(tap: true, long: true, menu: true), SduiPressPlan())
        XCTAssertEqual(plan(frame: false, button: true, tap: true, long: true, menu: true), SduiPressPlan())
        XCTAssertEqual(plan(tap: true, long: true, inside: true, menu: true), SduiPressPlan(swallowsLongPress: true))
        XCTAssertEqual(plan(frame: false, button: true, long: true, inside: true, menu: true), SduiPressPlan(swallowsLongPress: true))
        XCTAssertEqual(plan(frame: false, button: true, disabled: true, inside: true, menu: true), SduiPressPlan())
    }
}

#if canImport(SwiftUI)
/// `stack` の下の兄弟へ押す操作を通さないノード（仕様 13 節。Compose の `blocksTapsBelow` と同じ判定）。
final class SduiBlocksTapsBelowTests: XCTestCase {
    private func blocks(_ type: String, _ props: [String: JsonValue] = [:]) -> Bool {
        let component = SduiComponent.resolve(type: type, props: props, location: "props", report: nil)
        let style = SduiStyle.resolve(props, location: "props", theme: nil, report: nil)
        return component.blocksTapsBelow(style: style)
    }

    func testDrawnNodesBlock() {
        for type in ["text", "image", "icon", "divider", "markdown", "html", "progress", "skeleton", "qrCode", "barcode", "table", "chart"] {
            XCTAssertTrue(blocks(type), type)
        }
    }

    func testEmptyContainersPassThrough() {
        for type in ["column", "row", "stack", "spacer"] {
            XCTAssertFalse(blocks(type), type)
        }
        // 自分で押す操作を受けるもの（ボタン・入力・スクロール）は対象にしない。
        for type in ["button", "textField", "scroll"] {
            XCTAssertFalse(blocks(type), type)
        }
        // 枠線だけの枠の内側も通す。
        XCTAssertFalse(blocks("column", ["border": .object(["color": .string("#000000")])]))
    }

    func testFilledContainersBlock() {
        XCTAssertTrue(blocks("column", ["background": .string("#FFFFFF")]))
        XCTAssertTrue(blocks("stack", ["material": .string("thin")]))
        XCTAssertTrue(blocks("row", ["background": .object(["linear": .object(["colors": .array([.string("#000"), .string("#FFF")])])])]))
    }
}
#endif
