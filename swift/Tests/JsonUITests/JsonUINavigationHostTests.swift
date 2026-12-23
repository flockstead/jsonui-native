#if canImport(SwiftUI)
import Foundation
import SwiftUI
import XCTest
@testable import JsonUI

/// ライブラリ標準の画面の遷移（仕様 1.5 節）のハンドラ。履歴の規則はコアの表で確かめるので、ここではつなぎ方を見る
/// （Kotlin の `JsonUINavigationHostTest`）。
@MainActor
final class JsonUINavigationHostTests: XCTestCase {
    /// `sheet` は高さ付きのシートとして積み、高さを持ったまま layers の次の並びの始まりになる。× で閉じる。
    func testOpensSheetsWithDetents() async {
        let model = JsonUINavigationModel(stack: JsonUINavigationStack(root: "home"))
        let opened = await model.handle(.navigate(route: "絞り込み", params: .null, presentation: .sheet(JsonUISheet(detents: [.large]))))
        XCTAssertEqual(opened, .handled())
        XCTAssertEqual(model.stack.entries.last?.sheet, JsonUISheet(detents: [.large]))
        XCTAssertEqual(model.stack.layers.map { $0.map(\.route) }, [["home"], ["絞り込み"]])
        XCTAssertEqual(model.stack.leading(at: 1), .close)
        _ = await model.handle(.navigate(route: "中", params: .null, presentation: .push()))
        XCTAssertEqual(model.stack.layers.map { $0.map(\.route) }, [["home"], ["絞り込み", "中"]])
        // シートを下に払ったとき（sheet の item が nil になる）と同じく、シートの始まりから上を消す。
        model.remove(from: 1)
        XCTAssertEqual(model.stack.entries.map(\.route), ["home"])
        // 高さを書かないシートは既定（半分と全体）。
        XCTAssertTrue(JsonUINavigator(model: model).navigate("選ぶ", presentation: .sheet()))
        XCTAssertEqual(model.stack.entries.last?.sheet, .standard)
        XCTAssertEqual(JsonUISheetDetentsModifier.detent(.medium), .medium)
        XCTAssertEqual(JsonUISheetDetentsModifier.detent(.large), .large)
    }

    /// navigate の transition は push・modal の画面が持ち（タブのホストの intercept にも渡す）、JSON の back・× はその移り方で戻る。
    /// OS の戻る操作（path の縮み・シートを払った）は動かさずに書く。動かし方は ``JsonUINavigationMotion`` が当てる。
    func testKeepsTheTransitionOfOpenedScreens() async {
        let model = JsonUINavigationModel(stack: JsonUINavigationStack(root: "home"))
        var intercepted: [JsonUINavigationTransition] = []
        model.intercept = { _, _, presentation in
            intercepted.append(presentation.transition)
            return nil
        }
        _ = await model.handle(.navigate(route: "a", params: .null, presentation: .push(transition: .fade)), from: 0)
        _ = await model.handle(.navigate(route: "b", params: .null, presentation: .modal(transition: .none)), from: 1)
        XCTAssertTrue(JsonUINavigator(model: model).navigate("c", presentation: .push(transition: .fade)))
        XCTAssertEqual(intercepted, [.fade, JsonUINavigationTransition.none, .fade])
        XCTAssertEqual(model.stack.entries.map(\.transition), [.standard, .fade, JsonUINavigationTransition.none, .fade])
        let back = await model.handle(.back(result: nil), from: 3)
        XCTAssertEqual(back, .handled())
        model.remove(from: 2)
        XCTAssertEqual(model.stack.entries.map(\.route), ["home", "a"])
        model.pathChanged(rest: Array(model.stack.entries.dropFirst()), path: [])
        XCTAssertEqual(model.stack.entries.map(\.route), ["home"])
    }

