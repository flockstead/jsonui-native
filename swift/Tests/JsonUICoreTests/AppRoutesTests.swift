import Foundation
import XCTest
@testable import JsonUICore

/// 表の型（Kotlin の `AppRoutesTest` と同じ宣言）。
private enum TableRoute: JsonUIAppRoute, Equatable {
    case settings
    case product(id: String)
    case search(query: String?)
    case page(number: Int32)
    case マイページ
}

/// 値のラベルが日本語の型（濁点を含む。Kotlin なら `@SerialName("キーワード")`）。
private enum KeywordRoute: JsonUIAppRoute, Equatable {
    case search(キーワード: String)
}

/// 日本語の値の enum（濁点を含む。Kotlin なら `@SerialName("でんわ")`）。
private enum ContactKind: String, Codable, Equatable {
    case phone = "でんわ"
}

/// 値が ``ContactKind`` の型（Kotlin なら `data class Contact(val kind: ContactKind)`）。
private enum ContactRoute: JsonUIAppRoute, Equatable {
    case contact(kind: ContactKind)
}

/// 合成した enum でない型（読めない）。
private enum RawRoute: String, JsonUIAppRoute {
    case settings
}

/// `schema/samples/app-types/routes.json`。Kotlin 側（`AppRoutesTest`）と同じ表・同じ判定。
final class AppRoutesTests: XCTestCase {
    private func cases() throws -> [JsonValue] {
        let file = try XCTUnwrap(Samples.files("app-types").first { $0.lastPathComponent == "routes.json" })
        return try XCTUnwrap(Samples.load(file)["cases"]?.arrayValue)
    }

    func testMatchesTheTable() throws {
        let cases = try cases()
        XCTAssertGreaterThan(cases.count, 20)
        let issues = Reports()
        let routes = JsonUIAppRoutes(TableRoute.self, report: issues.add)
        for c in cases {
            let name = c["name"]?.stringValue ?? "?"
            let route = try XCTUnwrap(c["route"]?.stringValue, name)
            let params = c["params"] ?? .null
            let expect = c["expect"] ?? .null
            let before = issues.keys.count
            XCTAssertEqual(routes.contains(route), expect != "other", "\(name): contains")
            switch routes.match(route, params: params) {
            case let .route(matched):
                let target = try routes.target(matched)
                let expected = try XCTUnwrap(expect["target"], "\(name): got \(matched)")
                XCTAssertEqual(target.route, expected["route"]?.stringValue, name)
                XCTAssertTrue(expected["params"]?.strictlyEquals(target.params) == true, "\(name): got \(target.params)")
                XCTAssertEqual(issues.keys.count, before, "\(name): reported")
            case let .invalid(reason):
                XCTAssertEqual(expect, "invalid", "\(name): \(reason)")
                XCTAssertTrue(reason.hasPrefix("\(route): params do not match: "), "\(name): \(reason)")
                XCTAssertEqual(issues.keys.dropFirst(before), ["invalidNavigation@route:\(route)"], name)
            case .other:
                XCTAssertEqual(expect, "other", name)
                XCTAssertEqual(issues.keys.count, before, "\(name): reported")
            }
        }
    }

    /// 履歴の項目からも同じに当てる。アプリのコードから作った行き先を当て直すと、同じ値に戻る。
    func testEntriesAndRoundTrips() throws {
        let routes = JsonUIAppRoutes(TableRoute.self)
        let entry = JsonUINavigationStack.Entry(id: 1, route: "product", params: ["id": "か\u{3099}"], presentation: .push())
        guard case .route(.product(id: "か\u{3099}")) = routes.match(entry) else { return XCTFail("\(routes.match(entry))") }
        for route: TableRoute in [.settings, .product(id: "🍵"), .search(query: nil), .search(query: "❤️"), .page(number: -3), .マイページ] {
            let target = try routes.target(route)
            guard case let .route(back) = routes.match(target.route, params: target.params) else { return XCTFail("\(route)") }
            XCTAssertEqual(back, route)
        }
    }

    /// `params` のキーも、名前と同じくスカラーの並びで比べる（NFD の「ト + U+3099」の「ド」は別のキー。仕様 8 節の読み出しは
    /// 完全一致。Kotlin の kotlinx.serialization は別のキーとして読まず、invalid になる）。
    func testParamKeysCompareScalars() {
        let routes = JsonUIAppRoutes(KeywordRoute.self)
        let nfc = routes.match("search", params: ["キーワード": "珈琲"])
        guard case .route(.search(キーワード: "珈琲")) = nfc else { return XCTFail("NFC key must match: \(nfc)") }
        let nfd = routes.match("search", params: ["キーワート\u{3099}": "珈琲"])
        guard case .invalid = nfd else { return XCTFail("NFD key must not match: \(nfd)") }
    }

    /// 文字列の値の enum（`String` の raw value。Kotlin は `@SerialName`）も、スカラーの並びで比べる（NFD の「て + U+3099」の
    /// 「で」は別の値。Kotlin の kotlinx.serialization は別の値として読まず、invalid になる）。
    func testParamEnumValuesCompareScalars() {
        let routes = JsonUIAppRoutes(ContactRoute.self)
        let nfc = routes.match("contact", params: ["kind": "でんわ"])
        guard case .route(.contact(kind: .phone)) = nfc else { return XCTFail("NFC value must match: \(nfc)") }
        let nfd = routes.match("contact", params: ["kind": "て\u{3099}んわ"])
        guard case .invalid = nfd else { return XCTFail("NFD value must not match: \(nfd)") }
    }

    /// 読めない形の型は、どの名前も型に無いとみなし、当てるたびに報告する。行き先も作れない。
    func testUnsupportedTypesReport() {
        let issues = Reports()
        let routes = JsonUIAppRoutes(RawRoute.self, report: issues.add)
        XCTAssertFalse(routes.contains("settings"))
        XCTAssertEqual(issues.keys, [], "contains does not report")
        guard case .other = routes.match("settings") else { return XCTFail("must be other") }
        XCTAssertEqual(issues.keys, ["invalidNavigation@route:settings"])
        XCTAssertThrowsError(try routes.target(.settings))
    }
}

/// 報告を集める（報告の関数はどのスレッドからも呼ばれうる）。
private final class Reports: @unchecked Sendable {
    private let lock = NSLock()
    private var items: [String] = []

    var keys: [String] { lock.withLock { items } }

    func add(_ issue: JsonUIIssue) {
        lock.withLock { items.append(issue.key) }
    }
}
