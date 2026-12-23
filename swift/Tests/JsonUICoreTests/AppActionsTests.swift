import Foundation
import XCTest
@testable import JsonUICore

/// 表の型（Kotlin の `AppActionsTest` と同じ宣言）。
private enum TableAction: JsonUIAppAction, Equatable {
    case addFavorite(id: String)
    case setCount(count: Int32)
    case logout
    case rate(stars: Int32, comment: String?)
    case setLimits(limits: [String: Int32])
    case setId(id: Int64)
    case tune(rate: Double?)
    case search(キーワード: String)
    case contact(kind: TableContactKind)
    case remind(at: Date)
    case setTags(tags: [Int32])
    case setColumns(columns: Columns)
    case setCaps(caps: Caps)

    /// 文字列の値の enum（Kotlin は `@SerialName` を付けた enum class）。
    enum Columns: String, Decodable, Equatable {
        case two = "2"
        case three = "3"
    }

    /// 表の decoded の形。
    var described: JsonValue {
        switch self {
        case let .addFavorite(id): ["id": .string(id)]
        case let .setCount(count): ["count": .number(Double(count))]
        case .logout: [:]
        case let .rate(stars, comment): ["stars": .number(Double(stars)), "comment": comment.map(JsonValue.string) ?? .null]
        case let .setLimits(limits): ["limits": .object(limits.mapValues { .number(Double($0)) })]
        case let .setId(id): ["id": .string(String(id))]
        case let .tune(rate): ["rate": rate.map(JsonValue.number) ?? .null]
        case let .search(keyword): ["キーワード": .string(keyword)]
        case let .contact(kind): ["kind": .string(kind.rawValue)]
        case let .remind(at): ["at": .number((at.timeIntervalSince1970 * 1000).rounded())]
        case let .setTags(tags): ["tags": .array(tags.map { .number(Double($0)) })]
        case let .setColumns(columns): ["columns": .string(columns.rawValue)]
        case let .setCaps(caps): ["caps": .object(caps.byName.mapValues { .number(Double($0)) })]
        }
    }
}

/// 表の文字列の enum（Kotlin は `@SerialName("でんわ")`）。
private enum TableContactKind: String, Codable, Equatable {
    case phone = "でんわ"
}

/// 表の params に、JSON に書けない数（`nonFinite` のキー → `"NaN"`・`"Infinity"`・`"-Infinity"`）を入れる。
private func paramsWithNonFinite(_ c: JsonValue) -> JsonValue {
    guard case var .object(params) = c["params"] ?? .null, let numbers = c["nonFinite"]?.objectValue else { return c["params"] ?? .null }
    for (key, text) in numbers {
        if let n = text.stringValue.flatMap(Double.init) { params[key] = .number(n) }
    }
    return .object(params)
}

/// 辞書を 1 つだけ包んだ型（JSON では中身の辞書をそのまま読む。Kotlin の value class `TableCaps` と同じ形）。
private struct Caps: Decodable, Equatable {
    let byName: [String: Int32]

    init(from decoder: any Decoder) throws {
        byName = try decoder.singleValueContainer().decode([String: Int32].self)
    }
}

/// 合成した enum でない型（読めない）。
private enum RawAction: String, JsonUIAppAction {
    case logout
}

/// `schema/samples/app-types/actions.json`。Kotlin 側（`AppActionsTest`）と同じ表・同じ判定。
final class AppActionsTests: XCTestCase {
    private func cases() throws -> [JsonValue] {
        let file = try XCTUnwrap(Samples.files("app-types").first { $0.lastPathComponent == "actions.json" })
        return try XCTUnwrap(Samples.load(file)["cases"]?.arrayValue)
    }

    func testDecodesTheTable() throws {
        let cases = try cases()
        XCTAssertGreaterThan(cases.count, 20)
        for c in cases {
            let name = c["name"]?.stringValue ?? "?"
            let action = try XCTUnwrap(c["action"]?.stringValue, name)
            let result = JsonUIAppActions<TableAction>.decode(name: action, params: paramsWithNonFinite(c))
            let expect = c["expect"] ?? .null
            switch result {
            case let .decoded(decoded):
                XCTAssertTrue(expect["decoded"]?.strictlyEquals(decoded.described) == true, "\(name): got \(decoded)")
            case .unknown:
                XCTAssertEqual(expect, "unknown", name)
            case let .mismatch(reason):
                XCTAssertEqual(expect, "mismatch", "\(name): \(reason)")
            }
        }
    }

    /// 読めたら perform を呼んで handled、形が合わなければ呼ばずに failed、名前が無い custom とほかのアクションは next へ。
    @MainActor
    func testHandlerRoutesByTheDecodingResult() async throws {
        let log = Log()
        let next = Next(log: log)
        let handler = JsonUIAppActions(TableAction.self, next: next) { action in
            log.performed.append(action)
            if case .setCount(0) = action { throw JsonUIError("zero", data: 1) }
            if case .setCount(-1) = action { throw CancellationError() }
        }
        var r = await handler.handle(.custom(name: "addFavorite", params: ["id": "か\u{3099}"]))
        XCTAssertEqual(r, .handled())
        r = await handler.handle(.custom(name: "addFavorite", params: ["id": 1]))
        guard case let .failed(error) = r else { return XCTFail("\(r)") }
        XCTAssertTrue(error.message.hasPrefix("addFavorite: params do not match"), error.message)
        r = await handler.handle(.custom(name: "setCount", params: ["count": 0]))
        XCTAssertEqual(r, .failed(JsonUIError("zero", data: 1)))
        r = await handler.handle(.custom(name: "setCount", params: ["count": -1]))
        XCTAssertEqual(r, .failed(JsonUIError("setCount failed")))
        r = await handler.handle(.custom(name: "share", params: [:]))
        XCTAssertEqual(r, .handled(.string("next")))
        r = await handler.handle(.toast(message: "x"))
        XCTAssertEqual(r, .handled(.string("next")))
        XCTAssertEqual(log.performed, [.addFavorite(id: "か\u{3099}"), .setCount(count: 0), .setCount(count: -1)])
        XCTAssertEqual(log.forwarded, ["custom", "toast"])

        let alone = JsonUIAppActions(TableAction.self) { _ in }
        let none = await alone.handle(.custom(name: "share", params: [:]))
        XCTAssertEqual(none, .notHandled)
    }
}

