import Foundation
import XCTest
@testable import JsonUICore

/// 日時を値に持つ行き先とアクション。
private enum DatedRoute: JsonUIAppRoute, Equatable {
    case event(at: Date)
}

private enum DatedAction: JsonUIAppAction, Equatable {
    case remind(at: Date)
}

/// `Date` は ISO 8601 の文字列で読み書きする（書く側は `JsonValue(encoding:)`・`target` と同じ。Kotlin の `kotlin.time.Instant` と同じ）。
final class AppDatesTests: XCTestCase {
    /// target が書いた日時（ISO 8601 の文字列。応答・env の Date と同じ形）を、match で同じ値に読み戻せる。
    /// 応答で受け取った日時の文字列を、そのままアクションの params に渡しても読める。
    func testDatesRoundTrip() throws {
        let at = Date(timeIntervalSince1970: 1_795_428_000.25)
        let routes = JsonUIAppRoutes(DatedRoute.self)
        let target = try routes.target(.event(at: at))
        XCTAssertEqual(target.params, ["at": "2026-11-23T10:00:00.250Z"])
        let match = routes.match(target.route, params: target.params)
        if case let .route(back) = match { XCTAssertEqual(back, .event(at: at)) } else { XCTFail("\(match)") }

        let response = try JsonValue(encoding: ["at": at])
        let decoded = JsonUIAppActions<DatedAction>.decode(name: "remind", params: response)
        if case let .decoded(action) = decoded { XCTAssertEqual(action, .remind(at: at)) } else { XCTFail("\(decoded)") }
    }

    /// 秒の小数が無い文字列も読める。数（基準日からの秒）・ISO 8601 でない文字列は形が合わない（31 年ずれた日時にしない）。
    func testDatesReadOnlyISO8601Strings() {
        let whole = JsonUIAppActions<DatedAction>.decode(name: "remind", params: ["at": "2026-11-23T10:00:00Z"])
        if case let .decoded(action) = whole {
            XCTAssertEqual(action, .remind(at: Date(timeIntervalSince1970: 1_795_428_000)))
        } else {
            XCTFail("\(whole)")
        }
        for value: JsonValue in [1_795_428_000, "2026-11-23", "明日", "", .null, true] {
            let result = JsonUIAppActions<DatedAction>.decode(name: "remind", params: ["at": value])
            guard case .mismatch = result else { XCTFail("\(value): got \(result)"); continue }
        }
    }
}
