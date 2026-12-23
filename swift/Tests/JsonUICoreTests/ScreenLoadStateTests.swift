import XCTest
@testable import JsonUICore

/// `schema/samples/screen/load.json` と、Lean の模型（`formal/screen`）が決めた `load-model-random.json`。
/// Kotlin 側（`ScreenLoadStateTest`）と同じ表・同じ判定。
final class ScreenLoadStateTests: XCTestCase {
    func testScreenLoadTable() throws {
        for fileName in ["load.json", "load-model-random.json"] {
            try checkTable(fileName)
        }
    }

    private func checkTable(_ fileName: String) throws {
        let file = try XCTUnwrap(try Samples.files("screen").first { $0.lastPathComponent == fileName }, "\(fileName) is missing")
        let cases = try XCTUnwrap(Samples.load(file)["cases"]?.arrayValue)
        XCTAssertGreaterThan(cases.count, 10)
        for c in cases {
            let name = c["name"]?.stringValue ?? "?"
            let fallback: JsonValue? = c["fallback"].flatMap { value -> JsonValue? in value.isNull ? .none : .some(value) }
            var state = JsonUIScreenLoadState(maxAge: c["maxAge"]?.numberValue, fallback: fallback)
            XCTAssertTrue(Self.published(state).strictlyEquals(c["initial"] ?? .null), "\(name): initial")
            let steps = c["steps"]?.arrayValue ?? []
            XCTAssertFalse(steps.isEmpty, "\(name): no steps")
            // writeCache を出た順に当てたキャッシュの中身。
            var cache: JsonValue = .null
            for (i, step) in steps.enumerated() {
                let label = "\(name) step \(i)"
                let event = step["event"] ?? .null
                let effects: [JsonUIScreenLoadState.Effect]
                switch event.stringValue {
                case "start": effects = state.start()
                case "stop": effects = state.stop()
                case "refresh": effects = state.refresh()
                default:
                    if let entry = event.objectValue?["cacheLoaded"] {
                        let cached: JsonUIScreenLoadState.CacheEntry? = entry.isNull ? .none : JsonUIScreenLoadState.CacheEntry(
                            document: entry["document"] ?? .null, age: entry["age"]?.numberValue ?? .nan
                        )
                        effects = state.cacheLoaded(cached)
                    } else if let id = event["succeeded"]?.numberValue {
                        effects = state.succeeded(id: Int(id), document: event["document"] ?? .null)
                    } else if let id = event["failed"]?.numberValue {
                        let error = JsonUIError(event["message"]?.stringValue ?? "", data: event["data"] ?? .null)
                        effects = state.failed(id: Int(id), error: error)
                    } else {
                        XCTFail("\(label): unknown event \(event)")
                        continue
                    }
                }
                let expected = try (step["effects"]?.arrayValue ?? []).map { try XCTUnwrap($0.stringValue, label) }
                XCTAssertEqual(effects.map(Self.describe), expected, label)
                // writeCache が書くのは、その出来事（succeeded）のドキュメント。
                for case let .writeCache(document) in effects {
                    XCTAssertTrue(document.strictlyEquals(event["document"] ?? .null), "\(label): writeCache \(document)")
                    cache = document
                }
                let published = step["published"] ?? .null
                XCTAssertTrue(Self.published(state).strictlyEquals(published), "\(label): \(Self.published(state)), expected \(published)")
            }
            if let expected = c["cache"] {
                XCTAssertTrue(cache.strictlyEquals(expected), "\(name): cache \(cache), expected \(expected)")
            }
        }
    }

    /// NaN の経過と NaN の maxAge は古いとみなす（表の JSON には書けないので、ここで確かめる）。
    func testNaNIsStale() {
        var state = JsonUIScreenLoadState(maxAge: 60)
        _ = state.start()
        XCTAssertEqual(state.cacheLoaded(.init(document: 1, age: .nan)), [.fetch(id: 1)])
        var nanMax = JsonUIScreenLoadState(maxAge: .nan)
        _ = nanMax.start()
        XCTAssertEqual(nanMax.cacheLoaded(.init(document: 1, age: 0)), [.fetch(id: 1)])
        var infinite = JsonUIScreenLoadState(maxAge: .infinity)
        _ = infinite.start()
        XCTAssertEqual(infinite.cacheLoaded(.init(document: 1, age: 1e300)), [])
    }

    static func published(_ s: JsonUIScreenLoadState) -> JsonValue {
        let error: JsonValue = s.error.map { ["message": .string($0.message), "data": $0.data] } ?? .null
        return [
            "phase": .string(s.phase.rawValue),
            "source": s.source.map { .string($0.rawValue) } ?? .null,
            "document": s.document ?? .null,
            "refreshing": .bool(s.refreshing),
            "error": error,
        ]
    }

    static func describe(_ effect: JsonUIScreenLoadState.Effect) -> String {
        switch effect {
        case .readCache: "readCache"
        case let .fetch(id): "fetch \(id)"
        case let .cancel(id): "cancel \(id)"
        case .writeCache: "writeCache"
        }
    }
}