extension AppActionsTests {
    /// 形が合わないときと、読めない形の型は、invalidAction を報告する（場所は custom:<名前>）。
    @MainActor
    func testReportsMismatchesAndUnsupportedTypes() async {
        let issues = Collected()
        let handler = JsonUIAppActions(TableAction.self, report: issues.add) { _ in }
        _ = await handler.handle(.custom(name: "setCount", params: ["count": "3"]))
        _ = await handler.handle(.custom(name: "share", params: [:]))
        let raw = JsonUIAppActions(RawAction.self, report: issues.add) { _ in XCTFail("must not run") }
        let result = await raw.handle(.custom(name: "logout", params: [:]))
        XCTAssertEqual(result, .notHandled)
        XCTAssertEqual(issues.keys, ["invalidAction@custom:setCount", "invalidAction@custom:logout"])
    }
}

extension AppActionsTests {
    private struct Address: Encodable {
        let label: String
        let zip: String?
        var parts: [String] = ["が", "❤️"]
    }

    /// perform が返した値を JSON にして handled の値にする（nil のプロパティはキーを書かない。JsonValue はそのまま）。
    /// JSON にできない値は failed にして invalidAction を報告する。
    @MainActor
    func testReturnedValuesBecomeTheResult() async {
        let issues = Collected()
        let handler = JsonUIAppActions(TableAction.self, report: issues.add, result: { action in
            switch action {
            case let .addFavorite(id): Address(label: id, zip: nil)
            case let .setCount(count): count == -1 ? Double.nan : Double(count)
            case .logout: JsonValue.null
            case let .rate(stars, comment): ["stars": .number(Double(stars)), "comment": comment.map(JsonValue.string) ?? .null] as JsonValue
            case .setLimits, .setId, .tune, .search, .contact, .remind, .setTags, .setColumns, .setCaps: JsonValue.null
            }
        })
        var r = await handler.handle(.custom(name: "addFavorite", params: ["id": "東京都🗼"]))
        XCTAssertEqual(r, .handled(["label": "東京都🗼", "parts": ["が", "❤️"]]))
        r = await handler.handle(.custom(name: "setCount", params: ["count": 3]))
        XCTAssertEqual(r, .handled(3))
        r = await handler.handle(.custom(name: "logout", params: [:]))
        XCTAssertEqual(r, .handled(.null))
        r = await handler.handle(.custom(name: "rate", params: ["stars": 5]))
        XCTAssertEqual(r, .handled(["stars": 5, "comment": nil]))
        r = await handler.handle(.custom(name: "setCount", params: ["count": -1]))
        XCTAssertEqual(r, .failed(JsonUIError("setCount: the result cannot be encoded")))
        XCTAssertEqual(issues.keys, ["invalidAction@custom:setCount"])
    }

    /// ラベルの無い後ろのクロージャは、Void で読めるなら perform の形（1 行の値は捨てる）、値を return する複数行なら
    /// result の形。result の形で投げたら perform と同じ失敗。nil の Optional を返したら null。
    @MainActor
    func testTrailingClosuresAndResultFailures() async {
        let single = JsonUIAppActions(TableAction.self) { _ in "1 行" }
        var r = await single.handle(.custom(name: "logout", params: [:]))
        XCTAssertEqual(r, .handled())
        let multi = JsonUIAppActions(TableAction.self) { action in
            let text = "\(action)"
            return text.isEmpty ? "空" : "複数行"
        }
        r = await multi.handle(.custom(name: "logout", params: [:]))
        XCTAssertEqual(r, .handled("複数行"))
        let none = JsonUIAppActions(TableAction.self) { _ in }
        r = await none.handle(.custom(name: "logout", params: [:]))
        XCTAssertEqual(r, .handled())
        let missing = JsonUIAppActions(TableAction.self, result: { _ in Address?.none })
        r = await missing.handle(.custom(name: "logout", params: [:]))
        XCTAssertEqual(r, .handled(.null))
        let throwing = JsonUIAppActions(TableAction.self, result: { action -> any Encodable in
            if case .logout = action { throw JsonUIError("だめ", data: 1) }
            throw CancellationError()
        })
        r = await throwing.handle(.custom(name: "logout", params: [:]))
        XCTAssertEqual(r, .failed(JsonUIError("だめ", data: 1)))
        r = await throwing.handle(.custom(name: "setCount", params: ["count": 1]))
        XCTAssertEqual(r, .failed(JsonUIError("setCount failed")))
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

@MainActor
private final class Log {
    var performed: [TableAction] = []
    var forwarded: [String] = []
}

private struct Next: JsonUIActionHandler {
    let log: Log

    @MainActor
    func handle(_ action: JsonUIAction) async -> JsonUIActionResult {
        log.forwarded.append(action.typeName)
        return .handled(.string("next"))
    }
}
