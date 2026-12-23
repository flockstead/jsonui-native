#if canImport(SwiftUI)
import Foundation
import SwiftUI
import XCTest
@testable import JsonUI
@testable import JsonUICore

/// `env.now` だけが進んだときは、`env.now` を読むノードだけを描き直す（仕様 5.4 節。#368。Compose の `JsonUINowRedrawTest` と同じ項目）。
/// 画面のモデルの `revision`（画面全体を描き直す合図）は進めず、`nowTicker`（時刻を読むノードだけが購読する）だけを進める。
@MainActor
final class JsonUINowRedrawTests: XCTestCase {
    private func env(_ now: Double, locale: String = "ja") -> JsonValue {
        .object(["now": .number(now), "locale": .string(locale)])
    }

    func testOnlyNowMovesTheTickerAndNotTheRevision() async throws {
        let document = try JsonUIDocument.parse(#"""
        {"body":{"type":"column","children":[
          {"type":"text","props":{"text":"残り ${1000 - env.now} 秒・⏰"}},
          {"type":"text","props":{"text":"${env.locale}"}}
        ]}}
        """#)
        let model = JsonUIScreenModel(document: document, env: env(2))
        model.start()
        defer { model.stop() }
        // 購読が回り出して、出たときの 1 回の描き直しが済むのを待つ。
        try await Task.sleep(for: .milliseconds(50))
        let revision = model.revision
        let tick = model.nowTicker.tick

        model.updateEnv(env(3))
        try await waitUntil { model.nowTicker.tick == tick + 1 }
        model.updateEnv(env(4))
        try await waitUntil { model.nowTicker.tick == tick + 2 }
        XCTAssertEqual(model.revision, revision)

        // 時刻のほかも変わった: 変わったキー（locale）を読むノードの合図だけを進める（画面ごとには描き直さない）。
        let locale = model.envTickers.ticker(for: try JsonUIDocument.parse(#"{"body":{"type":"text","props":{"text":"${env.locale}"}}}"#).body.envReads)
        let localeTick = locale.tick
        model.updateEnv(env(4, locale: "en"))
        try await waitUntil { locale.tick == localeTick + 1 }
        XCTAssertEqual(model.nowTicker.tick, tick + 2)
        XCTAssertEqual(model.revision, revision)

        // 文脈の env は Store の今の値になる（時刻を読むノードがそれで評価する）。
        model.updateEnv(env(5, locale: "en"))
        try await waitUntil { model.nowTicker.tick == tick + 3 }
        let stale = JsonUIScope(values: ["env": env(4, locale: "en")])
        let fresh = JsonUIRenderContext(
            model: model, runner: JsonUIActionRunner(store: model.store), scope: stale, theme: nil, report: nil,
            imageProvider: nil, asyncPlaceholder: nil, components: JsonUIComponents(), dataScope: JsonUIDataScope(),
            makeScope: { _ in stale }, makeRunner: { _ in JsonUIActionRunner(store: model.store) }
        ).refreshing(env: true, state: false)
        XCTAssertEqual(fresh.scope.values["env"], env(5, locale: "en"))
    }

    /// env だけを今の値にするときは比べずに入れ替える。Swift の `==` は NFC と NFD を同じとみなすので、比べると古い NFD の値のまま評価しうる。
    func testRefreshingEnvReplacesNFDWithNFC() throws {
        let document = try JsonUIDocument.parse(#"{"body":{"type":"text","props":{"text":"${length(env.name)}"}}}"#)
        let nfc = JsonValue.object(["name": .string("\u{304C}")])
        let model = JsonUIScreenModel(document: document, env: nfc)
        let stale = JsonUIScope(values: ["env": .object(["name": .string("\u{304B}\u{3099}")])])
        let fresh = JsonUIRenderContext(
            model: model, runner: JsonUIActionRunner(store: model.store), scope: stale, theme: nil, report: nil,
            imageProvider: nil, asyncPlaceholder: nil, components: JsonUIComponents(), dataScope: JsonUIDataScope(),
            makeScope: { _ in stale }, makeRunner: { _ in JsonUIActionRunner(store: model.store) }
        ).refreshing(env: true, state: false)
        XCTAssertTrue((fresh.scope.values["env"] ?? .null).strictlyEquals(nfc))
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
#endif
