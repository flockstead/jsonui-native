#if canImport(SwiftUI)
import Foundation
import XCTest
@testable import SduiNative
@testable import SduiNativeCore

/// 同じ回に届いた見え方は、届いた順でなく仕様 13 節の順で選ぶ。動画ごとの見え方の届く順は決まらないので、
/// 順を固定して渡し、メインのキューの次の番を待って確かめる（Compose の `SduiVideoCoordinatorTest` と同じ項目）。
@MainActor
final class SduiVideoCoordinatorTests: XCTestCase {
    private func visible(_ id: String, top: Double, fraction: Double = 1) -> SduiVideoPlayback.Event {
        .visible(id: id, fraction: fraction, top: top, leading: 0, autoplay: true)
    }

    /// メインのキューの次の番が回るのを待つ（時間切れは 2 秒）。
    private func endFrame() async {
        let done = expectation(description: "次の番")
        DispatchQueue.main.async { done.fulfill() }
        await fulfillment(of: [done], timeout: 2)
    }

    func testVideosAppearingInTheSameFramePlayTheUpperOneWhateverTheOrder() async {
        let videos = SduiVideoCoordinator()
        videos.setShown(true)
        videos.send(visible("b", top: 100))
        videos.send(visible("a", top: 0))
        // 次の番までは選ばない。
        XCTAssertNil(videos.playing)
        await endFrame()
        XCTAssertEqual(videos.playing, "a")
    }

    func testAnotherEventHandsOverTheFrameSoFarFirst() async {
        let videos = SduiVideoCoordinator()
        videos.setShown(true)
        videos.send(visible("b", top: 100))
        videos.send(visible("a", top: 0))
        // ためた見え方を先に渡す（a を選んだ後に a を除くので b）。
        videos.send(.removed(id: "a"))
        XCTAssertEqual(videos.playing, "b")
        await endFrame()
        XCTAssertEqual(videos.playing, "b")
    }

    /// 上にシートの画面が乗っている間は、画面が出ていても何も再生しない（下の画面の onDisappear は来ない）。閉じたら続ける。
    func testNothingPlaysUnderASheet() async {
        let videos = SduiVideoCoordinator()
        videos.setShown(true)
        videos.send(visible("a", top: 0))
        await endFrame()
        XCTAssertEqual(videos.playing, "a")
        videos.setOverlaid(true)
        XCTAssertNil(videos.playing)
        // 裏から戻っても、乗っている間は再生しない。
        videos.setForeground(false)
        videos.setForeground(true)
        XCTAssertNil(videos.playing)
        videos.setOverlaid(false)
        XCTAssertEqual(videos.playing, "a")
    }

    func testOnlyTheLastVisibilityOfAVideoInAFrameCounts() async {
        let videos = SduiVideoCoordinator()
        videos.setShown(true)
        videos.send(visible("a", top: 0))
        videos.send(visible("a", top: 0, fraction: 0.2))
        videos.send(visible("b", top: 100))
        await endFrame()
        XCTAssertEqual(videos.playing, "b")
    }

    /// 止められた a に、同じ回で 0.3・1.0 が届く。最後の 1.0 だけを使うので、止めた印は残り何も再生しない（コマの途中の揺れは拾わない）。
    func testADipInsideOneFrameDoesNotClearAHold() async {
        let videos = SduiVideoCoordinator()
        videos.setShown(true)
        videos.send(visible("a", top: 0))
        await endFrame()
        videos.send(.play(id: "b"))
        videos.send(.pause(id: "b"))
        XCTAssertNil(videos.playing)
        videos.send(visible("a", top: 0, fraction: 0.3))
        videos.send(visible("a", top: 0))
        await endFrame()
        XCTAssertNil(videos.playing)
    }

    /// 一時停止の前に、ためた見え方を渡す（a を選んでから止めるので、止めた a が一番で何も再生しない）。
    func testPauseHandsOverTheFrameSoFarFirst() async {
        let videos = SduiVideoCoordinator()
        videos.setShown(true)
        videos.send(visible("b", top: 100))
        videos.send(visible("a", top: 0))
        videos.send(.pause(id: "a"))
        XCTAssertNil(videos.playing)
        await endFrame()
        XCTAssertNil(videos.playing)
    }

    /// 失敗の前に、ためた見え方を渡す（a を選んでから失敗するので、すぐに b）。
    func testFailedHandsOverTheFrameSoFarFirst() async {
        let videos = SduiVideoCoordinator()
        videos.setShown(true)
        videos.send(visible("b", top: 100))
        videos.send(visible("a", top: 0))
        videos.send(.failed(id: "a"))
        XCTAssertEqual(videos.playing, "b")
        await endFrame()
        XCTAssertEqual(videos.playing, "b")
    }

    /// 裏に回る前に、ためた見え方を渡す（裏では何も再生せず、戻ると a を選ぶ）。
    func testInactiveHandsOverTheFrameSoFarFirst() async {
        let videos = SduiVideoCoordinator()
        videos.setShown(true)
        videos.send(visible("b", top: 100))
        videos.send(visible("a", top: 0))
        videos.setForeground(false)
        XCTAssertNil(videos.playing)
        await endFrame()
        XCTAssertNil(videos.playing)
        videos.setForeground(true)
        XCTAssertEqual(videos.playing, "a")
    }
}
#endif
