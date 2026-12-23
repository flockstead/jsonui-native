import XCTest
import JsonUICore
@testable import JsonUI

/// 読み上げの指定を SwiftUI のどのモディファイアに置き換えるか（仕様 12.1 節・#109）。
/// SwiftUI に依存しないので Linux でも回る。Compose の `JsonUIAccessibilityTest` と同じ場合を見る。
final class JsonUIAccessibilityPlanTests: XCTestCase {
    /// レンダラと同じ順に、コアの `applied(toType:)` を通してから決める。
    private func plan(_ type: String, _ accessibility: JsonUIAccessibility) -> JsonUIAccessibilityPlan {
        JsonUIAccessibilityPlan(accessibility.applied(toType: type), isButton: type == "button" || type == "progress", isImage: type == "image")
    }

    func testNothingSpecifiedLeavesTheViewAlone() {
        XCTAssertEqual(plan("text", JsonUIAccessibility()), JsonUIAccessibilityPlan(element: .unchanged))
        // false は指定なしと同じ。
        XCTAssertEqual(plan("column", JsonUIAccessibility(hidden: false, heading: false)), JsonUIAccessibilityPlan(element: .unchanged))
        // ヒントは button だけなので、ほかの型ではヒントだけの指定は何も掛けない。
        XCTAssertEqual(plan("row", JsonUIAccessibility(hint: "開く")), JsonUIAccessibilityPlan(element: .unchanged))
    }

    func testLabelReplacesDescendantsVerbatim() {
        // 日本語・全角・絵文字・異体字セレクタ・結合文字（NFD）をそのまま読む（正規化しない）。
        for label in ["商品の一覧", "ＳＡＬＥ 50％", "お気に入り ❤️ 😀", "か\u{3099}そう"] {
            XCTAssertEqual(plan("row", JsonUIAccessibility(label: label)), JsonUIAccessibilityPlan(element: .replace(label: label)))
        }
        let nfd = plan("column", JsonUIAccessibility(label: "か\u{3099}"))
        guard case let .replace(label) = nfd.element else { return XCTFail("\(nfd)") }
        XCTAssertEqual(Array(label.unicodeScalars), ["か", "\u{3099}"])
    }

    func testHiddenOverridesEverything() {
        let all = JsonUIAccessibility(label: "閉じる", hint: "画面を閉じます", hidden: true, heading: true)
        for type in ["text", "button", "image", "textField", "row"] {
            XCTAssertEqual(plan(type, all), JsonUIAccessibilityPlan(element: .hidden), type)
        }
    }

    func testButtonKeepsItsElementAndHint() {
        // button はまとめ直さず、ラベルだけを差し替える（押す操作を残す）。
        XCTAssertEqual(
            plan("button", JsonUIAccessibility(label: "カートに追加 🛒", hint: "商品をカートに入れます")),
            JsonUIAccessibilityPlan(element: .keep(label: "カートに追加 🛒"), hint: "商品をカートに入れます")
        )
        // ヒントだけでも要素はそのまま。
        XCTAssertEqual(
            plan("button", JsonUIAccessibility(hint: "開く")),
            JsonUIAccessibilityPlan(element: .keep(label: nil), hint: "開く")
        )
        XCTAssertEqual(
            plan("button", JsonUIAccessibility(label: "送信", hint: "注文を確定します", heading: true)),
            JsonUIAccessibilityPlan(element: .keep(label: "送信"), hint: "注文を確定します", isHeader: true)
        )
        XCTAssertEqual(
            plan("button", JsonUIAccessibility(heading: true)),
            JsonUIAccessibilityPlan(element: .keep(label: nil), isHeader: true)
        )
    }

