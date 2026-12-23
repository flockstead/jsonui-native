#if canImport(SwiftUI)
import Foundation
import XCTest
@testable import JsonUI
@testable import JsonUICore

/// 出たとき（購読を張るとき）は、描いたときの値（`markDrawn`）から変わった所だけを描き直す。何も変わっていなければ、画面をまるごと
/// 描き直さない（大きな画面を開いた直後に 2 回目の長い描画を出さない。Compose の `JsonUIFirstFrameRedrawTest` と同じ項目）。
@MainActor
final class JsonUIFirstFrameRedrawTests: XCTestCase {
    /// `env` に `now` を入れると、時計は進めない（秒の切れ目で `env.now` が進んで合図が動くのを避ける）。
    private func model(env: JsonValue = .object([:])) throws -> JsonUIScreenModel {
        let document = try JsonUIDocument.parse(#"{"state":{"a":"か","b":1},"body":{"type":"text","props":{"text":"${state.a}${env.now}"}}}"#)
        return JsonUIScreenModel(document: document, env: env)
    }

    private func reads(_ json: String) throws -> JsonUIStateReads {
        try JsonUIDocument.parse(#"{"body":"# + json + "}").body.stateReads
    }

    func testNothingChangedSinceDrawnRedrawsNothing() async throws {
        let model = try model(env: ["now": 1_000])
        let (now, all) = (model.nowTicker.tick, model.anyStateTicker.tick)
        model.markDrawn()
        model.start()
        defer { model.stop() }
        try await Task.sleep(for: .milliseconds(100))
        XCTAssertEqual(model.revision, 0)
        XCTAssertEqual(model.nowTicker.tick, now)
        XCTAssertEqual(model.anyStateTicker.tick, all)
    }

    /// 描いた後に書いた `state` のキーは、そのキーを読むノードだけを描き直す（画面ごとではない）。
    func testStateWrittenBeforeStartMovesOnlyThatKey() async throws {
        let model = try model()
        let a = model.stateTickers.ticker(for: try reads(#"{"type":"text","props":{"text":"${state.a}"}}"#))
        let b = model.stateTickers.ticker(for: try reads(#"{"type":"text","props":{"text":"${state.b}"}}"#))
        let (ta, tb) = (a.tick, b.tick)
        model.markDrawn()
        try model.store.set("か\u{3099}❤️", at: JsonPath(["state", "a"]))
        model.start()
        defer { model.stop() }
        XCTAssertEqual(a.tick, ta + 1)
        try await Task.sleep(for: .milliseconds(100))
        XCTAssertEqual(a.tick, ta + 1)
        XCTAssertEqual(b.tick, tb)
        XCTAssertEqual(model.revision, 0)
    }

    /// `env` の `now` だけが進んでいたら、`env.now` を読むノードだけを描き直す。
    func testNowAdvancedBeforeStartMovesOnlyNow() async throws {
        let model = try model()
        let now = model.nowTicker.tick
        model.markDrawn()
        // 時刻はミリ秒なので、同じミリ秒で書かないよう少し待つ。
        try await Task.sleep(for: .milliseconds(5))
        model.updateEnv(.object([:]))
        model.start()
        defer { model.stop() }
        XCTAssertGreaterThanOrEqual(model.nowTicker.tick, now + 1)
        XCTAssertEqual(model.revision, 0)
    }

    /// `env` の `now` 以外の値が変わっていたら、変わったキーを読むノードの合図だけを進める（仕様 2.2 節。画面ごとには描き直さない）。
    func testEnvChangedBeforeStartMovesOnlyThatKey() async throws {
        let model = try model()
        let locale = model.envTickers.ticker(for: try JsonUIDocument.parse(#"{"body":{"type":"text","props":{"text":"${env.locale}・❤️"}}}"#).body.envReads)
        let other = model.envTickers.ticker(for: try JsonUIDocument.parse(#"{"body":{"type":"text","props":{"text":"${env.other}"}}}"#).body.envReads)
        let (localeTick, otherTick) = (locale.tick, other.tick)
        model.markDrawn()
        model.updateEnv(["locale": "ja"])
        model.start()
        defer { model.stop() }
        XCTAssertEqual(locale.tick, localeTick + 1)
        try await Task.sleep(for: .milliseconds(100))
        XCTAssertEqual(other.tick, otherTick)
        XCTAssertEqual(model.revision, 0)
    }

    /// `nodeData`・画面の `data` が変わっていたら、変わった名前を読むノードの合図だけを進める（仕様 2.2 節。画面ごとには描き直さない）。
    func testDataChangedBeforeStartMovesOnlyThatName() throws {
        let nodeData = try model()
        let reads = try JsonUIDocument.parse(#"{"body":{"type":"text","props":{"text":"${data.list.items}"}}}"#).body.dataReads
        let other = try JsonUIDocument.parse(#"{"body":{"type":"text","props":{"text":"${data.other}"}}}"#).body.dataReads
        let nodeList = nodeData.dataTickers.ticker(for: reads)
        let nodeOther = nodeData.dataTickers.ticker(for: other)
        nodeData.markDrawn()
        nodeData.store.setData(["items": ["が❤️"]], for: "list", owner: "body")
        nodeData.start()
        XCTAssertEqual(nodeData.revision, 0)
        XCTAssertEqual(nodeList.tick, 1)
        XCTAssertEqual(nodeOther.tick, 0)
        nodeData.stop()

        let data = try model()
        let list = data.dataTickers.ticker(for: try JsonUIDocument.parse(#"{"body":{"type":"text","props":{"text":"${data.list.items}"}}}"#).body.dataReads)
        data.markDrawn()
        data.store.setData(["items": ["が❤️"]], for: "list")
        data.start()
        XCTAssertEqual(data.revision, 0)
        XCTAssertEqual(list.tick, 1)
        data.stop()
    }

    /// `state` がオブジェクトでなくなっていたら（どのキーが変わったか言えない）、画面ごと描き直す。
    func testStateReplacedByNonObjectRedrawsTheScreen() throws {
        let model = try model()
        model.markDrawn()
        try model.store.set(1, at: JsonPath(["state"]))
        model.start()
        defer { model.stop() }
        XCTAssertEqual(model.revision, 1)
    }

    /// `state` と `env` の `now` が両方変わっていたら、両方の合図を進める（画面ごとではない）。
    func testNowAndStateChangedBeforeStartMoveBoth() async throws {
        let model = try model()
        let a = model.stateTickers.ticker(for: try reads(#"{"type":"text","props":{"text":"${state.a}"}}"#))
        let (now, ta) = (model.nowTicker.tick, a.tick)
        model.markDrawn()
        try await Task.sleep(for: .milliseconds(5))
        model.updateEnv(.object([:]))
        try model.store.set("が❤️", at: JsonPath(["state", "a"]))
        model.start()
        defer { model.stop() }
        XCTAssertGreaterThanOrEqual(model.nowTicker.tick, now + 1)
        XCTAssertEqual(a.tick, ta + 1)
        XCTAssertEqual(model.revision, 0)
    }

    /// 出ている間に変わった値が、隠れている間（購読を止めている間）に元に戻ったら、出直したときにそのキーを描き直す
    /// （画面は変わった値を描いているので、最初に描いた値と比べると「変わっていない」と取り違える）。
    func testRevertedWhileHiddenRedrawsThatKey() async throws {
        let model = try model()
        let a = model.stateTickers.ticker(for: try reads(#"{"type":"text","props":{"text":"${state.a}"}}"#))
        let ta = a.tick
        model.markDrawn()
        model.start()
        try model.store.set("が❤️", at: JsonPath(["state", "a"]))
        let deadline = ContinuousClock.now + .seconds(2)
        while a.tick == ta, ContinuousClock.now < deadline {
            try await Task.sleep(for: .milliseconds(10))
        }
        XCTAssertEqual(a.tick, ta + 1)
        model.stop()
        try model.store.set("か", at: JsonPath(["state", "a"]))
        model.start()
        defer { model.stop() }
        XCTAssertEqual(a.tick, ta + 2)
        XCTAssertEqual(model.revision, 0)
    }

    /// 描く前に出たら（描いたときの値が無い）、念のため画面ごと描き直す。
    func testStartBeforeDrawingRedrawsTheScreen() throws {
        let model = try model()
        model.start()
        defer { model.stop() }
        XCTAssertEqual(model.revision, 1)
    }
}
#endif
