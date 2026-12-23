import Foundation
import XCTest
@testable import JsonUICore

/// 表の型（Kotlin の `AppRequestsTest` と同じ宣言）。
private enum TableRequest: JsonUIAppRequest {
    case product(id: String)
    case reviews(id: String, cursor: String?)
    case featured
    case count(limit: Int32)
    case raw
    case ごはん
    case spellings
}

private struct Item: Encodable {
    let id: String
    let name: String
    let price: Int32
    let tags: [String]
    let note: String?
    let rating: Double
    let inStock: Bool
    let counts: [String: Int32]
}

private struct Review: Encodable {
    let stars: Int32
    let text: String
    var helpful: Int32 = 0
}

private struct Page: Encodable {
    let items: [Review]
    let next: String?
}

/// 正規等価な 2 つの綴りのキーを、NFC の「が」→ 1、NFD の「か + U+3099」→ 2 の順に書く応答
/// （Swift の辞書には両方を入れられないので、キーを直に書く。Kotlin は `Map` にそのまま入る）。
private struct Spellings: Encodable {
    private struct Key: CodingKey {
        let stringValue: String
        var intValue: Int? { nil }

        init(stringValue: String) {
            self.stringValue = stringValue
        }

        init?(intValue: Int) {
            nil
        }
    }

    func encode(to encoder: any Encoder) throws {
        var container = encoder.container(keyedBy: Key.self)
        try container.encode(1, forKey: Key(stringValue: "\u{304C}"))
        try container.encode(2, forKey: Key(stringValue: "\u{304B}\u{3099}"))
    }
}

/// 表の応答（Kotlin と同じ）。
@Sendable
private func respond(_ request: TableRequest) async throws -> any Encodable {
    switch request {
    case let .product(id):
        Item(
            id: id, name: "珈琲", price: 480, tags: ["hot", "🍵"], note: nil, rating: 4.5, inStock: true, counts: ["hot": 1, "珈琲": 2]
        )
    case let .reviews(id, cursor):
        Page(items: [Review(stars: 5, text: id)], next: cursor)
    case .featured:
        ["が", "❤️"]
    case let .count(limit):
        limit == -1 ? Double.nan : Double(limit)
    case .raw:
        ["a": nil, "b": [1, ["c": "が"]]] as JsonValue
    case .ごはん:
        ["🍚"]
    case .spellings:
        Spellings()
    }
}

/// JSON の名前と case の名前が違う型。
private enum DottedRequest: JsonUIAppRequest {
    case cafeProducts
    case cafeProduct(id: String)

    enum CodingKeys: String, CodingKey {
        case cafeProducts = "cafe.products"
        case cafeProduct = "cafe.product"
    }
}

/// 名前が型に無いリクエストを受ける。
private struct Next: JsonUIDataFetcher {
    func fetch(_ request: JsonValue) async throws -> JsonValue { "next" }

    func values(_ request: JsonValue) -> AsyncThrowingStream<JsonValue, any Error>? {
        AsyncThrowingStream { $0.yield("subscribed"); $0.finish() }
    }
}

/// 合成した enum でない型（読めない）。
private struct NotAnEnum: JsonUIAppRequest {
    let endpoint: String
}

/// `schema/samples/app-types/requests.json`。Kotlin 側（`AppRequestsTest`）と同じ表・同じ判定。
final class AppRequestsTests: XCTestCase {
    private func cases() throws -> [JsonValue] {
        let file = try XCTUnwrap(Samples.files("app-types").first { $0.lastPathComponent == "requests.json" })
        return try XCTUnwrap(Samples.load(file)["cases"]?.arrayValue)
    }