    func testProgressKeepsItsElementSoTheValueIsRead() {
        // progress も元から 1 つの要素。ラベルで作り直すと「何パーセント」が読まれなくなるので、ラベルだけを差し替える。
        XCTAssertEqual(
            plan("progress", JsonUIAccessibility(label: "アップロード ⬆️")),
            JsonUIAccessibilityPlan(element: .keep(label: "アップロード ⬆️"))
        )
        XCTAssertEqual(plan("progress", JsonUIAccessibility(heading: true)), JsonUIAccessibilityPlan(element: .keep(label: nil), isHeader: true))
    }

    func testHeadingOnlyCombinesDescendants() {
        XCTAssertEqual(plan("text", JsonUIAccessibility(heading: true)), JsonUIAccessibilityPlan(element: .combine, isHeader: true))
        XCTAssertEqual(
            plan("text", JsonUIAccessibility(label: "見出し", heading: true)),
            JsonUIAccessibilityPlan(element: .replace(label: "見出し"), isHeader: true)
        )
    }

    /// 選択中（#1318）。button はまとめ直さずに印を足し、ほかはまとめて印を足す。false・入力では足さない。Compose の `selectedMarksTheNodeAndKeepsTheButton` と同じ場合。
    func testSelectedAddsTheTrait() {
        XCTAssertEqual(
            plan("button", JsonUIAccessibility(label: "星 5 つ", selected: true)),
            JsonUIAccessibilityPlan(element: .keep(label: "星 5 つ"), isSelected: true)
        )
        XCTAssertEqual(plan("button", JsonUIAccessibility(selected: true)), JsonUIAccessibilityPlan(element: .keep(label: nil), isSelected: true))
        XCTAssertEqual(plan("row", JsonUIAccessibility(selected: true)), JsonUIAccessibilityPlan(element: .combine, isSelected: true))
        XCTAssertEqual(
            plan("text", JsonUIAccessibility(heading: true, selected: true)),
            JsonUIAccessibilityPlan(element: .combine, isHeader: true, isSelected: true)
        )
        XCTAssertEqual(plan("button", JsonUIAccessibility(selected: false)), JsonUIAccessibilityPlan(element: .unchanged))
        XCTAssertEqual(plan("toggle", JsonUIAccessibility(selected: true)), JsonUIAccessibilityPlan(element: .unchanged))
        XCTAssertEqual(plan("button", JsonUIAccessibility(hidden: true, selected: true)), JsonUIAccessibilityPlan(element: .hidden))
    }

    func testImageGetsItsTraitBackOnlyWithALabel() {
        XCTAssertEqual(
            plan("image", JsonUIAccessibility(label: "商品の写真")),
            JsonUIAccessibilityPlan(element: .replace(label: "商品の写真"), isImage: true)
        )
        // ラベルが無ければまとめ直さないので、画像の役割は元のまま（足さない）。
        XCTAssertEqual(plan("image", JsonUIAccessibility(heading: true)), JsonUIAccessibilityPlan(element: .combine, isHeader: true))
        // 見出しと画像の役割は両方付く。
        XCTAssertEqual(
            plan("image", JsonUIAccessibility(label: "ロゴ", heading: true)),
            JsonUIAccessibilityPlan(element: .replace(label: "ロゴ"), isHeader: true, isImage: true)
        )
        // image 以外にラベルを付けても画像の役割は足さない。
        XCTAssertFalse(plan("text", JsonUIAccessibility(label: "写真")).isImage)
    }

    func testInputsKeepTheirOwnAccessibility() {
        // 入力はラベル・ヒント・見出しを使わない（入力の読み上げ・操作を消さない）。隠すことだけはできる。
        let all = JsonUIAccessibility(label: "名前", hint: "入力します", heading: true)
        for type in ["textField", "toggle", "picker", "datePicker"] {
            XCTAssertEqual(plan(type, all), JsonUIAccessibilityPlan(element: .unchanged), type)
            XCTAssertEqual(plan(type, JsonUIAccessibility(hidden: true)), JsonUIAccessibilityPlan(element: .hidden), type)
        }
    }
}
