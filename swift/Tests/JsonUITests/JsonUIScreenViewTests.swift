#if canImport(SwiftUI)
import Foundation
import SwiftUI
import XCTest
@testable import JsonUI
import JsonUICore

/// `JsonUIScreenView` の箱が、環境の fetcher で取得し、読み込み役の状態を出すこと。
/// 状態の移り変わりはコアのテスト（`ScreenLoaderTests`）で確かめるので、ここではつなぎ方を見る。
/// ImageRenderer では onAppear が走らないので、箱の `loader` を直に動かす。
@MainActor
final class JsonUIScreenViewTests: XCTestCase {
    private struct DocumentFetcher: JsonUIDataFetcher {
        func fetch(_ request: JsonValue) async throws -> JsonValue {
            ["body": ["type": "text", "props": ["text": "取得 か\u{3099} ❤️"]]]
        }
    }

    func testModelFetchesWithTheCurrentFetcher() async {
        let model = JsonUIScreenViewModel(request: ["screen": "ホーム"], cache: nil, maxAge: nil, fallback: nil)
        model.services.update(fetcher: DocumentFetcher(), strings: JsonUIStrings(), report: nil)
        XCTAssertEqual(model.snapshot.phase, .idle)
        model.loader.start()
        await waitUntil("ready") { model.snapshot.phase == .ready }
        XCTAssertEqual(model.snapshot.source, .network)
        XCTAssertEqual(model.snapshot.document?.body.props["text"]?.stringValue, "取得 か\u{3099} ❤️")
        XCTAssertEqual(model.snapshot.documentRevision, 1)
        model.loader.stop()
    }

    /// 失敗の後に `retry` を呼ぶと取得し直し、成功したら画面を出す。
    func testRetryFetchesAgain() async {
        final class Calls: @unchecked Sendable {
            private let lock = NSLock()
            private var count = 0
            func next() -> Int { lock.withLock { count += 1; return count } }
        }
        struct Fetcher: JsonUIDataFetcher {
            let calls: Calls
            func fetch(_ request: JsonValue) async throws -> JsonValue {
                if calls.next() == 1 { throw JsonUIError("offline") }
                return ["body": ["type": "text", "props": ["text": "❤️"]]]
            }
        }
        let model = JsonUIScreenViewModel(request: "home", cache: nil, maxAge: nil, fallback: nil)
        model.services.update(fetcher: Fetcher(calls: Calls()), strings: JsonUIStrings(), report: nil)
        model.loader.start()
        await waitUntil("failed") { model.snapshot.phase == .failed }
        model.retry()
        await waitUntil("ready") { model.snapshot.phase == .ready }
        model.loader.stop()
    }

