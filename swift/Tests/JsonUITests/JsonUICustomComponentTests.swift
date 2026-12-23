#if canImport(SwiftUI)
import Foundation
import SwiftUI
import XCTest
@testable import JsonUI

/// アプリが登録したコンポーネント（仕様 13.3 節。Compose の `JsonUICustomComponentTest` と同じ項目）。
/// ImageRenderer では押す・onAppear を確かめられないので、イベントは捕まえたノードの `fire` で、onAppear は Compose 側で確かめる。
@MainActor
final class JsonUICustomComponentTests: XCTestCase {
    private let nothing: JsonUIComponentBuilder = { _ in AnyView(EmptyView()) }

    /// type はコードポイントの並びで引く（NFC で登録したものは NFD では引けない）。日本語・絵文字の名前も引ける。
    func testTypesAreLookedUpByCodePoints() throws {
        let components = JsonUIComponents(["が": nothing, "⭐️card": nothing])
        XCTAssertNotNil(components.builder(for: "が"))
        XCTAssertNil(components.builder(for: "か\u{3099}"))
        XCTAssertNotNil(components.builder(for: "⭐️card"))
        XCTAssertNil(components.builder(for: "⭐card"))
        XCTAssertNil(components.builder(for: ""))
        // 正規等価な名前の両方を登録しても、それぞれ別に引ける（辞書で受けると 1 つにまとまる）。
        let calls = Box<[String]>([])
        let both = JsonUIComponents([
            "が": { _ in calls.value.append("nfc"); return AnyView(EmptyView()) },
            "か\u{3099}": { _ in calls.value.append("nfd"); return AnyView(EmptyView()) },
        ])
        let node = try Self.node(type: "が")
        _ = both.builder(for: "が")?(node)
        _ = both.builder(for: "か\u{3099}")?(node)
        XCTAssertEqual(calls.value, ["nfc", "nfd"])
    }

