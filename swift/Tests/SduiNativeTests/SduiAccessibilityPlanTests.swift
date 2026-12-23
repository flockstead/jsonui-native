import XCTest
import SduiNativeCore
@testable import SduiNative

/// 読み上げの指定を SwiftUI のどのモディファイアに置き換えるか（仕様 12.1 節・#109）。
/// SwiftUI に依存しないので Linux でも回る。Compose の `SduiAccessibilityTest` と同じ場合を見る。
final class SduiAccessibilityPlanTests: XCTestCase {
    /// レンダラと同じ順に、コアの `applied(toType:)` を通してから決める。
    private func plan(_ type: String, _ accessibility: SduiAccessibility) -> SduiAccessibilityPlan {
        SduiAccessibilityPlan(accessibility.applied(toType: type), isButton: type == "button" || type == "progress", isImage: type == "image")
    }

    func testNothingSpecifiedLeavesTheViewAlone() {
        XCTAssertEqual(plan("text", SduiAccessibility()), SduiAccessibilityPlan(element: .unchanged))
        // false は指定なしと同じ。
        XCTAssertEqual(plan("column", SduiAccessibility(hidden: false, heading: false)), SduiAccessibilityPlan(element: .unchanged))
        // ヒントは button だけなので、ほかの型ではヒントだけの指定は何も掛けない。
        XCTAssertEqual(plan("row", SduiAccessibility(hint: "開く")), SduiAccessibilityPlan(element: .unchanged))
    }

    func testLabelReplacesDescendantsVerbatim() {
        // 日本語・全角・絵文字・異体字セレクタ・結合文字（NFD）をそのまま読む（正規化しない）。
        for label in ["商品の一覧", "ＳＡＬＥ 50％", "お気に入り ❤️ 😀", "か\u{3099}そう"] {
            XCTAssertEqual(plan("row", SduiAccessibility(label: label)), SduiAccessibilityPlan(element: .replace(label: label)))
        }
        let nfd = plan("column", SduiAccessibility(label: "か\u{3099}"))
        guard case let .replace(label) = nfd.element else { return XCTFail("\(nfd)") }
        XCTAssertEqual(Array(label.unicodeScalars), ["か", "\u{3099}"])
    }

    func testHiddenOverridesEverything() {
        let all = SduiAccessibility(label: "閉じる", hint: "画面を閉じます", hidden: true, heading: true)
        for type in ["text", "button", "image", "textField", "row"] {
            XCTAssertEqual(plan(type, all), SduiAccessibilityPlan(element: .hidden), type)
        }
    }

    func testButtonKeepsItsElementAndHint() {
        // button はまとめ直さず、ラベルだけを差し替える（押す操作を残す）。
        XCTAssertEqual(
            plan("button", SduiAccessibility(label: "カートに追加 🛒", hint: "商品をカートに入れます")),
            SduiAccessibilityPlan(element: .keep(label: "カートに追加 🛒"), hint: "商品をカートに入れます")
        )
        // ヒントだけでも要素はそのまま。
        XCTAssertEqual(
            plan("button", SduiAccessibility(hint: "開く")),
            SduiAccessibilityPlan(element: .keep(label: nil), hint: "開く")
        )
        XCTAssertEqual(
            plan("button", SduiAccessibility(label: "送信", hint: "注文を確定します", heading: true)),
            SduiAccessibilityPlan(element: .keep(label: "送信"), hint: "注文を確定します", isHeader: true)
        )
        XCTAssertEqual(
            plan("button", SduiAccessibility(heading: true)),
            SduiAccessibilityPlan(element: .keep(label: nil), isHeader: true)
        )
    }

    func testProgressKeepsItsElementSoTheValueIsRead() {
        // progress も元から 1 つの要素。ラベルで作り直すと「何パーセント」が読まれなくなるので、ラベルだけを差し替える。
        XCTAssertEqual(
            plan("progress", SduiAccessibility(label: "アップロード ⬆️")),
            SduiAccessibilityPlan(element: .keep(label: "アップロード ⬆️"))
        )
        XCTAssertEqual(plan("progress", SduiAccessibility(heading: true)), SduiAccessibilityPlan(element: .keep(label: nil), isHeader: true))
    }

    func testHeadingOnlyCombinesDescendants() {
        XCTAssertEqual(plan("text", SduiAccessibility(heading: true)), SduiAccessibilityPlan(element: .combine, isHeader: true))
        XCTAssertEqual(
            plan("text", SduiAccessibility(label: "見出し", heading: true)),
            SduiAccessibilityPlan(element: .replace(label: "見出し"), isHeader: true)
        )
    }

    /// 選択中（#1318）。button はまとめ直さずに印を足し、ほかはまとめて印を足す。false・入力では足さない。Compose の `selectedMarksTheNodeAndKeepsTheButton` と同じ場合。
    func testSelectedAddsTheTrait() {
        XCTAssertEqual(
            plan("button", SduiAccessibility(label: "星 5 つ", selected: true)),
            SduiAccessibilityPlan(element: .keep(label: "星 5 つ"), isSelected: true)
        )
        XCTAssertEqual(plan("button", SduiAccessibility(selected: true)), SduiAccessibilityPlan(element: .keep(label: nil), isSelected: true))
        XCTAssertEqual(plan("row", SduiAccessibility(selected: true)), SduiAccessibilityPlan(element: .combine, isSelected: true))
        XCTAssertEqual(
            plan("text", SduiAccessibility(heading: true, selected: true)),
            SduiAccessibilityPlan(element: .combine, isHeader: true, isSelected: true)
        )
        XCTAssertEqual(plan("button", SduiAccessibility(selected: false)), SduiAccessibilityPlan(element: .unchanged))
        XCTAssertEqual(plan("toggle", SduiAccessibility(selected: true)), SduiAccessibilityPlan(element: .unchanged))
        XCTAssertEqual(plan("button", SduiAccessibility(hidden: true, selected: true)), SduiAccessibilityPlan(element: .hidden))
    }

    func testImageGetsItsTraitBackOnlyWithALabel() {
        XCTAssertEqual(
            plan("image", SduiAccessibility(label: "商品の写真")),
            SduiAccessibilityPlan(element: .replace(label: "商品の写真"), isImage: true)
        )
        // ラベルが無ければまとめ直さないので、画像の役割は元のまま（足さない）。
        XCTAssertEqual(plan("image", SduiAccessibility(heading: true)), SduiAccessibilityPlan(element: .combine, isHeader: true))
        // 見出しと画像の役割は両方付く。
        XCTAssertEqual(
            plan("image", SduiAccessibility(label: "ロゴ", heading: true)),
            SduiAccessibilityPlan(element: .replace(label: "ロゴ"), isHeader: true, isImage: true)
        )
        // image 以外にラベルを付けても画像の役割は足さない。
        XCTAssertFalse(plan("text", SduiAccessibility(label: "写真")).isImage)
    }

    func testInputsKeepTheirOwnAccessibility() {
        // 入力はラベル・ヒント・見出しを使わない（入力の読み上げ・操作を消さない）。隠すことだけはできる。
        let all = SduiAccessibility(label: "名前", hint: "入力します", heading: true)
        for type in ["textField", "toggle", "picker", "datePicker"] {
            XCTAssertEqual(plan(type, all), SduiAccessibilityPlan(element: .unchanged), type)
            XCTAssertEqual(plan(type, SduiAccessibility(hidden: true)), SduiAccessibilityPlan(element: .hidden), type)
        }
    }
}
