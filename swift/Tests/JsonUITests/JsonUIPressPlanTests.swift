import XCTest
@testable import JsonUI
import JsonUICore

/// `onTap`・`onLongPress` のどのジェスチャを付けるか（仕様 13 節）。SwiftUI に依存しないので Linux でも回る。
final class JsonUIPressPlanTests: XCTestCase {
    private func plan(
        frame: Bool = true, button: Bool = false, disabled: Bool = false, tap: Bool = false, long: Bool = false, inside: Bool = false,
        menu: Bool = false
    ) -> JsonUIPressPlan {
        JsonUIPressPlan.resolve(
            tapsByFrame: frame, isButton: button, disabled: disabled, hasTap: tap, hasLongPress: long, insideLongPress: inside, hasMenu: menu
        )
    }

    func testFrameNodes() {
        XCTAssertEqual(plan(), JsonUIPressPlan())
        XCTAssertEqual(plan(tap: true), JsonUIPressPlan(framePressable: true, tap: true))
        // 長押しだけでも枠は押せる（短く押しても何もしない）。
        XCTAssertEqual(plan(long: true), JsonUIPressPlan(framePressable: true, longPress: true))
        XCTAssertEqual(plan(tap: true, long: true), JsonUIPressPlan(framePressable: true, tap: true, longPress: true))
    }

    func testButtons() {
        XCTAssertEqual(plan(frame: false, button: true, tap: true), JsonUIPressPlan())
        XCTAssertEqual(plan(frame: false, button: true, long: true), JsonUIPressPlan(longPress: true))
        // 押せないボタンは長押しも走らない。
        XCTAssertEqual(plan(frame: false, button: true, disabled: true, long: true), JsonUIPressPlan())
    }

    /// 入れ子では内側だけが走る: 長押しの中の押せるノードは、長押しを受けて何もしない。
    func testInsideALongPress() {
        XCTAssertEqual(plan(tap: true, inside: true), JsonUIPressPlan(framePressable: true, tap: true, swallowsLongPress: true))
        XCTAssertEqual(plan(frame: false, button: true, tap: true, inside: true), JsonUIPressPlan(swallowsLongPress: true))
        // 自分の長押しがあれば、それが走る。
        XCTAssertEqual(plan(long: true, inside: true), JsonUIPressPlan(framePressable: true, longPress: true))
        // 押せないもの（イベントの無い枠・押せないボタン・入力系など）は、外の長押しを止めない。
        XCTAssertEqual(plan(inside: true), JsonUIPressPlan())
        XCTAssertEqual(plan(frame: false, button: true, disabled: true, tap: true, inside: true), JsonUIPressPlan())
        XCTAssertEqual(plan(frame: false, tap: true, inside: true), JsonUIPressPlan())
    }

    /// menu のあるノードは押すとメニューが開く: onTap・onLongPress は走らせず、外の長押しは止める（押せないボタンは止めない）。
    func testMenus() {
        XCTAssertEqual(plan(tap: true, long: true, menu: true), JsonUIPressPlan())
        XCTAssertEqual(plan(frame: false, button: true, tap: true, long: true, menu: true), JsonUIPressPlan())
        XCTAssertEqual(plan(tap: true, long: true, inside: true, menu: true), JsonUIPressPlan(swallowsLongPress: true))
        XCTAssertEqual(plan(frame: false, button: true, long: true, inside: true, menu: true), JsonUIPressPlan(swallowsLongPress: true))
        XCTAssertEqual(plan(frame: false, button: true, disabled: true, inside: true, menu: true), JsonUIPressPlan())
    }
}

#if canImport(SwiftUI)
/// `stack` の下の兄弟へ押す操作を通さないノード（仕様 13 節。Compose の `blocksTapsBelow` と同じ判定）。
final class JsonUIBlocksTapsBelowTests: XCTestCase {
    private func blocks(_ type: String, _ props: [String: JsonValue] = [:]) -> Bool {
        let component = JsonUIComponent.resolve(type: type, props: props, location: "props", report: nil)
        let style = JsonUIStyle.resolve(props, location: "props", theme: nil, report: nil)
        return component.blocksTapsBelow(style: style)
    }

    func testDrawnNodesBlock() {
        for type in ["text", "image", "icon", "divider", "markdown", "progress", "skeleton", "qrCode", "barcode", "table", "chart"] {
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
