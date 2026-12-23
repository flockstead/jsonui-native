import Foundation
import XCTest
@testable import JsonUICore

private enum WideAction: JsonUIAppAction, Equatable {
    case setId(id: Int64)
    case tune(rate: Double?)
    case logout
}

private enum WideRoute: JsonUIAppRoute, Equatable {
    case item(id: Int64)
}

/// `JsonUIAppDecoder` は `params` の値をそのまま読み、文字列を経由しない（Kotlin の kotlinx.serialization と同じ値に読む）。
final class AppDecoderNumbersTests: XCTestCase {
    private func nested(_ depth: Int) -> JsonValue {
        var value: JsonValue = 1
        for _ in 0 ..< depth { value = .object(["a": value]) }
        return value
    }

    /// 2^60 は Double で正確に持てる整数。JSON の `1152921504606846976` は、Int64 にその値で読める（Kotlin の Long はそう読む）。
    func testInt64ReadsTheExactIntegerOfADouble() throws {
        let params = try JsonValue.parse(#"{"id": 1152921504606846976}"#)
        guard case let .decoded(action) = JsonUIAppDecoder.decode(WideAction.self, name: "setId", params: params) else {
            return XCTFail("must decode")
        }
        XCTAssertEqual(action, .setId(id: 1_152_921_504_606_846_976))
    }

    /// Int64 の最小値（-2^63）も Double で正確に持てる。範囲の中なので読める（Kotlin の Long は読む）。2^63 は範囲の外。
    func testInt64MinimumIsInRange() throws {
        let params = try JsonValue.parse(#"{"id": -9223372036854775808}"#)
        let result = JsonUIAppDecoder.decode(WideAction.self, name: "setId", params: params)
        guard case let .decoded(action) = result else { return XCTFail("got \(result)") }
        XCTAssertEqual(action, .setId(id: Int64.min))
        let over = JsonUIAppDecoder.decode(WideAction.self, name: "setId", params: ["id": .number(0x1p63)])
        guard case let .mismatch(reason) = over else { return XCTFail("got \(over)") }
        XCTAssertEqual(reason, "'id' has a wrong value")
    }

    /// アプリのコードから作った行き先（`target`）を当て直す（`match`）と、同じ値に戻る（Int64 でも）。
    func testARouteWithAnInt64RoundTrips() throws {
        let routes = JsonUIAppRoutes(WideRoute.self)
        let route = WideRoute.item(id: 1 << 60)
        let target = try routes.target(route)
        guard case let .route(back) = routes.match(target.route, params: target.params) else { return XCTFail("must match") }
        XCTAssertEqual(back, route)
    }

    /// 数でない値（NaN・無限大。アプリの `env` から `${}` で入りうる）を、`Optional` の「値が無い」として読まない（Kotlin は形が合わない）。
    func testNonFiniteNumbersDoNotBecomeAbsentValues() {
        for value in [Double.nan, .infinity, -.infinity] {
            let result = JsonUIAppDecoder.decode(WideAction.self, name: "tune", params: ["rate": .number(value)])
            guard case let .mismatch(reason) = result else { XCTFail("\(value): got \(result)"); continue }
            XCTAssertEqual(reason, "'rate' has a wrong type")
        }
        guard case .decoded(.tune(rate: nil)) = JsonUIAppDecoder.decode(WideAction.self, name: "tune", params: ["rate": nil]) else {
            return XCTFail("null is an absent value")
        }
    }

    /// 入れ子の深さの上限（512。仕様 5.5 節）ちょうどの `params` も、読まない余分なキーは無視して読める（Kotlin は読む）。
    /// 上限はパースで守るので、型に読むところでは深さで断らない（cap+1 も読む）。
    func testParamsAtTheJsonDepthCapAreDecoded() {
        for extra in [510, 511, 512] {
            // params の深さは extra + 1（cap-1・cap・cap+1）。
            let result = JsonUIAppDecoder.decode(WideAction.self, name: "logout", params: ["extra": nested(extra)])
            guard case .decoded(.logout) = result else { XCTFail("params depth \(extra + 1): got \(result)"); continue }
        }
    }
}
