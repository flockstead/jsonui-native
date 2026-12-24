#if canImport(SwiftUI)
import Foundation
import XCTest
@testable import SduiNative

/// 画面のモデルが `data` のデータソースを持ち、アプリの fetcher・文言の表を通して読むこと。
/// データソースの状態の移り変わりはコアの表（`schema/samples/data/`）で確かめるので、ここではつなぎ方を見る。
@MainActor
final class SduiDataWiringTests: XCTestCase {
    private let document = #"""
    {"data":{"greeting":{"request":{"path":"/hello","label":"${t('label')}"},"initial":"…"}},"body":{"type":"text"}}
    """#

    /// 出たら読み、`request` の `t()` は今の文言の表で評価する。文言の表・fetcher を差し替えると、次の取得から使う。
    func testDataSourcesUseTheCurrentFetcherAndStrings() async throws {
        let model = SduiScreenModel(document: try SduiDocument.parse(document), env: .object([:]))
        let fetcher = EchoFetcher(prefix: "")
        model.services.update(fetcher: fetcher, strings: SduiStrings(["label": "こんにちは👋"]), report: nil)
        // 作る前は書かない。初めて描くときに作り、取得前の値（initial）を書く（最初の描画から見える）。
        XCTAssertEqual(model.store.value(at: JsonPath(["data", "greeting"])), .null)
        model.prepareDataSources(functions: SduiFunctions())
        XCTAssertEqual(greeting(model), ["status": "idle", "value": "…", "error": .null])
        model.start()
        defer { model.stop() }
        try await waitUntil { self.greeting(model) == ["status": "success", "value": "こんにちは👋", "error": .null] }

        model.services.update(fetcher: EchoFetcher(prefix: "2:"), strings: SduiStrings(["label": "か\u{3099}"]), report: nil)
        let result = await model.reload("greeting")
        XCTAssertEqual(result, .handled(.string("2:か\u{3099}")))
        // 結合文字（NFD）のまま届くこと（String の == は正規等価で比べるので、コードポイントで比べる）。
        XCTAssertEqual(greeting(model)["value"]?.stringValue.map { Array($0.unicodeScalars) }, Array("2:か\u{3099}".unicodeScalars))
        XCTAssertEqual(fetcher.count, 1)
    }

    /// 既定のプレースホルダの「もう一度」（`async` の `retry`）は、失敗したデータソースを取得し直す。
    func testRetryReloadsAFailedSource() async throws {
        let model = SduiScreenModel(document: try SduiDocument.parse(document), env: .object([:]))
        model.services.update(fetcher: nil, strings: SduiStrings(["label": "か\u{3099}❤️"]), report: nil)
        model.prepareDataSources(functions: SduiFunctions())
        model.start()
        defer { model.stop() }
        try await waitUntil { self.greeting(model)["status"] == .string("error") }

        let fetcher = EchoFetcher(prefix: "")
        model.services.update(fetcher: fetcher, strings: SduiStrings(["label": "か\u{3099}❤️"]), report: nil)
        model.retry("greeting", in: SduiDataScope())
        try await waitUntil { self.greeting(model) == ["status": "success", "value": "か\u{3099}❤️", "error": .null] }
        XCTAssertEqual(fetcher.count, 1)
    }

    /// 前面にいない間は、画面の `data` もノードの `data` も `refreshInterval` で取得し直さない。戻ると、時が来ていればすぐ取得し直す。
    /// 間隔の下限が 5 秒なので、本当に待つ。
    func testRefreshPausesForTheScreenAndTheNodes() async throws {
        let json = #"{"data":{"screen":{"request":"s","refreshInterval":5}},"body":{"type":"text"}}"#
        let model = SduiScreenModel(document: try SduiDocument.parse(json), env: .object([:]))
        let screen = EchoFetcher(prefix: "")
        model.services.update(fetcher: screen, strings: SduiStrings([:]), report: nil)
        model.prepareDataSources(functions: SduiFunctions())
        model.start()
        defer { model.stop() }
        try await waitUntil { screen.count == 1 }
        model.pauseRefresh(true)
        // 止めている間に作ったノードのデータソースも止まっている。
        model.prepareNodeData(owner: "node", sources: model.document.data, outer: SduiDataScope(), locals: [:], location: "body.data")
        model.startNodeData("node")
        defer { model.stopNodeData("node") }
        try await waitUntil { screen.count == 2 }
        try await Task.sleep(for: .seconds(6))
        XCTAssertEqual(screen.count, 2)
        model.pauseRefresh(false)
        try await waitUntil { screen.count == 4 }
    }

    /// `data` に無い名前の `reload`、`data` の無い画面の `reload` は `notHandled`（アプリのハンドラと同じ扱い）。
    func testReloadOfAnUnknownSourceIsNotHandled() async throws {
        let model = SduiScreenModel(document: try SduiDocument.parse(document), env: .object([:]))
        model.prepareDataSources(functions: SduiFunctions())
        model.start()
        defer { model.stop() }
        let unknown = await model.reload("greetinG")
        XCTAssertEqual(unknown, .notHandled)

        let plain = SduiScreenModel(document: try SduiDocument.parse(#"{"body":{"type":"text"}}"#), env: .object([:]))
        plain.prepareDataSources(functions: SduiFunctions())
        plain.start()
        defer { plain.stop() }
        let none = await plain.reload("greeting")
        XCTAssertEqual(none, .notHandled)
    }

    /// fetcher を渡していなければ `no fetcher` の失敗にし、`dataSourceFailed` を今の報告先に流す（仕様 11 節）。
    func testWithoutAFetcherTheSourceFails() async throws {
        let model = SduiScreenModel(document: try SduiDocument.parse(document), env: .object([:]))
        let issues = Issues()
        model.services.update(fetcher: nil, strings: SduiStrings(["label": "x"]), report: { issues.append($0) })
        model.prepareDataSources(functions: SduiFunctions())
        model.start()
        defer { model.stop() }
        try await waitUntil { self.greeting(model)["status"] == .string("error") }
        XCTAssertEqual(greeting(model)["error"]?["message"], .string("no fetcher"))
        XCTAssertEqual(greeting(model)["value"], .string("…"))
        // 報告は次のメインキューの順番で届く。
        try await waitUntil { issues.codes == [.dataSourceFailed] }

        // 後から fetcher を渡せば、次の取得（reload）から読める。
        model.services.update(fetcher: EchoFetcher(prefix: ""), strings: SduiStrings(["label": "x"]), report: { issues.append($0) })
        let result = await model.reload("greeting")
        XCTAssertEqual(result, .handled(.string("x")))
    }

    /// 隠れても、読み終えたものは出直しで読み直さない（`start` で読むのは `idle` のときだけ。仕様 11 節）。
    func testRestartDoesNotReadAgainAfterSuccess() async throws {
        let model = SduiScreenModel(document: try SduiDocument.parse(document), env: .object([:]))
        let fetcher = EchoFetcher(prefix: "")
        model.services.update(fetcher: fetcher, strings: SduiStrings(["label": "a"]), report: nil)
        model.prepareDataSources(functions: SduiFunctions())
        model.start()
        try await waitUntil { self.greeting(model)["status"] == .string("success") }
        model.stop()
        model.start()
        defer { model.stop() }
        try await Task.sleep(for: .milliseconds(100))
        XCTAssertEqual(fetcher.count, 1)
        XCTAssertEqual(greeting(model)["status"], .string("success"))
    }

    /// ノードの data は `nodeData.<owner>.<名前>` に書き、出たら読む。`reload` はその場所の範囲で引き、変われば描き直す（仕様 11.1 節）。
    func testNodeDataIsReadAndReloadedInItsScope() async throws {
        let model = SduiScreenModel(document: try SduiDocument.parse(document), env: .object([:]))
        let fetcher = EchoFetcher(prefix: "")
        model.services.update(fetcher: fetcher, strings: SduiStrings(["label": "画面"]), report: nil)
        model.prepareDataSources(functions: SduiFunctions())
        let node = try SduiDocument.parse(#"""
        {"body":{"type":"column","data":{"cart❤️":{"request":{"label":"${item}"},"initial":0}}}}
        """#)
        XCTAssertEqual(node.issues, [])
        let sources = node.body.data
        let owner = SduiDataScope.owner(location: "body.template", itemKeys: ["か\u{3099}"])
        let path = JsonPath([SduiStore.nodeDataScope, owner, "cart❤️"])
        model.prepareNodeData(owner: owner, sources: sources, outer: SduiDataScope(), locals: ["item": "かご"], location: "body.template.data")
        XCTAssertEqual(model.store.value(at: path), ["status": "idle", "value": 0, "error": .null])

        model.start()
        defer { model.stop() }
        model.startNodeData(owner)
        try await waitUntil { model.store.value(at: path)["value"] == .string("かご") }

        let inner = SduiDataScope().entering(owner: owner, names: ["cart❤️"])
        let reloaded = await model.reload("cart❤️", in: inner)
        XCTAssertEqual(reloaded, .handled(.string("かご")))
        // 外側（画面）の名前も、その範囲から引ける。無い名前は notHandled。
        let screen = await model.reload("greeting", in: inner)
        XCTAssertEqual(screen, .handled(.string("画面")))
        let missing = await model.reload("cart❤", in: inner)
        XCTAssertEqual(missing, .notHandled)
        // 外からはノードの名前は見えない。
        let outside = await model.reload("cart❤️", in: SduiDataScope())
        XCTAssertEqual(outside, .notHandled)

        model.stopNodeData(owner)
        XCTAssertEqual(model.store.value(at: path)["value"], .string("かご"))
    }

    /// nodeData が変わったら、その名前を読むノードの合図だけを進める（画面ごとには描き直さない）。
    func testNodeDataChangesRedraw() async throws {
        let model = SduiScreenModel(document: try SduiDocument.parse(#"{"body":{"type":"text"}}"#), env: .object([:]))
        model.services.update(fetcher: EchoFetcher(prefix: ""), strings: SduiStrings(), report: nil)
        model.prepareDataSources(functions: SduiFunctions())
        let node = try SduiDocument.parse(#"{"body":{"type":"column","data":{"s":{"request":{"label":"か\u3099"}}}}}"#)
        let owner = SduiDataScope.owner(location: "body", itemKeys: [])
        model.start()
        defer { model.stop() }
        let before = model.revision
        let reads = try SduiDocument.parse(#"{"body":{"type":"text","props":{"text":"${data.s.value}"}}}"#).body.dataReads
        let other = try SduiDocument.parse(#"{"body":{"type":"text","props":{"text":"${data.t}"}}}"#).body.dataReads
        let ticker = model.dataTickers.ticker(for: reads)
        let otherTicker = model.dataTickers.ticker(for: other)
        let (tick, otherTick) = (ticker.tick, otherTicker.tick)
        model.prepareNodeData(owner: owner, sources: node.body.data, outer: SduiDataScope(), locals: [:], location: "body.data")
        model.startNodeData(owner)
        let path = JsonPath([SduiStore.nodeDataScope, owner, "s", "value"])
        try await waitUntil { model.store.value(at: path) == .string("か\u{3099}") && ticker.tick > tick }
        try await Task.sleep(for: .milliseconds(50))
        XCTAssertEqual(otherTicker.tick, otherTick)
        XCTAssertEqual(model.revision, before)
    }

    /// 項目が替わったら作り直し、今の項目で読む（同じ項目なら作り直さない）。
    func testNodeDataIsRecreatedWhenTheItemChanges() async throws {
        let model = SduiScreenModel(document: try SduiDocument.parse(#"{"body":{"type":"text"}}"#), env: .object([:]))
        model.services.update(fetcher: EchoFetcher(prefix: ""), strings: SduiStrings(), report: nil)
        model.prepareDataSources(functions: SduiFunctions())
        let node = try SduiDocument.parse(#"{"body":{"type":"column","data":{"s":{"request":{"label":"${item}"}}}}}"#)
        let owner = SduiDataScope.owner(location: "body.template", itemKeys: ["i:0"])
        let path = JsonPath([SduiStore.nodeDataScope, owner, "s", "value"])
        model.prepareNodeData(owner: owner, sources: node.body.data, outer: SduiDataScope(), locals: ["item": "か\u{3099}"], location: "l")
        model.startNodeData(owner)
        defer { model.stopNodeData(owner) }
        try await waitUntil { model.store.value(at: path) == .string("か\u{3099}") }
        model.prepareNodeData(owner: owner, sources: node.body.data, outer: SduiDataScope(), locals: ["item": "❤️"], location: "l")
        try await waitUntil { model.store.value(at: path) == .string("❤️") }
        let inner = SduiDataScope().entering(owner: owner, names: ["s"])
        let reloaded = await model.reload("s", in: inner)
        XCTAssertEqual(reloaded, .handled(.string("❤️")))
    }

    /// `entering` は、子孫の式と `reload` をそのノードの範囲で引く。外側の文脈からは見えない。
    func testEnteringGivesDescendantsTheNodeData() async throws {
        let model = SduiScreenModel(document: try SduiDocument.parse(#"{"body":{"type":"text"}}"#), env: .object([:]))
        model.services.update(fetcher: EchoFetcher(prefix: ""), strings: SduiStrings(), report: nil)
        model.prepareDataSources(functions: SduiFunctions())
        let node = try SduiDocument.parse(#"{"body":{"type":"column","data":{"cart":{"request":{"label":"かご❤️"},"initial":"…"}}}}"#)
        let owner = SduiDataScope.owner(location: "body", itemKeys: [])
        model.prepareNodeData(owner: owner, sources: node.body.data, outer: SduiDataScope(), locals: [:], location: "body.data")
        let issues = Issues()
        let store = model.store
        let context = SduiRenderContext(
            model: model, runner: SduiActionRunner(store: store), scope: store.scope(functions: SduiFunctions()),
            theme: nil, report: nil, imageProvider: nil, asyncPlaceholder: nil, components: SduiComponents(),
            dataScope: SduiDataScope(), makeScope: { store.scope(data: $0) },
            makeRunner: { dataScope in
                SduiActionRunner(store: store, report: { issues.append($0) }, reload: { await model.reload($0, in: dataScope) })
            }
        )
        let inner = context.entering(owner: owner, names: ["cart"])
        let binding = SduiBinding.compile("${data.cart.value}", location: "t")
        XCTAssertEqual(binding.evaluate(in: inner.scope), "…")
        XCTAssertEqual(binding.evaluate(in: context.scope), .null)

        let button = try SduiDocument.parse(#"{"body":{"type":"button","onTap":{"type":"reload","source":"cart"}}}"#)
        let list = try XCTUnwrap(button.body.events["onTap"])
        let outer = context.makeRunner(context.dataScope)
        let outerOutcome = await outer.run(list, at: "run")
        XCTAssertEqual(issues.codes, [.actionNotHandled])
        XCTAssertNotEqual(outerOutcome, SduiRunOutcome.cancelled)
        let outcome = await inner.runner.run(list, at: "run")
        XCTAssertEqual(outcome, SduiRunOutcome.completed)
        XCTAssertEqual(issues.codes, [.actionNotHandled])
        // scope は作ったときの Store の値を読むので、描き直したときと同じく作り直して読む。
        XCTAssertEqual(binding.evaluate(in: context.makeScope(inner.dataScope)), "かご❤️")
    }

    private func greeting(_ model: SduiScreenModel) -> JsonValue {
        model.store.value(at: JsonPath(["data", "greeting"]))
    }

    private func waitUntil(_ condition: @MainActor () -> Bool) async throws {
        let deadline = ContinuousClock.now + .seconds(2)
        while !condition() {
            if ContinuousClock.now > deadline {
                XCTFail("timed out")
                return
            }
            try await Task.sleep(for: .milliseconds(10))
        }
    }
}

/// リクエストの `label` に `prefix` を付けて返す。呼ばれた回数を数える。
private final class EchoFetcher: SduiDataFetcher, @unchecked Sendable {
    // 不変条件: `calls` は `lock` を持っている間だけ読み書きする。
    private let lock = NSLock()
    private var calls = 0
    let prefix: String

    init(prefix: String) {
        self.prefix = prefix
    }

    var count: Int { lock.withLock { calls } }

    func fetch(_ request: JsonValue) async throws -> JsonValue {
        lock.withLock { calls += 1 }
        return .string(prefix + (request["label"]?.stringValue ?? ""))
    }
}

/// 報告を貯める。
private final class Issues: @unchecked Sendable {
    // 不変条件: `issues` は `lock` を持っている間だけ読み書きする。
    private let lock = NSLock()
    private var issues: [SduiIssue] = []

    func append(_ issue: SduiIssue) {
        lock.lock()
        issues.append(issue)
        lock.unlock()
    }

    var codes: [SduiIssue.Code] {
        lock.lock()
        defer { lock.unlock() }
        return issues.map(\.code)
    }
}
#endif