    /// リクエストか束が変わったときだけ番号が進む（進むと読み込み役を作り直す）。
    func testIdentityAdvancesOnlyWhenTheRequestOrLibraryChanges() throws {
        let library = try JsonUIComponentLibrary.parse(#"{ "version": 1, "components": { "a": { "body": { "type": "divider" } } } }"#)
        let identity = JsonUIScreenIdentity()
        XCTAssertEqual(identity.revision(request: ["q": "が"], componentLibrary: .empty), 0)
        XCTAssertEqual(identity.revision(request: ["q": "が"], componentLibrary: .empty), 0)
        XCTAssertEqual(identity.revision(request: ["q": "か\u{3099}"], componentLibrary: .empty), 1)
        XCTAssertEqual(identity.revision(request: ["q": "か\u{3099}"], componentLibrary: library), 2)
        XCTAssertEqual(identity.revision(request: ["q": "か\u{3099}"], componentLibrary: library), 2)
        // 束の中の合成の違い（NFC と NFD）だけでも作り直す。
        let nfc = try JsonUIComponentLibrary.parse(#"{ "version": 1, "components": { "a": { "args": { "t": "が" }, "body": { "type": "divider" } } } }"#)
        let nfd = try JsonUIComponentLibrary.parse(#"{ "version": 1, "components": { "a": { "args": { "t": "か\u3099" }, "body": { "type": "divider" } } } }"#)
        XCTAssertEqual(identity.revision(request: ["q": "か\u{3099}"], componentLibrary: nfc), 3)
        XCTAssertEqual(identity.revision(request: ["q": "か\u{3099}"], componentLibrary: nfd), 4)
    }

    func testModelWithoutFetcherShowsFallback() async {
        let issues = IssueKeys()
        let model = JsonUIScreenViewModel(
            request: "home", cache: nil, maxAge: nil, fallback: ["body": ["type": "text", "props": ["text": "同梱"]]]
        )
        model.services.update(fetcher: nil, strings: JsonUIStrings(), report: { issues.append($0.key) })
        model.loader.start()
        await waitUntil("fallback") { model.snapshot.source == .fallback }
        XCTAssertEqual(model.snapshot.error, JsonUIError("no fetcher"))
        await waitUntil("reported") { issues.values == ["screenLoadFailed@screen"] }
        model.loader.stop()
    }

    /// 渡した部品の束を、取得した画面のパースに使う（束の部品が展開される）。
    func testModelParsesWithTheComponentLibrary() async throws {
        let library = try JsonUIComponentLibrary.parse(#"""
        { "version": 1, "components": { "greeting": {
          "args": { "name": "名無し" },
          "body": { "type": "text", "props": { "text": "${args.name} か\u3099 ❤️" } } } } }
        """#)
        XCTAssertEqual(library.issues, [])
        struct Fetcher: JsonUIDataFetcher {
            func fetch(_ request: JsonValue) async throws -> JsonValue {
                ["body": ["type": "@component/greeting", "args": ["name": "ゆき"]]]
            }
        }
        let model = JsonUIScreenViewModel(request: "home", cache: nil, maxAge: nil, fallback: nil, componentLibrary: library)
        model.services.update(fetcher: Fetcher(), strings: JsonUIStrings(), report: nil)
        model.loader.start()
        await waitUntil("ready") { model.snapshot.phase == .ready }
        let document = try XCTUnwrap(model.snapshot.document)
        XCTAssertEqual(document.issues, [])
        XCTAssertEqual(document.body.type, "text")
        model.loader.stop()
    }

    /// 言語を切り替えたら（アプリは `.id(locale)` で箱を作り直す）、その言語のリクエストで取り直す（#1626）。
    /// キャッシュの鍵もリクエストなので、前の言語の版を出さない。戻したときは前の言語の版を出す。
    func testSwitchingTheLocaleFetchesThatLanguage() async throws {
        final class Seen: @unchecked Sendable {
            private let lock = NSLock()
            private var tags: [String?] = []
            var values: [String?] { lock.withLock { tags } }
            func append(_ tag: String?) { lock.withLock { tags.append(tag) } }
        }
        struct Fetcher: JsonUIDataFetcher {
            let seen: Seen
            func fetch(_ request: JsonValue) async throws -> JsonValue {
                let locale = request["locale"]?.stringValue
                seen.append(locale)
                let text: JsonValue = locale == "en" ? "Cart ❤️" : "カート か\u{3099} ❤️"
                return ["body": ["type": "text", "props": ["text": text]]]
            }
        }
        let seen = Seen()
        let cache = JsonUIMemoryScreenCache()
        func load(_ tag: String) async throws -> String? {
            let locale = try XCTUnwrap(JsonUILocale(tag: tag))
            let model = JsonUIScreenViewModel(
                request: ["screen": "cart", "locale": .string(locale.language)], cache: cache, maxAge: nil, fallback: nil
            )
            model.services.update(fetcher: Fetcher(seen: seen), strings: JsonUIStrings(), report: nil)
            model.loader.start()
            await waitUntil("ready \(tag)") { model.snapshot.phase == .ready }
            defer { model.loader.stop() }
            return model.snapshot.document?.body.props["text"]?.stringValue
        }
        let japanese = try await load("ja_JP")
        XCTAssertEqual(japanese, "カート か\u{3099} ❤️")
        let english = try await load("en-us")
        XCTAssertEqual(english, "Cart ❤️")
        XCTAssertEqual(Array(seen.values.prefix(2)), ["ja", "en"])
        let back = try await load("ja-JP")
        XCTAssertEqual(back, "カート か\u{3099} ❤️")
    }

    /// 出すものがあれば中身を描き、無ければプレースホルダを描く（どちらも落ちずに絵ができる）。
    func testRendersWithoutDocument() {
        let renderer = ImageRenderer(content: JsonUIScreenView(request: "home").frame(width: 10, height: 10))
        XCTAssertNotNil(renderer.cgImage)
    }

    /// 報告の `code@location` を集める（報告先はどのスレッドからも呼ばれうる）。
    private final class IssueKeys: @unchecked Sendable {
        private let lock = NSLock()
        private var keys: [String] = []
        var values: [String] { lock.withLock { keys } }
        func append(_ key: String) { lock.withLock { keys.append(key) } }
    }

    private func waitUntil(_ label: String, _ condition: @MainActor () -> Bool) async {
        let deadline = Date().addingTimeInterval(5)
        while !condition() {
            if Date() > deadline {
                XCTFail("timed out waiting for \(label)")
                return
            }
            try? await Task.sleep(nanoseconds: 1_000_000)
        }
    }
}
#endif
