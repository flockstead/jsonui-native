import XCTest
@testable import JsonUICore

/// `picker` で、今の値と同じ選択肢を選んだときは何も書かない（`select` は `nil`。仕様 13.1 節。`schema/samples/inputs/values.json` の `select`）。
///
/// 共有の表のテスト（`InputTests`）は `select(...) ?? .null` で受けるので、「書かない（`nil`）」と「`null` を書く（`.some(.null)`）」を区別できない。
/// `JsonValue` は `ExpressibleByNilLiteral` なので、`value.strictlyEquals(current) ? nil : value` の `nil` は `.null` に読まれ、
/// 選んでいる選択肢をもう一度選ぶと `null` が書かれて `onChange` が走る（Kotlin は `null` を返して何も書かない）。
final class PickerSelectTests: XCTestCase {
    private func picker(_ values: [JsonValue]) -> JsonUIComponent.Picker {
        JsonUIComponent.Picker(bind: nil, options: values.map { JsonUIComponent.Picker.Option(value: $0, label: "") })
    }

    func testSelectingTheCurrentOptionWritesNothing() {
        let sizes = picker(["s", "m", "l"])
        XCTAssertNil(sizes.select(1, current: "m"), "same value: must be nil (not written), not .some(.null)")
        // 数値は整数・小数を、0 は -0 を区別しない。
        XCTAssertNil(picker([1, 2]).select(0, current: .number(1.0)), "1 is the same as 1.0")
        XCTAssertNil(picker([0, 1]).select(0, current: .number(-0.0)), "0 is the same as -0")
        // 範囲の外の添字は書かない。
        XCTAssertNil(sizes.select(3, current: .null))
        XCTAssertNil(sizes.select(-1, current: .null))
    }

    func testSelectingAnotherOptionWritesItsValue() {
        let sizes = picker(["s", "m", "l"])
        XCTAssertEqual(sizes.select(2, current: "m"), "l")
        XCTAssertEqual(sizes.select(0, current: .null), "s")
    }
}
