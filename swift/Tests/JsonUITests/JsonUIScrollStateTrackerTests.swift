#if canImport(SwiftUI)
import JsonUICore
import SwiftUI
import XCTest
@testable import JsonUI

/// `scrollState` の節（section）を、測った位置から決める ``JsonUIScrollStateTracker`` のテスト（#471）。
/// 節 a（0〜400）・b（400〜1400）・c（1400〜1600。短く、末尾まで送っても上端に届かない）。上の余白 64・下の余白 83・
/// 見えている高さ 800 なので、動かせる最大は 1600 + 147 − 800 = 947。
@MainActor
final class JsonUIScrollStateTrackerTests: XCTestCase {
    private var sections: [(top: CGFloat, bottom: CGFloat)] = [(0, 400), (400, 1400), (1400, 1600)]
    private var contentHeight: Double { Double(sections.last?.bottom ?? 0) }
    private let maxOffset = 947.0

    /// 測り方。`geometry` は iOS 18 以降（実の形から測る。止まっているとき中身の先頭は枠の座標の 0）、`safeArea` は
    /// それより前（安全領域から推す。止まっているとき中身の先頭は上の安全領域の下）。
    private enum Measure { case geometry, safeArea }

    private final class Written {
        var values: [JsonValue] = []
        var section: JsonValue? { values.last?["section"] }
    }

    private func makeTracker(_ written: Written) -> JsonUIScrollStateTracker {
        let tracker = JsonUIScrollStateTracker()
        var sink = JsonUIScrollStateSink(binding: JsonUIScrollStateBinding(path: JsonPath(["state", "menu"])), spy: nil) {
            written.values.append($0)
        }
        sink.spy = JsonUIScrollStateSink.Spy(owner: "o", ids: ["a", "b", "c"], sticky: [], lazy: false)
        tracker.sink = sink
        tracker.restTop = 64
        tracker.restBottom = 83
        tracker.viewportHeight = 800
        return tracker
    }

    /// 動いた量 `offset` の所まで送ったように、子の枠と中身の位置を置いて決め直す。
    private func scroll(_ tracker: JsonUIScrollStateTracker, to offset: Double, _ measure: Measure) {
        let rest: Double = measure == .geometry ? 0 : 64
        let minY = CGFloat(rest - offset)
        for (index, frame) in sections.enumerated() {
            tracker.child(index, owner: "o", frame: CGRect(x: 0, y: minY + frame.top, width: 100, height: frame.bottom - frame.top))
        }
        if measure == .geometry {
            tracker.scroll = JsonUIScrollExtent.from(
                contentOffset: offset - 64, contentHeight: contentHeight, insetTop: 64, insetBottom: 83, visibleHeight: 800
            )
        }
        tracker.update(minY: minY, contentHeight: CGFloat(contentHeight))
    }

    private func section(at offset: Double, _ measure: Measure) -> JsonValue? {
        let written = Written()
        let tracker = makeTracker(written)
        scroll(tracker, to: offset, measure)
        return written.section
    }

    func testGeometryPicksSectionUnderTheLine() {
        XCTAssertEqual(section(at: 0, .geometry), "a")
        XCTAssertEqual(section(at: 399, .geometry), "a")
        XCTAssertEqual(section(at: 400, .geometry), "b")
        XCTAssertEqual(section(at: 500, .geometry), "b")
    }

    func testGeometryPicksLastSectionAtTheEnd() {
        // 末尾まで送ると、上端に届かない最後の節 c を選ぶ（#471。安全領域から推すと末尾と分からず b のままだった）。
        XCTAssertEqual(section(at: maxOffset, .geometry), "c")
    }

    func testSafeAreaKeepsTheSameSections() {
        // iOS 18 より前の測り方（今までの式）でも、同じ位置で同じ節を選ぶ。
        XCTAssertEqual(section(at: 0, .safeArea), "a")
        XCTAssertEqual(section(at: 399, .safeArea), "a")
        XCTAssertEqual(section(at: 400, .safeArea), "b")
        XCTAssertEqual(section(at: 500, .safeArea), "b")
        XCTAssertEqual(section(at: maxOffset, .safeArea), "c")
        // 末尾を越えて引っ張った（跳ね返り）ときも、線は止まっているときの位置のまま。
        XCTAssertEqual(section(at: maxOffset + 30, .safeArea), "c")
    }

    func testEndBoundary() {
        // 末尾 − tolerance より手前は末尾ではない。ちょうど・末尾・越えた所（丸める）は末尾。
        for measure in [Measure.geometry, .safeArea] {
            XCTAssertEqual(section(at: maxOffset - JsonUIScrollSpy.tolerance - 0.01, measure), "b", "\(measure)")
            XCTAssertEqual(section(at: maxOffset - JsonUIScrollSpy.tolerance, measure), "c", "\(measure)")
            XCTAssertEqual(section(at: maxOffset, measure), "c", "\(measure)")
            XCTAssertEqual(section(at: maxOffset + 1, measure), "c", "\(measure)")
        }
    }

    func testShortContentPulledUpKeepsTheLineAtRest() {
        // 中身が枠に収まる（動かせる最大 0）とき、上に引っ張った（跳ね返り）分は丸めて数えないが、末尾とも言えない。
        // 線は止まっているときの位置のまま（main と同じ）で、引っ張って上端を越えた節を選ぶ。
        sections = [(0, 300), (300, 600)]
        for measure in [Measure.geometry, .safeArea] {
            XCTAssertEqual(section(at: 0, measure), "a", "\(measure)")
            XCTAssertEqual(section(at: 350, measure), "b", "\(measure)")
        }
    }

    func testGeometryIsPreferredOverSafeArea() {
        // 一度動かしてから戻す。実の形が届けば、安全領域（64）ではなく実の形で止まっている位置を 0 とする。
        let written = Written()
        let tracker = makeTracker(written)
        scroll(tracker, to: maxOffset, .geometry)
        XCTAssertEqual(written.section, "c")
        scroll(tracker, to: 0, .geometry)
        XCTAssertEqual(written.section, "a")
        XCTAssertEqual(written.values.last?["scrolled"], false)
    }
}
#endif
