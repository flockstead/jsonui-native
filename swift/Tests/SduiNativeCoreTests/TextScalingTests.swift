import XCTest
@testable import SduiNativeCore

/// `textScaling`（仕様 12 節）の、文字の大きさの設定の段の決め方。読み方は共有の表 `schema/samples/style/style.json`。
final class TextScalingTests: XCTestCase {
    /// 小さい順の 5 段。2 番目が標準。
    private let scales = [0.9, 1, 1.2, 1.5, 3]

    private func steps(_ scaling: SduiTextScaling) -> [Int] {
        scales.indices.map { scaling.step(current: $0, scales: scales, standard: 1) }
    }

    func testSteps() {
        XCTAssertEqual(steps(.system), [0, 1, 2, 3, 4])
        XCTAssertEqual(steps(.fixed), [1, 1, 1, 1, 1])
        // 上限を超えない、いちばん大きい段。小さい設定はそのまま。
        XCTAssertEqual(steps(.upTo(1)), [0, 1, 1, 1, 1])
        XCTAssertEqual(steps(.upTo(1.199)), [0, 1, 1, 1, 1])
        XCTAssertEqual(steps(.upTo(1.2)), [0, 1, 2, 2, 2])
        XCTAssertEqual(steps(.upTo(10)), [0, 1, 2, 3, 4])
    }
}
