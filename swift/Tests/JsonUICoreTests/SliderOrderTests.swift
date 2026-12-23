import XCTest
@testable import JsonUICore

/// `slider` の刻みへの合わせ方（仕様 13.1 節）が、位置の順を保つこと（#456）。`min`・`max` が上限（±1e15）で刻みが小数のとき、
/// 刻みの数が 2^53 を超えて倍精度のまま数え、途中の刻みが `max` に合わさって順が逆になり、範囲の `slider` が描くだけで落ちていた。
/// 期待値は合わせ方の細部で変わるので共有の表にはせず、「順を保つ・落ちない」という性質で確かめる（Kotlin の `SliderOrderTest` と同じ）。
final class SliderOrderTests: XCTestCase {
    private func slider(min: Double, max: Double, step: Double, range: Bool) throws -> JsonUIComponent.Slider {
        let props: [String: JsonValue] = ["bind": "v", "min": .number(min), "max": .number(max), "step": .number(step), "range": .bool(range)]
        let collector = IssueCollector()
        guard case let .slider(slider) = JsonUIComponent.resolve(type: "slider", props: props, location: "props", report: collector.report) else {
            return try XCTUnwrap(JsonUIComponent.Slider?.none, "not a slider")
        }
        XCTAssertEqual(collector.issues.map(\.key), [], "the props are inside the documented limits")
        return slider
    }

    /// 大きい位置を合わせた結果が、小さい位置を合わせた結果より小さくならない。
    func testSnapKeepsTheOrderOfTwoPositions() throws {
        let slider = try slider(min: -1e15, max: 1e15, step: 0.1, range: false)
        XCTAssertLessThanOrEqual(slider.snap(999_999_999_999_999.6), slider.snap(999_999_999_999_999.8))
    }

    /// 上限の近くを細かく動かしても、合わせた値は戻らない（いくつかの設定で、`max` の手前の 2000 か所を順に見る）。
    func testSnapIsMonotoneNearTheUpperEnd() throws {
        let settings: [(Double, Double, Double)] = [(-1e15, 1e15, 0.1), (-1e15, 1e15, 0.05), (-1e15, 1e12, 0.1), (-5e14, 5e14, 0.05), (0, 1, 0.1)]
        for (min, max, step) in settings {
            let slider = try slider(min: min, max: max, step: step, range: false)
            var previous = -Double.infinity
            var v = max
            for _ in 0 ..< 2000 { v = v.nextDown }
            for _ in 0 ..< 2000 {
                let snapped = slider.snap(v)
                XCTAssertGreaterThanOrEqual(snapped, previous, "min \(min) max \(max) step \(step) at \(v)")
                previous = snapped
                v = v.nextUp
            }
        }
    }

    /// 範囲の `slider` は、`bind` が刻みに乗っていない 2 つの数でも落ちずに `下限 <= 上限` を返す。
    func testRangeBoundsOfTwoNumbersStayOrdered() throws {
        let slider = try slider(min: -1e15, max: 1e15, step: 0.1, range: true)
        let bounds = slider.bounds(of: [999_999_999_999_999.6, 999_999_999_999_999.8], location: "props.bind", report: nil)
        XCTAssertLessThanOrEqual(bounds.lowerBound, bounds.upperBound)
        XCTAssertGreaterThanOrEqual(bounds.lowerBound, slider.min)
        XCTAssertLessThanOrEqual(bounds.upperBound, slider.max)
    }
}
