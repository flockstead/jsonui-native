#if canImport(SwiftUI)
import Foundation
import SwiftUI
import XCTest
@testable import JsonUI
@testable import JsonUICore

/// `video` のビューとアプリの動画のプロバイダのつなぎ（仕様 13 節、#433。Compose の `JsonUIVideoViewTest` と同じ項目）。
/// 偽のプロバイダが受け取る ``JsonUIVideoState`` を見る。
@MainActor
final class JsonUIVideoViewTests: XCTestCase {
    /// 上から a（autoplay）・b（autoplay）・c（autoplay でない）。a は env.showA が偽なら描かない。
    private let json = #"""
    {"body":{"type":"column","children":[
      {"type":"video","visible":"${env.showA}","props":{"url":"https://example.com/a.mp4","autoplay":true,"width":200,"height":100}},
      {"type":"video","props":{"url":"https://example.com/b.mp4","autoplay":true,"width":200,"height":100}},
      {"type":"video","props":{"url":"https://example.com/c.mp4","width":200,"height":100}}
    ]}}
    """#

    // 不変条件: テストと描画（どちらもメインアクター）からだけ触る。
    private final class Recorder: @unchecked Sendable {
        /// 動画ごと（URL の末尾）の、プロバイダが最後に受け取った様子。
        var states: [String: JsonUIVideoState] = [:]
        /// 今プロバイダのビューが出ている動画。
        var drawn: Set<String> = []
        var issues: [JsonUIIssue] = []

        /// 今描いている動画ごとの shouldPlay。
        var playing: [String: Bool] {
            states.filter { drawn.contains($0.key) }.mapValues(\.shouldPlay)
        }
    }

    /// テストから変える、画面の外の値（a を描くか・アプリが前面にいるか）。
    private final class Harness: ObservableObject {
        @Published var showA = true
        @Published var phase: ScenePhase = .active
    }

    private struct Host: View {
        let document: JsonUIDocument
        @ObservedObject var harness: Harness

        var body: some View {
            JsonUIView(document: document, env: .object(["showA": .bool(harness.showA)]))
                .environment(\.scenePhase, harness.phase)
        }
    }

    private let recorder = Recorder()
    private let harness = Harness()
    private var window: NSWindow?

    override func tearDown() async throws {
        window?.close()
        window = nil
    }

    private func show() throws {
        let document = try JsonUIDocument.parse(json)
        let recorder = recorder
        let root = Host(document: document, harness: harness)
            .jsonUIVideoProvider { state in
                let name = String(state.video.url?.split(separator: "/").last ?? "")
                recorder.states[name] = state
                return AnyView(Color.clear
                    .onAppear { recorder.drawn.insert(name) }
                    .onDisappear { recorder.drawn.remove(name) })
            }
            .jsonUIIssueReporter { recorder.issues.append($0) }
        let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 320, height: 480), styleMask: [.titled], backing: .buffered, defer: false)
        // close() で窓を解放させない（ARC が持つ窓を二重に解放して落ちる）。
        window.isReleasedWhenClosed = false
        window.contentView = NSHostingView(rootView: root)
        window.orderFront(nil)
        self.window = window
    }

    /// [condition] が満たされるのを 10 ミリ秒ずつ待つ。2 秒で満たされなければ落とす。
    private func waitUntil(_ what: String, _ condition: @MainActor () -> Bool) async throws {
        let deadline = ContinuousClock.now + .seconds(2)
        while !condition() {
            if ContinuousClock.now > deadline {
                XCTFail("時間切れ（\(what)）: \(recorder.playing)")
                return
            }
            try await Task.sleep(for: .milliseconds(10))
        }
    }

    /// 見えている動画は読み込ませ、画面の外の動画は読み込ませない（#618）。macOS の窓は取れず、描いた動画はどれも見えているとみなすので、
    /// 画面の外は見え方の出来事を直接渡して確かめる。
    func testOnlyVideosOnScreenArePrepared() async throws {
        try show()
        try await waitUntil("見えている動画を読み込む") {
            ["a.mp4", "b.mp4", "c.mp4"].allSatisfy { recorder.states[$0]?.shouldPrepare == true }
        }
        let videos = JsonUIVideoCoordinator()
        videos.setShown(true)
        let window = JsonUIVideoPlayback.Rect(x: 0, y: 0, width: 320, height: 480)
        videos.send(JsonUIVideoPlayback.visible(
            id: "near", frame: .init(x: 0, y: 0, width: 200, height: 100), window: window, rightToLeft: false, autoplay: false
        ))
        videos.send(JsonUIVideoPlayback.visible(
            id: "far", frame: .init(x: 0, y: 20000, width: 200, height: 100), window: window, rightToLeft: false, autoplay: false
        ))
        // ためた見え方は、ほかの出来事を渡すと先に渡る。
        videos.setForeground(true)
        XCTAssertTrue(videos.isPrepared("near"))
        XCTAssertFalse(videos.isPrepared("far"))
    }

    func testProviderReceivesShouldPlayForTheTopVisibleAutoplayVideo() async throws {
        #if os(macOS)
        try show()
        try await waitUntil("a だけを再生する") { recorder.playing == ["a.mp4": true, "b.mp4": false, "c.mp4": false] }
        #endif
    }

    func testGoingToTheBackgroundStopsAndComingBackPlaysAgain() async throws {
        #if os(macOS)
        try show()
        try await waitUntil("a を再生する") { recorder.states["a.mp4"]?.shouldPlay == true }
        harness.phase = .background
        try await waitUntil("裏では止める") { recorder.playing.count == 3 && !recorder.playing.values.contains(true) }
        harness.phase = .active
        try await waitUntil("前に戻ったら a をまた再生する") {
            recorder.states["a.mp4"]?.shouldPlay == true && recorder.states["b.mp4"]?.shouldPlay == false
        }
        #endif
    }

    func testNoLongerDrawingTheVideoHandsPlaybackToTheNextOne() async throws {
        #if os(macOS)
        try show()
        try await waitUntil("a を再生する") { recorder.states["a.mp4"]?.shouldPlay == true }
        harness.showA = false
        // a が描かれなくなった（removed）ので、b を再生する。a が残っていると、どれも再生しない。
        try await waitUntil("b を再生する") { !recorder.drawn.contains("a.mp4") && recorder.states["b.mp4"]?.shouldPlay == true }
        XCTAssertEqual(recorder.states["c.mp4"]?.shouldPlay, false)
        #endif
    }

    func testDidFailReportsAndPicksAnotherAutoplayVideo() async throws {
        #if os(macOS)
        try show()
        try await waitUntil("a を再生する") { recorder.states["a.mp4"]?.shouldPlay == true }
        recorder.states["a.mp4"]?.didFail("decode error")
        try await waitUntil("失敗した a の次に、b を再生する") {
            recorder.states["b.mp4"]?.shouldPlay == true && recorder.states["a.mp4"]?.shouldPlay == false
        }
        XCTAssertEqual(recorder.issues.map { "\($0.code.rawValue) \($0.location)" }, ["mediaFailed body.children.0.props.url"])
        // 失敗した a は、描かなくなるまで再生しない。描き直すと失敗の印が消えるので、b が失敗したら a を再生する
        // （b が見えている間は b を替えない）。
        harness.showA = false
        try await waitUntil("a を描かない") { !recorder.drawn.contains("a.mp4") && recorder.states["b.mp4"]?.shouldPlay == true }
        harness.showA = true
        try await waitUntil("描き直した a を受け取る") {
            recorder.drawn.contains("a.mp4") && recorder.states["a.mp4"]?.shouldPlay == false && recorder.states["b.mp4"]?.shouldPlay == true
        }
        recorder.states["b.mp4"]?.didFail("decode error")
        try await waitUntil("描き直した a を再生する") {
            recorder.states["a.mp4"]?.shouldPlay == true && recorder.states["b.mp4"]?.shouldPlay == false
        }
        #endif
    }
}
#endif
