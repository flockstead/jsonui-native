import SduiNative
import SwiftUI
import UIKit
import XCTest

/// `calendar` の `labels` の文字は端末の文字の大きさ（Dynamic Type）に合わせて大きくなり、日の丸と重ならないように、その分だけ
/// 升が高くなる（仕様 13.1 節）。前は 10pt のままだった。Compose の同じ確かめは `SduiCalendarLabelTest`。
@MainActor
final class CalendarLabelTests: XCTestCase {
    func testLabelRowGrowsWithTheTextSize() throws {
        let labels = #"{"2026-12-05": "¥12,800"}"#
        let normal = try height(labels: labels, size: .large)
        let large = try height(labels: labels, size: .accessibility2)
        // 5 週分の札の行が、どれも 5pt より大きく伸びる（12pt の行が 2 倍ほどになる）。
        XCTAssertGreaterThan(large - normal, 5 * 5)
    }

    func testWithoutLabelsTheCellsKeepTheirHeight() throws {
        XCTAssertEqual(try height(labels: "{}", size: .large), try height(labels: "{}", size: .accessibility2), accuracy: 0.5)
    }

    /// 文字の大きさ [size] で描いた、2026 年 12 月（5 週）の calendar の高さ。
    private func height(labels: String, size: DynamicTypeSize) throws -> CGFloat {
        let json = """
        {"version": 1, "state": {"v": "2026-12-05"},
         "body": {"type": "column", "children": [
           {"type": "calendar", "props": {"bind": "v", "today": "2026-12-01", "labels": \(labels)}}
         ]}}
        """
        let document = try SduiDocument.parse(Data(json.utf8))
        let host = UIHostingController(rootView: SduiView(document: document).environment(\.dynamicTypeSize, size))
        return host.sizeThatFits(in: CGSize(width: 390, height: 2000)).height
    }
}