    /// 入れ子にしたら足し合わせ、同じ type は内側が優先する。
    func testInnerRegistrationsWin() throws {
        let calls = Box<[String]>([])
        var outer = JsonUIComponents()
        outer.register("a") { _ in calls.value.append("outer a"); return AnyView(EmptyView()) }
        outer.register("b") { _ in calls.value.append("outer b"); return AnyView(EmptyView()) }
        var inner = JsonUIComponents()
        inner.register("b") { _ in calls.value.append("inner b"); return AnyView(EmptyView()) }
        let document = try JsonUIDocument.parse(#"{"body":{"type":"column","children":[{"type":"a"},{"type":"b"}]}}"#)
        // 外側の環境に outer、内側に inner。中身が空でも絵ができるように枠を付ける（大きさ 0 の絵は cgImage が nil）。
        let renderer = ImageRenderer(
            content: JsonUIView(document: document).jsonUIComponents(inner).jsonUIComponents(outer).frame(width: 10, height: 10)
        )
        XCTAssertNotNil(renderer.cgImage)
        XCTAssertEqual(Set(calls.value), ["outer a", "inner b"])
        calls.value = []
        _ = outer.merging(inner).builder(for: "b")?(try Self.node(type: "b"))
        XCTAssertEqual(calls.value, ["inner b"])
    }

    /// 登録の無い type は場所ごとに 1 回だけ報告する。登録したもの・visible が偽のものは報告しない。visible が偽なら描かない。
    func testUnregisteredTypesAreReportedOnce() async throws {
        let issues = CollectedIssues()
        let built = Box<[String]>([])
        let document = try JsonUIDocument.parse(#"""
        {"body":{"type":"column","children":[{"type":"fancyCard"},{"type":"known"},{"type":"fancyCard"},
          {"type":"hiddenCard","visible":false},{"type":"known","id":"hidden","visible":false}]}}
        """#)
        let components = JsonUIComponents(["known": { node in built.value.append(node.id ?? "nil"); return AnyView(EmptyView()) }])
        let renderer = ImageRenderer(
            content: JsonUIView(document: document)
                .jsonUIComponents(components)
                .jsonUIIssueReporter { issues.append($0) }
                .frame(width: 10, height: 10)
        )
        XCTAssertNotNil(renderer.cgImage)
        // 同じビューをもう一度描いても（body を評価し直しても）、同じ報告は重ねない。
        XCTAssertNotNil(renderer.cgImage)
        // 報告は描画の外（メインキューの次の順番）で流れる。
        let drained = expectation(description: "main queue drained")
        DispatchQueue.main.async { drained.fulfill() }
        await fulfillment(of: [drained], timeout: 2)
        XCTAssertEqual(issues.keys.sorted(), ["invalidNode@body.children.0.type", "invalidNode@body.children.2.type"])
        XCTAssertFalse(built.value.isEmpty)
        XCTAssertTrue(built.value.allSatisfy { $0 == "nil" }, "\(built.value)")
    }

    /// 登録したコンポーネントは、子・スロットをライブラリに描かせ、イベントを実行できる。場所は `<ノード>.children.<n>`・`<ノード>.<名前>`。
    func testCustomNodeDrawsChildrenAndFiresEvents() async throws {
        let handler = RecordingHandler()
        let issues = CollectedIssues()
        let seen = Box<[String]>([])
        let captured = Box<JsonUICustomNode?>(nil)
        var components = JsonUIComponents()
        components.register("card") { node in
            captured.value = node
            seen.value.append(
                "\(node.type) \(node.id ?? "nil") \(node.childCount) \(node.slotNames) \(node.hasSlot("footer")) "
                    + "\(node.hasEvent("onTap")) \(node.hasEvent("onLongPress")) \(node.hasEvent("onTapか\u{3099}")) "
                    + (node.props.text("title") ?? "nil")
            )
            return AnyView(VStack {
                node.child(0)
                node.child(5)
                node.child(-1)
                node.slot("footer")
                node.slot("missing")
            })
        }
        let document = try JsonUIDocument.parse(#"""
        {"body":{"type":"card","id":"c","props":{"title":"見出し❤️"},"onTap":{"type":"track","name":"tapped"},
          "onTapが":{"type":"track","name":"nfc"},
          "children":[{"type":"stack","id":"child","props":{"width":10,"height":10,"padding":"x"}}],
          "footer":{"type":"stack","id":"foot","props":{"width":20,"height":5,"padding":"x"}},
          "😀":{"type":"stack"},"｡":{"type":"stack"},"a":{"type":"stack"}}}
        """#)
        let recorder = JsonUIFrameRecorder()
        let renderer = ImageRenderer(
            content: JsonUIView(document: document)
                .jsonUIComponents(components)
                .jsonUIActionHandler(handler)
                .jsonUIIssueReporter { issues.append($0) }
                .environment(\.jsonUIFrameRecorder, recorder)
        )
        XCTAssertNotNil(renderer.cgImage)
        // スロットの名前は UTF-16 の順（😀 はサロゲートペアなので ｡ U+FF61 より前）。
        XCTAssertEqual(seen.value.last, "card c 1 [\"a\", \"footer\", \"😀\", \"｡\"] true true false false 見出し❤️")
        XCTAssertEqual(recorder.frames["child"]?.size, CGSize(width: 10, height: 10))
        XCTAssertEqual(recorder.frames["foot"]?.size, CGSize(width: 20, height: 5))
        // NFD の名前では、NFC で書いたイベントを実行しない。
        let node = try XCTUnwrap(captured.value)
        node.fire("onTapか\u{3099}")
        node.fire("onTap")
        let deadline = ContinuousClock.now + .seconds(2)
        while handler.actions.isEmpty, ContinuousClock.now < deadline {
            try await Task.sleep(for: .milliseconds(10))
        }
        try await Task.sleep(for: .milliseconds(50))
        let names = handler.actions.map { action -> String? in
            if case let .track(name, _) = action { return name.stringValue }
            return nil
        }
        XCTAssertEqual(names, ["tapped"])
        XCTAssertEqual(issues.keys.sorted(), ["invalidProp@body.children.0.props.padding", "invalidProp@body.footer.props.padding"])
    }

    /// list のテンプレートの中では、項目（item）を見て props を評価する。
    func testCustomNodeInATemplateSeesTheItem() throws {
        let labels = Box<[String]>([])
        var components = JsonUIComponents()
        components.register("card") { node in
            labels.value.append(node.props.text("label") ?? "nil")
            return node.child(0)
        }
        let document = try JsonUIDocument.parse(#"""
        {"state":{"items":[{"name":"りんご"},{"name":"🍊"}]},"body":{"type":"list","props":{"items":"${state.items}"},
          "template":{"type":"card","props":{"label":"${item.name}"},"children":[{"type":"stack","props":{"width":10,"height":10}}]}}}
        """#)
        let renderer = ImageRenderer(
            content: JsonUIView(document: document).jsonUIComponents(components).frame(width: 100, height: 100)
        )
        XCTAssertNotNil(renderer.cgImage)
        XCTAssertEqual(Set(labels.value), ["りんご", "🍊"])
    }

    /// 表を引くだけのテストに渡すノード（描かない）。
    private static func node(type: String) throws -> JsonUICustomNode {
        let document = try JsonUIDocument.parse(#"{"body":{"type":"column"}}"#)
        let model = JsonUIScreenModel(document: document, env: .object([:]))
        let context = JsonUIRenderContext(
            model: model, runner: JsonUIActionRunner(store: model.store), scope: model.store.scope(functions: JsonUIFunctions()),
            theme: nil, report: nil, imageProvider: nil, asyncPlaceholder: nil, components: JsonUIComponents(),
            dataScope: JsonUIDataScope(), makeScope: { model.store.scope(data: $0) },
            makeRunner: { _ in JsonUIActionRunner(store: model.store) }
        )
        return JsonUICustomNode(
            type: type, id: nil, props: JsonUIProps([:], location: "body.props", report: nil), node: document.body,
            location: "body", locals: [:], itemKeys: [], context: context, fireEvent: { _ in }
        )
    }
}

/// 描画の中から書く値の入れ物（登録したクロージャはメインスレッドで呼ばれる）。
@MainActor
private final class Box<Value> {
    var value: Value

    init(_ value: Value) {
        self.value = value
    }
}

/// 報告を貯める。
private final class CollectedIssues: @unchecked Sendable {
    // 不変条件: `issues` は `lock` を持っている間だけ読み書きする。
    private let lock = NSLock()
    private var issues: [JsonUIIssue] = []

    func append(_ issue: JsonUIIssue) {
        lock.lock()
        issues.append(issue)
        lock.unlock()
    }

    var keys: [String] {
        lock.lock()
        defer { lock.unlock() }
        return issues.map(\.key)
    }
}

/// 受けたアクションを貯めて、処理したと返すハンドラ。
@MainActor
private final class RecordingHandler: JsonUIActionHandler {
    private(set) var actions: [JsonUIAction] = []

    func handle(_ action: JsonUIAction) async -> JsonUIActionResult {
        actions.append(action)
        return .handled()
    }
}
#endif