    /// onResult を付けて開いた画面の back の result は、開いた画面に届く（中の JsonUIView が受け取る口から取る）。
    /// result の無い back・× では届かない。
    func testReturnsResultsToTheOpener() async {
        let model = JsonUINavigationModel(stack: JsonUINavigationStack(root: "home"))
        let onResult = JsonUIActionList(steps: [.setState(path: .fixed(JsonPath(["picked"])), value: "${result}")])
        _ = await model.handle(.navigate(route: "住所", params: .null, presentation: .sheet(), onResult: onResult), from: 0)
        let back = await model.handle(.back(result: "東京都🗼"), from: 1)
        XCTAssertEqual(back, .handled())
        XCTAssertEqual(model.stack.entries.map(\.route), ["home"])
        XCTAssertFalse(JsonUIHostNavigationResults(model: model, id: 1).hasPending)
        XCTAssertTrue(JsonUIHostNavigationResults(model: model, id: 0).hasPending)
        XCTAssertNil(JsonUIHostNavigationResults(model: model, id: 1).take())
        XCTAssertEqual(JsonUIHostNavigationResults(model: model, id: 0).take(), .init(entryID: 0, onResult: onResult, result: "東京都🗼"))
        XCTAssertFalse(JsonUIHostNavigationResults(model: model, id: 0).hasPending)
        XCTAssertNil(model.stack.pendingResult)
        // × で閉じたときは返さない。
        _ = await model.handle(.navigate(route: "住所", params: .null, presentation: .modal(), onResult: onResult), from: 0)
        model.remove(from: 2)
        XCTAssertNil(model.stack.pendingResult)
    }

