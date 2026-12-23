import XCTest
@testable import JsonUICore

/// 共有の表 `schema/samples/video/playback.json`（画面の中で再生する動画の選び方）と `visibility.json`（見え方の計算）。Kotlin の `VideoPlaybackTest` と同じ。
final class VideoPlaybackTests: XCTestCase {
    func testPlaybackTable() throws {
        let file = try XCTUnwrap(Samples.files("video").first { $0.lastPathComponent == "playback.json" })
        let cases = try XCTUnwrap(try Samples.load(file)["cases"]?.arrayValue)
        XCTAssertFalse(cases.isEmpty)
        for c in cases {
            let name = c["name"]?.stringValue ?? "?"
            var playback = JsonUIVideoPlayback()
            for (i, step) in (c["steps"]?.arrayValue ?? []).enumerated() {
                let label = "\(name) #\(i)"
                let event = try XCTUnwrap(step["event"], label)
                playback = playback.next(try Self.event(event, label))
                // String の == は正規等価で比べるので、コードポイントの並びで比べる。
                XCTAssertEqual(playback.playing.map { Array($0.unicodeScalars) }, step["playing"]?.stringValue.map { Array($0.unicodeScalars) }, label)
                if let byUser = step["startedByUser"]?.boolValue {
                    XCTAssertEqual(playback.startedByUser, byUser, label)
                }
                if let prepared = step["prepared"]?.arrayValue {
                    let expected = try prepared.map { try XCTUnwrap($0.stringValue, "\(label) prepared") }
                    XCTAssertEqual(playback.prepared.map { Array($0.unicodeScalars) }, expected.map { Array($0.unicodeScalars) }, "\(label) prepared")
                    for id in expected { XCTAssertTrue(playback.isPrepared(id), "\(label) isPrepared \(id)") }
                }
                for id in try (step["notPrepared"]?.arrayValue ?? []).map({ try XCTUnwrap($0.stringValue, "\(label) notPrepared") }) {
                    XCTAssertFalse(playback.isPrepared(id), "\(label) not isPrepared \(id)")
                }
            }
        }
    }

    func testVisibilityTable() throws {
        let file = try XCTUnwrap(Samples.files("video").first { $0.lastPathComponent == "visibility.json" })
        let cases = try XCTUnwrap(try Samples.load(file)["cases"]?.arrayValue)
        XCTAssertFalse(cases.isEmpty)
        for c in cases {
            let name = c["name"]?.stringValue ?? "?"
            let event = JsonUIVideoPlayback.visible(
                id: "v", frame: try Self.rect(c["frame"], name), window: try Self.rect(c["window"], name),
                rightToLeft: try XCTUnwrap(c["rightToLeft"]?.boolValue, name), autoplay: true
            )
            guard case let .visible(_, fraction, top, leading, _) = event else { return XCTFail(name) }
            let expect = c["expect"]
            XCTAssertEqual(fraction, try Self.number(expect?["fraction"]), accuracy: 1e-9, name)
            try Self.assertSame(top, Self.number(expect?["top"]), "\(name) top")
            try Self.assertSame(leading, Self.number(expect?["leading"]), "\(name) leading")
        }
    }

    /// NaN どうしも同じとみなす。
    private static func assertSame(_ actual: Double, _ expected: Double, _ label: String) {
        if expected.isNaN { XCTAssertTrue(actual.isNaN, label) } else { XCTAssertEqual(actual, expected, accuracy: 1e-9, label) }
    }

    private static func rect(_ value: JsonValue?, _ label: String) throws -> JsonUIVideoPlayback.Rect {
        let n = try XCTUnwrap(value?.arrayValue, label)
        XCTAssertEqual(n.count, 4, label)
        return JsonUIVideoPlayback.Rect(x: try number(n[0]), y: try number(n[1]), width: try number(n[2]), height: try number(n[3]))
    }

    /// 数か、"Infinity" / "-Infinity" / "NaN" と書いた数。書き忘れは失敗にする。
    private static func number(_ value: JsonValue?) throws -> Double {
        switch value {
        case let .number(n): return n
        case .string("Infinity"): return .infinity
        case .string("-Infinity"): return -.infinity
        case .string("NaN"): return .nan
        default: throw NSError(domain: "VideoPlaybackTests", code: 2, userInfo: [NSLocalizedDescriptionKey: "not a number: \(String(describing: value))"])
        }
    }

    private static func event(_ e: JsonValue, _ label: String) throws -> JsonUIVideoPlayback.Event {
        if let id = e["visible"]?.stringValue {
            return .visible(
                id: id, fraction: try number(e["fraction"]), top: try number(e["top"]), leading: try number(e["leading"]),
                autoplay: try XCTUnwrap(e["autoplay"]?.boolValue, label)
            )
        }
        if let id = e["play"]?.stringValue { return .play(id: id) }
        if let id = e["pause"]?.stringValue { return .pause(id: id) }
        if let id = e["ended"]?.stringValue { return .ended(id: id) }
        if let id = e["failed"]?.stringValue { return .failed(id: id) }
        if let id = e["removed"]?.stringValue { return .removed(id: id) }
        if let active = e["active"]?.boolValue { return .active(active) }
        if case let .array(events)? = e["batch"] {
            return .batch(try events.enumerated().map { try event($1, "\(label) batch[\($0)]") })
        }
        throw NSError(domain: "VideoPlaybackTests", code: 1, userInfo: [NSLocalizedDescriptionKey: "\(label): unknown event"])
    }
}
