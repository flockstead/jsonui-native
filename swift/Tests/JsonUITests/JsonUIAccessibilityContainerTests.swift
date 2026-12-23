import XCTest
import JsonUICore
@testable import JsonUI

/// 背景のある枠を読み上げの入れ物にするかの決め方（#472。``JsonUIAccessibilityContainer``）。SwiftUI に依存しないので Linux でも回る。
/// 読み上げの木の形そのものは、サンプルアプリのテスト（`AccessibilityFrameTests`）で見る。
final class JsonUIAccessibilityContainerTests: XCTestCase {
    private typealias Rule = JsonUIAccessibilityContainer

    private func props(_ json: String) throws -> JsonUIBinding {
        JsonUIBinding.compile(try JsonValue.parse(json), location: "props")
    }

    func testBackgroundKeysInPropsMayHaveBackground() throws {
        XCTAssertTrue(Rule.mayHaveBackground(props: try props(##"{"background": "#EEEEEE"}"##), type: "column", theme: nil))
        XCTAssertTrue(Rule.mayHaveBackground(props: try props(##"{"material": "regular"}"##), type: "column", theme: nil))
        XCTAssertTrue(Rule.mayHaveBackground(props: try props(##"{"background": {"linear": {"colors": ["#FF0000", "#0000FF"]}}}"##), type: "row", theme: nil))
        // 名前付きのスタイルは背景を足しうる。
        XCTAssertTrue(Rule.mayHaveBackground(props: try props(##"{"style": "@style/card"}"##), type: "column", theme: nil))
        XCTAssertFalse(Rule.mayHaveBackground(props: try props(##"{"padding": 16, "border": {"width": 1, "color": "#000000"}}"##), type: "column", theme: nil))
        XCTAssertFalse(Rule.mayHaveBackground(props: try props("{}"), type: "column", theme: nil))
    }

    /// 値が式で、今は null でも、キーがあれば背景を持ちうる（式の値で入れ物を付け外ししない）。
    func testBackgroundFromExpressionDependsOnTheKeyNotTheValue() throws {
        XCTAssertTrue(Rule.mayHaveBackground(props: try props(##"{"background": "${state.sel ? '#FF0000' : null}"}"##), type: "column", theme: nil))
        XCTAssertTrue(Rule.mayHaveBackground(props: try props(##"{"background": null}"##), type: "column", theme: nil))
    }

    /// 画面のドキュメントの props は必ずオブジェクトに読まれる（JsonUINode.parseProps）。それ以外の形が来ても、
    /// 入れ物にせず、子孫もまとめる側とみなす（入れ物を足す前と同じ形に寄せる）。
    func testWholePropsExpression() throws {
        let whole = try props(#""${state.props}""#)
        XCTAssertFalse(Rule.mayHaveBackground(props: whole, type: "column", theme: nil))
        XCTAssertTrue(Rule.definesAccessibility(props: whole))
    }

    func testThemeDefaultsDecideBackground() throws {
        let empty = try props("{}")
        // 組み込みの既定: button には背景がある。column には無い。
        XCTAssertTrue(Rule.mayHaveBackground(props: empty, type: "button", theme: nil))
        XCTAssertFalse(Rule.mayHaveBackground(props: empty, type: "column", theme: nil))
        let theme = JsonUITheme(
            styles: ["card": ["background": .string("#EEEEEE")], "plain": ["padding": .number(8)]],
            defaults: ["column": ["card"], "row": ["plain"], "button": []]
        )
        XCTAssertTrue(Rule.mayHaveBackground(props: empty, type: "column", theme: theme))
        XCTAssertFalse(Rule.mayHaveBackground(props: empty, type: "row", theme: theme))
        // テーマの defaults に型のキーがあれば、組み込みの既定の代わりになる（空なら何も重ねない）。
        XCTAssertFalse(Rule.mayHaveBackground(props: empty, type: "button", theme: theme))
    }

    func testAccessibilityKeys() throws {
        for key in ["accessibilityLabel", "accessibilityHint", "accessibilityHidden", "accessibilityHeading"] {
            XCTAssertTrue(Rule.definesAccessibility(props: try props(##"{"\##(key)": "${state.x}"}"##)), key)
        }
        XCTAssertFalse(Rule.definesAccessibility(props: try props(##"{"background": "#EEEEEE", "text": "読み上げ"}"##)))
    }

    func testContainsOnlyPlainBackgroundFrames() {
        XCTAssertTrue(Rule.contains(mayHaveBackground: true, definesAccessibility: false, pressable: false, hasMenu: false, insideGroup: false))
        XCTAssertFalse(Rule.contains(mayHaveBackground: false, definesAccessibility: false, pressable: false, hasMenu: false, insideGroup: false))
        XCTAssertFalse(Rule.contains(mayHaveBackground: true, definesAccessibility: true, pressable: false, hasMenu: false, insideGroup: false))
        XCTAssertFalse(Rule.contains(mayHaveBackground: true, definesAccessibility: false, pressable: true, hasMenu: false, insideGroup: false))
        XCTAssertFalse(Rule.contains(mayHaveBackground: true, definesAccessibility: false, pressable: false, hasMenu: true, insideGroup: false))
        XCTAssertFalse(Rule.contains(mayHaveBackground: true, definesAccessibility: false, pressable: false, hasMenu: false, insideGroup: true))
    }

    func testGroupsDescendants() {
        XCTAssertFalse(Rule.groupsDescendants(definesAccessibility: false, pressable: false, hasMenu: false, insideGroup: false))
        XCTAssertTrue(Rule.groupsDescendants(definesAccessibility: true, pressable: false, hasMenu: false, insideGroup: false))
        XCTAssertTrue(Rule.groupsDescendants(definesAccessibility: false, pressable: true, hasMenu: false, insideGroup: false))
        XCTAssertTrue(Rule.groupsDescendants(definesAccessibility: false, pressable: false, hasMenu: true, insideGroup: false))
        XCTAssertTrue(Rule.groupsDescendants(definesAccessibility: false, pressable: false, hasMenu: false, insideGroup: true))
    }
}