    /// 自前のナビゲーションのアプリが渡す口（ガイドの形）。履歴の結果を 1 回だけ受け取り、ビューに付けられる。
    func testAppSuppliedResults() throws {
        let box = StackBox()
        let onResult = JsonUIActionList(steps: [.setState(path: .fixed(JsonPath(["picked"])), value: "${result}")])
        box.stack.navigate("住所", presentation: .sheet(), onResult: onResult)
        _ = box.stack.back(result: "か\u{3099}❤️")
        let results = AppResults(box: box, id: 0)
        XCTAssertTrue(results.hasPending)
        XCTAssertEqual(results.take(), .init(entryID: 0, onResult: onResult, result: "か\u{3099}❤️"))
        XCTAssertFalse(results.hasPending)
        XCTAssertNil(results.take())
        let document = try JsonUIDocument.parse(#"{"body":{"type":"text","props":{"text":"あ"}}}"#)
        _ = JsonUIView(document: document).jsonUINavigationResults(results)
        _ = JsonUIView(document: document).jsonUINavigationResults(nil)
    }

    func testHandlesNavigateAndBackAndForwardsTheRest() async {
        let model = JsonUINavigationModel(stack: JsonUINavigationStack(root: "home"))
        let outer = RecordingHandler()
        model.update(outer: outer, canOpen: { !$0.hasPrefix("https:") })

        let pushed = await model.handle(.navigate(route: "next", params: ["from": "home"], presentation: .push()))
        XCTAssertEqual(pushed, .handled())
        let presented = await model.handle(.navigate(route: "sheet", params: .null, presentation: .modal()))
        XCTAssertEqual(presented, .handled())
        XCTAssertEqual(model.stack.entries.map(\.route), ["home", "next", "sheet"])
        XCTAssertEqual(model.stack.entries[1].params, ["from": "home"])
        XCTAssertEqual(model.stack.leading(at: 2), .close)

        // 画面から送った back は、その画面から上を閉じる。もう閉じた画面からの back は下を閉じない。
        let fromSheet = await model.handle(.back(), from: 2)
        XCTAssertEqual(fromSheet, .handled())
        _ = await model.handle(.back(), from: 2)
        XCTAssertEqual(model.stack.entries.map(\.route), ["home", "next"])
        _ = await model.handle(.navigate(route: "sheet", params: .null, presentation: .modal()))
        XCTAssertEqual(model.stack.entries.map(\.id), [0, 1, 3])
        // × を 2 回押しても、下の画面は消さない。
        model.remove(from: 3)
        model.remove(from: 3)
        XCTAssertEqual(model.stack.entries.map(\.route), ["home", "next"])
        _ = await model.handle(.navigate(route: "sheet", params: .null, presentation: .modal()))
        model.remove(from: 4)
        XCTAssertEqual(model.stack.entries.map(\.route), ["home", "next"])
        // OS の戻る操作で path が縮んだときだけ消す。同じ値・知らない値・伸びた値では消さない。
        _ = await model.handle(.navigate(route: "third", params: .null, presentation: .push()))
        _ = await model.handle(.navigate(route: "sheet", params: .null, presentation: .modal()))
        let rest = Array(model.stack.layers[0].dropFirst())
        XCTAssertEqual(rest.map(\.route), ["next", "third"])
        model.pathChanged(rest: rest, path: rest.map(JsonUINavigationDestination.init))
        model.pathChanged(rest: rest, path: [JsonUINavigationDestination(entry: JsonUINavigationStack.Entry(id: 99, route: "x", presentation: .push()))])
        model.pathChanged(rest: rest, path: (rest + rest).map(JsonUINavigationDestination.init))
        XCTAssertEqual(model.stack.entries.map(\.route), ["home", "next", "third", "sheet"])
        model.pathChanged(rest: rest, path: [JsonUINavigationDestination(entry: rest[0])])
        XCTAssertEqual(model.stack.entries.map(\.route), ["home", "next"])
        model.pathChanged(rest: [rest[0]], path: [])
        XCTAssertEqual(model.stack.entries.map(\.route), ["home"])

        // 開かない route・文字列でない route・最初の画面での back・ほかのアクションは外側へ。
        _ = await model.handle(.navigate(route: "https://example.com", params: .null, presentation: .push()))
        _ = await model.handle(.navigate(route: 1, params: .null, presentation: .push()))
        let back = await model.handle(.back())
        XCTAssertEqual(back, .handled())
        _ = await model.handle(.back(), from: 0)
        _ = await model.handle(.toast(message: "やあ👋"))
        XCTAssertEqual(outer.received, ["navigate", "navigate", "back", "back", "toast"])

        // 外側が無ければ処理しない。
        model.update(outer: nil, canOpen: { _ in true })
        let none = await model.handle(.back())
        XCTAssertEqual(none, .notHandled)
    }

    /// 上限まで積んだら移らずに失敗にする。root は上限でも入れ替える。
    func testFullStackFails() async {
        let model = JsonUINavigationModel(stack: JsonUINavigationStack(root: "home"))
        for _ in 1..<JsonUINavigationStack.maxEntries {
            _ = await model.handle(.navigate(route: "a", params: .null, presentation: .push()))
        }
        XCTAssertEqual(model.stack.entries.count, JsonUINavigationStack.maxEntries)
        let full = await model.handle(.navigate(route: "a", params: .null, presentation: .modal()))
        XCTAssertEqual(full, .failed(JsonUIError("navigation stack is full")))
        let root = await model.handle(.navigate(route: "home", params: .null, presentation: .root))
        XCTAssertEqual(root, .handled())
        XCTAssertEqual(model.stack.entries.count, 1)
    }

    /// 画面を描ける。
    func testRenders() async {
        let document = try? JsonUIDocument.parse(#"{"navigation":{"title":"t"},"body":{"type":"text","props":{"text":"x"}}}"#)
        let host = JsonUINavigationHost(root: "home") { entry, _ in
            if let document { JsonUIView(document: document) } else { Text(entry.route) }
        }
        XCTAssertNotNil(ImageRenderer(content: host.frame(width: 100, height: 100)).cgImage)
    }
}

/// 受け取ったアクションの種類を覚えるハンドラ。
@MainActor
private final class RecordingHandler: JsonUIActionHandler {
    var received: [String] = []

    func handle(_ action: JsonUIAction) async -> JsonUIActionResult {
        switch action {
        case .navigate: received.append("navigate")
        case .back: received.append("back")
        case .toast: received.append("toast")
        default: received.append("other")
        }
        return .handled()
    }
}
@MainActor
private final class StackBox {
    var stack = JsonUINavigationStack(root: "home")
}

/// アプリが自分の履歴から渡す口（ガイドは `@Binding` で持つ。ここでは入れ物で持つ）。
private struct AppResults: JsonUINavigationResults {
    let box: StackBox
    let id: Int
    var hasPending: Bool { box.stack.pendingResult?.entryID == id }
    func take() -> JsonUINavigationStack.ResultDelivery? { box.stack.takeResult(for: id) }
}
#endif