    func testFetchesTheTable() async throws {
        let cases = try cases()
        XCTAssertGreaterThan(cases.count, 20)
        let fetcher = JsonUIAppRequests(TableRequest.self, next: Next(), perform: respond)
        for c in cases {
            let name = c["name"]?.stringValue ?? "?"
            let request = c["request"] ?? .null
            let expect = c["expect"] ?? .null
            // 購読は next の行だけ next に渡す。
            XCTAssertEqual(fetcher.values(request) != nil, expect == "next", "\(name): values")
            do {
                let value = try await fetcher.fetch(request)
                if expect == "next" {
                    XCTAssertEqual(value, "next", name)
                } else {
                    let response = try XCTUnwrap(expect["response"], "\(name): got \(value)")
                    XCTAssertTrue(response.strictlyEquals(value), "\(name): got \(value)")
                }
            } catch let error as JsonUIError {
                if let message = expect["error"]?.stringValue {
                    XCTAssertEqual(error, JsonUIError(message), name)
                } else {
                    XCTAssertEqual(expect, "mismatch", "\(name): \(error.message)")
                    let endpoint = request["endpoint"]?.stringValue ?? "?"
                    XCTAssertTrue(error.message.hasPrefix("\(endpoint): params do not match: "), "\(name): \(error.message)")
                }
            }
        }
    }

    /// 購読を next に渡すときは、next の流れをそのまま返す。next が無ければ購読しない。
    func testSubscriptionsGoToNext() async throws {
        let fetcher = JsonUIAppRequests(TableRequest.self, next: Next(), perform: respond)
        let stream = try XCTUnwrap(fetcher.values(["endpoint": "share"]))
        let values = await withTimeout(5) {
            var values: [JsonValue] = []
            do {
                for try await value in stream { values.append(value) }
            } catch {
                XCTFail("\(error)")
            }
            return values
        }
        XCTAssertEqual(values, ["subscribed"])
        XCTAssertNil(JsonUIAppRequests(TableRequest.self, perform: respond).values(["screen": "home"]))
        XCTAssertNil(JsonUIAppRequests(NotAnEnum.self, next: Next()) { _ in 1 }.values(["endpoint": "x"]))
    }

    /// next が無いときの失敗・fetch のエラー・JSON にできない応答・読めない形の型。
    func testFailures() async {
        let alone = JsonUIAppRequests(TableRequest.self) { request -> any Encodable in
            if case .count(0) = request { throw JsonUIError("zero", data: 1) }
            if case .count(1) = request { return Double.nan }
            return 1
        }
        await assertThrows(try await alone.fetch(["endpoint": "share"]), JsonUIError("unknown endpoint: share", data: "share"))
        await assertThrows(try await alone.fetch(["screen": "home"]), JsonUIError("unknown request"))
        await assertThrows(try await alone.fetch(["endpoint": "count", "params": ["limit": 0]]), JsonUIError("zero", data: 1))
        await assertThrows(
            try await alone.fetch(["endpoint": "count", "params": ["limit": 1]]),
            JsonUIError("count: the response cannot be encoded")
        )
        let raw = JsonUIAppRequests(NotAnEnum.self, next: Next()) { _ in XCTFail("must not run"); return 1 }
        await assertThrows(
            try await raw.fetch(["endpoint": "notAnEnum"]),
            JsonUIError("NotAnEnum is not an enum with a synthesized Decodable")
        )
        // endpoint の無いリクエストは、読めない型でも next へ。
        let next = try? await raw.fetch(["screen": "home"])
        XCTAssertEqual(next, "next")
    }

    /// 形が合わない・応答を JSON にできない・読めない形の型は、invalidDataSource を報告する（場所は request:<名前>）。
    func testReportsInvalidRequests() async {
        let issues = Collected()
        let fetcher = JsonUIAppRequests(TableRequest.self, next: Next(), report: issues.add, perform: respond)
        _ = try? await fetcher.fetch(["endpoint": "count", "params": ["limit": "3"]])
        _ = try? await fetcher.fetch(["endpoint": "count", "params": ["limit": -1]])
        _ = try? await fetcher.fetch(["endpoint": "share"])
        _ = try? await fetcher.fetch(["endpoint": "featured"])
        let raw = JsonUIAppRequests(NotAnEnum.self, report: issues.add) { _ in 1 }
        _ = try? await raw.fetch(["endpoint": "x"])
        XCTAssertEqual(issues.keys, ["invalidDataSource@request:count", "invalidDataSource@request:count", "invalidDataSource@request:x"])
    }

