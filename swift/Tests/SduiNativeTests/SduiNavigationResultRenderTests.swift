#if canImport(SwiftUI) && os(macOS)
import AppKit
import SduiNativeCore
import SwiftUI
import XCTest
@testable import SduiNative

/// 描いた画面が、開いた画面から返った結果で `onResult` を 1 回だけ走らせる（仕様 1.5 節）。描き直しで 2 回走らず、× では走らない。
/// 入れ子の画面は受け取らない。Kotlin の `SduiNavigationResultRenderTest` と同じことを見る（押す操作の代わりに履歴を直接動かす）。
@MainActor
final class SduiNavigationResultRenderTests: XCTestCase {
    @MainActor
    private final class Recorder: SduiActionHandler {
        var picked: [JsonValue] = []

        func handle(_ action: SduiAction) async -> SduiActionResult {
            if case let .custom(name, params, _, _) = action, name == "picked" { picked.append(params) }
            return .handled()
        }
    }

    private let onResult = SduiActionList(steps: [.custom(name: "picked", params: ["value": "${result}"])])

    private func screen(_ nav: SduiNavigationModel, _ recorder: Recorder, nested: Bool = false) throws -> some View {
        let document = try SduiDocument.parse(#"{"body":{"type":"text","props":{"text":"あ"}}}"#)
        return SduiView(document: document)
            .environment(\.sduiNavigationResultSource, .host(SduiHostNavigationResults(model: nav, id: 0)))
            .environment(\.sduiNestedScreen, nested)
            .sduiActionHandler(recorder)
    }

    private func host(_ view: some View) -> (NSWindow, NSHostingView<AnyView>) {
        let hosting = NSHostingView(rootView: AnyView(view))
        let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 320, height: 480), styleMask: [.titled], backing: .buffered, defer: false)
        // close() で窓を解放させない（ARC が持つ窓を二重に解放して落ちる）。
        window.isReleasedWhenClosed = false
        window.contentView = hosting
        window.orderFront(nil)
        return (window, hosting)
    }

    /// 条件が満たされるまで（時間切れまで）待つ。メインアクターを手放して待つ（RunLoop を回すだけでは、メインのキューで走っている
    /// テストの中からメインのキューの仕事が進まない）。
    private func wait(_ seconds: TimeInterval, until condition: () -> Bool) async {
        let deadline = Date().addingTimeInterval(seconds)
        while !condition(), Date() < deadline {
            try? await Task.sleep(nanoseconds: 20_000_000)
        }
    }

    func testRunsOnResultOnceOnTheOpener() async throws {
        let nav = SduiNavigationModel(stack: SduiNavigationStack(root: "home"))
        let recorder = Recorder()
        let view = try screen(nav, recorder)
        let (window, hosting) = host(view)
        defer { window.close() }
        await wait(1) { false }

        _ = await nav.handle(.navigate(route: "住所", params: .null, presentation: .push(), onResult: onResult), from: 0)
        _ = await nav.handle(.back(result: "か\u{3099}❤️"), from: 1)
        await wait(5) { !recorder.picked.isEmpty }
        XCTAssertEqual(recorder.picked, [["value": "か\u{3099}❤️"]])
        XCTAssertNil(nav.stack.pendingResult)

        // 描き直しても 2 回は走らない。
        hosting.rootView = AnyView(try screen(nav, recorder))
        hosting.layoutSubtreeIfNeeded()
        await wait(0.5) { false }
        XCTAssertEqual(recorder.picked.count, 1)

        // × で閉じたときは走らない。
        _ = await nav.handle(.navigate(route: "住所", params: .null, presentation: .modal(), onResult: onResult), from: 0)
        nav.remove(from: 2)
        await wait(0.5) { false }
        XCTAssertEqual(recorder.picked.count, 1)
    }

    func testNestedScreenDoesNotReceive() async throws {
        let nav = SduiNavigationModel(stack: SduiNavigationStack(root: "home"))
        let recorder = Recorder()
        let (window, _) = host(try screen(nav, recorder, nested: true))
        defer { window.close() }
        await wait(1) { false }
        _ = await nav.handle(.navigate(route: "住所", params: .null, presentation: .push(), onResult: onResult), from: 0)
        _ = await nav.handle(.back(result: "x"), from: 1)
        await wait(0.5) { false }
        XCTAssertEqual(recorder.picked, [])
        // 受け取らなかった結果は、履歴に残る（入れ子でない画面が受け取る）。
        XCTAssertEqual(nav.stack.pendingResult?.result, "x")
    }

    /// 上にシートの画面が乗っている間は、下の画面の動画を止める（仕様 13 節）。シートの中の画面・push した画面は止めない。
    func testVideosUnderASheetStop() async throws {
        let nav = SduiNavigationModel(stack: SduiNavigationStack(root: "home"))
        let below = SduiVideoCoordinator()
        let above = SduiVideoCoordinator()
        for videos in [below, above] {
            videos.setShown(true)
            videos.send(.visible(id: "a", fraction: 1, top: 0, leading: 0, autoplay: true))
        }
        let (window, _) = host(VStack {
            Text("下").modifier(SduiVideoOverlay(videos: below)).modifier(SduiScreenOverlaidModifier(model: nav, layer: 0))
            Text("上").modifier(SduiVideoOverlay(videos: above)).modifier(SduiScreenOverlaidModifier(model: nav, layer: 1))
        })
        defer { window.close() }
        await wait(5) { below.playing == "a" && above.playing == "a" }
        XCTAssertEqual(below.playing, "a")

        _ = await nav.handle(.navigate(route: "積む", params: .null, presentation: .push()), from: 0)
        await wait(0.3) { false }
        XCTAssertEqual(below.playing, "a")

        _ = await nav.handle(.navigate(route: "シート", params: .null, presentation: .modal()), from: 1)
        await wait(5) { below.playing == nil }
        XCTAssertNil(below.playing)
        XCTAssertEqual(above.playing, "a")

        nav.remove(from: 2)
        await wait(5) { below.playing == "a" }
        XCTAssertEqual(below.playing, "a")
    }
}
#endif
