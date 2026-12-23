#if canImport(SwiftUI)
import Foundation
import SwiftUI
import XCTest
@testable import JsonUI
@testable import JsonUICore

/// `marquee` が流れている間、中身を並べ直さないことを確かめる（#398）。
///
/// 中身を毎フレーム `.offset` で動かすと、中身の `column`・`row` が毎フレーム子を測り直して並べ直す（見本の `sale` では、
/// 帯 2 本で 1 秒に約 2,700 回）。スクロールしながら帯が見えている間ずっと重くなり、引っかかりのもとになっていた。
/// 動かすのは描いた絵だけにする。Compose は中身の置き場所（`placeRelative`）だけを毎フレーム決め直すので、中身は並べ直さない。
@MainActor
final class JsonUIMarqueePlacementTests: XCTestCase {
    // 不変条件: テストと描画（どちらもメインアクター）からだけ触る。
    private final class Counter: @unchecked Sendable {
        var placements = 0
        var ticks = 0
    }

    /// 置かれた回数を数える並べ方。
    private struct CountingLayout: Layout {
        let counter: Counter

        func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
            CGSize(width: 40, height: 20)
        }

        func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
            counter.placements += 1
        }
    }

    func testMovingMarqueeDoesNotPlaceContentAgain() async throws {
        #if os(macOS)
        // 帯より長い中身（流れる）。中身の row の子に、置かれた回数を数える部品を置く。
        let json = """
        {"version":1,"body":{"type":"column","children":[
          {"type":"marquee","props":{"width":"fill","speed":40,"spacing":10},"children":[
            {"type":"row","props":{"spacing":8},"children":[
              {"type":"probe"},
              {"type":"text","props":{"text":"流れる帯の文字 🎉 か\\u3099 ❤️ ".repeat}}
            ]}
          ]}
        ]}}
        """.replacingOccurrences(of: "\".repeat", with: String(repeating: "セール開催中 ", count: 12) + "\"")
        let document = try JsonUIDocument.parse(json)
        let counter = Counter()
        var components = JsonUIComponents()
        components.register("probe") { _ in
            AnyView(CountingLayout(counter: counter) { Color.clear })
        }
        // 帯と同じ刻みで時が進んでいることを数える（時が止まる環境では、置き直しが 0 回でも何も確かめていない）。
        let ticker = TimelineView(.animation) { timeline in
            Color.clear.onChange(of: timeline.date) { _ in counter.ticks += 1 }
        }
        let hosting = NSHostingView(rootView: ZStack { ticker; JsonUIView(document: document).jsonUIComponents(components) })
        let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 320, height: 200), styleMask: [.titled], backing: .buffered, defer: false)
        // close() で窓を解放させない（ARC が持つ窓を二重に解放して落ちる）。
        window.isReleasedWhenClosed = false
        window.contentView = hosting
        window.orderFront(nil)
        defer { window.close() }

        // 出て、帯の幅を測り終え、流れ始めるのを待つ（2 秒で時間切れ）。
        let deadline = ContinuousClock.now + .seconds(2)
        while counter.placements == 0 {
            if ContinuousClock.now > deadline {
                XCTFail("probe was never placed")
                return
            }
            try await Task.sleep(for: .milliseconds(10))
        }
        try await Task.sleep(for: .milliseconds(500))

        // 流れている 1 秒の間に置き直した回数。毎フレーム置き直すと 60 回前後になる。
        let before = counter.placements
        let ticksBefore = counter.ticks
        try await Task.sleep(for: .seconds(1))
        let placedWhileMoving = counter.placements - before
        let ticked = counter.ticks - ticksBefore
        print("marquee-placements: \(placedWhileMoving) in 1s, ticks: \(ticked)")
        XCTAssertGreaterThanOrEqual(ticked, 20, "animation timeline did not advance; the test checks nothing")
        XCTAssertLessThanOrEqual(placedWhileMoving, 2, "marquee content was placed again \(placedWhileMoving) times while moving")
        #else
        throw XCTSkip("macOS only")
        #endif
    }
}
#endif