    /// 取り消しは失敗の文言に変えずに投げ直す。
    func testCancellationIsRethrown() async {
        let fetcher = JsonUIAppRequests(TableRequest.self) { _ -> any Encodable in throw CancellationError() }
        do {
            _ = try await fetcher.fetch(["endpoint": "featured"])
            XCTFail("must throw")
        } catch {
            XCTAssertTrue(error is CancellationError, "\(error)")
        }
    }

    /// env に渡す値を型で書ける（公開の JsonValue(encoding:)）。nil は書かず、JsonValue はそのまま、JSON にできない値は投げる。
    func testEncodingAnEnv() throws {
        struct AppEnv: Encodable {
            let locale: String
            let loggedIn: Bool
            let unread: Int32
            let nickname: String?
            let route: JsonValue
        }
        let env = try JsonValue(encoding: AppEnv(locale: "ja", loggedIn: true, unread: 3, nickname: nil, route: ["id": "が❤️"]))
        XCTAssertEqual(env, ["locale": "ja", "loggedIn": true, "unread": 3, "route": ["id": "が❤️"]])
        XCTAssertEqual(try JsonValue(encoding: JsonValue.string("そのまま")), "そのまま")
        XCTAssertThrowsError(try JsonValue(encoding: ["rate": Double.nan]))
    }

    /// 日時は ISO 8601（ミリ秒まで）の文字列。
    func testDatesAreISO8601Strings() throws {
        struct Stamp: Encodable { let at: Date }
        let value = try JsonValue(encodingResponse: Stamp(at: Date(timeIntervalSince1970: 1_795_428_000.25)))
        XCTAssertEqual(value, ["at": "2026-11-23T10:00:00.250Z"])
    }

    /// JSON の名前に `.` があるときは CodingKeys で対応づけられる（Kotlin の `@SerialName` に当たる）。case の名前では引かない。
    func testCodingKeysRenameEndpoints() async throws {
        let fetcher = JsonUIAppRequests(DottedRequest.self, next: Next()) { request -> any Encodable in
            switch request {
            case .cafeProducts: "all"
            case let .cafeProduct(id): id
            }
        }
        let all = try await fetcher.fetch(["endpoint": "cafe.products"])
        XCTAssertEqual(all, "all")
        let one = try await fetcher.fetch(["endpoint": "cafe.product", "params": ["id": "珈琲"]])
        XCTAssertEqual(one, "珈琲")
        let byCaseName = try await fetcher.fetch(["endpoint": "cafeProduct", "params": ["id": "x"]])
        XCTAssertEqual(byCaseName, "next")
        do {
            let value = try await fetcher.fetch(["endpoint": "cafe.product"])
            XCTFail("got \(value)")
        } catch {
            XCTAssertTrue((error as? JsonUIError)?.message.hasPrefix("cafe.product: params do not match: ") == true, "\(error)")
        }
    }

    private func assertThrows(
        _ body: @autoclosure () async throws -> JsonValue, _ expected: JsonUIError, line: UInt = #line
    ) async {
        do {
            let value = try await body()
            XCTFail("got \(value)", line: line)
        } catch {
            XCTAssertEqual(error as? JsonUIError, expected, "\(error)", line: line)
        }
    }
}

/// 報告を集める（報告の関数はどのスレッドからも呼ばれうる）。
private final class Collected: @unchecked Sendable {
    private let lock = NSLock()
    private var items: [String] = []

    var keys: [String] { lock.withLock { items } }

    func add(_ issue: JsonUIIssue) {
        lock.withLock { items.append(issue.key) }
    }
}
