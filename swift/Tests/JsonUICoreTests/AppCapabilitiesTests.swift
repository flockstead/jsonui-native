import Foundation
import XCTest
@testable import JsonUICore

private enum CapsSort: String, Codable {
    case newest = "新着"
}

private struct CapsFilter: Codable {
    var tags: [String]?
}

/// 必須のキーを持つ struct（見本の `{}` では作れず、既定の値で作る）。
private struct CapsItem: Codable {
    var id: String
    var count: Int
    var kind: CapsKind
}

/// `""` を受けないが `CaseIterable` の raw value の enum（最初の case で作る）。
private enum CapsKind: String, Codable, CaseIterable {
    case small = "小"
    case large = "大"
}

/// 型の名前の決まりを全部使う型（日時は ISO 8601 の文字列で読むので string）。
private enum CapsAction: JsonUIAppAction {
    case addFavorite(id: String)
    case rate(stars: Int32, comment: String?)
    case pay(amount: Double, express: Bool)
    case filter(filter: CapsFilter, tags: [String], at: Date)
    case logout
    /// 見本の JSON で作れない値（必須の struct・CaseIterable の enum）と、Optional の後ろに続く必須のキー、Foundation の型。
    case open(note: String?, item: CapsItem, kind: CapsKind, url: URL, data: Data, price: Decimal)
    case ログインが済んだ
}

/// 値を見本から作れない型（`""` を受けない raw value の enum）を前に置いた型。
private enum CapsSorted: JsonUIAppAction {
    case list(sort: CapsSort, page: Int)
}

private enum CapsRoute: JsonUIAppRoute {
    case product(id: String)
    case settings
}

/// 合成した enum でない型。
private enum CapsRaw: String, JsonUIAppAction {
    case settings
}

final class AppCapabilitiesTests: XCTestCase {
    private let full: JsonValue = .object([
        "custom": .object([
            "addFavorite": .object(["params": .object(["id": .object(["type": .string("string"), "required": .bool(true)])])]),
            "rate": .object(["params": .object([
                "stars": .object(["type": .string("integer"), "required": .bool(true)]),
                "comment": .object(["type": .string("any")]),
            ])]),
            "pay": .object(["params": .object([
                "amount": .object(["type": .string("number"), "required": .bool(true)]),
                "express": .object(["type": .string("boolean"), "required": .bool(true)]),
            ])]),
            "filter": .object(["params": .object([
                "filter": .object(["type": .string("object"), "required": .bool(true)]),
                "tags": .object(["type": .string("array"), "required": .bool(true)]),
                "at": .object(["type": .string("string"), "required": .bool(true)]),
            ])]),
            "logout": .object(["params": .object([:])]),
            "open": .object(["params": .object([
                "note": .object(["type": .string("any")]),
                "item": .object(["type": .string("object"), "required": .bool(true)]),
                "kind": .object(["type": .string("string"), "required": .bool(true)]),
                "url": .object(["type": .string("string"), "required": .bool(true)]),
                "data": .object(["type": .string("string"), "required": .bool(true)]),
                "price": .object(["type": .string("number"), "required": .bool(true)]),
            ])]),
            "ログインが済んだ": .object(["params": .object([:])]),
        ]),
        "routes": .object([
            "product": .object(["params": .object(["id": .object(["type": .string("string"), "required": .bool(true)])])]),
            "settings": .object(["params": .object([:])]),
        ]),
    ])

    private func custom(_ edit: (inout [String: JsonValue]) -> Void) -> JsonValue {
        var root = full.objectValue ?? [:]
        var custom = root["custom"]?.objectValue ?? [:]
        edit(&custom)
        root["custom"] = .object(custom)
        return .object(root)
    }

    private func params(_ name: String, _ declared: JsonValue) -> [String: JsonValue] {
        declared["custom"]?[name]?["params"]?.objectValue ?? [:]
    }

    func testMatchingDeclarationHasNoDifferences() {
        let names = ["addFavorite", "rate", "pay", "filter", "logout", "open", "ログインが済んだ"]
        XCTAssertEqual(JsonUIAppCapabilities.differences(full, actions: CapsAction.self, names: names), [])
        XCTAssertEqual(JsonUIAppCapabilities.differences(full, actions: CapsAction.self), [])
        XCTAssertEqual(JsonUIAppCapabilities.differences(full, routes: CapsRoute.self, names: ["product", "settings"]), [])
    }

    func testReportsNamesOnEitherSide() {
        let missing = custom { $0["logout"] = nil }
        XCTAssertEqual(
            JsonUIAppCapabilities.differences(missing, actions: CapsAction.self, names: ["addFavorite", "rate", "pay", "filter", "logout", "open", "ログインが済んだ"]),
            ["custom.logout: 型にあるが宣言に無い"]
        )
        // names を渡さなければ、型から宣言への向きは見ない。
        XCTAssertEqual(JsonUIAppCapabilities.differences(missing, actions: CapsAction.self), [])
        let extra = custom { $0["share"] = .object(["params": .object([:])]) }
        XCTAssertEqual(JsonUIAppCapabilities.differences(extra, actions: CapsAction.self), ["custom.share: 宣言にあるが型に無い（アプリは受けない）"])
        XCTAssertEqual(
            JsonUIAppCapabilities.differences(full, actions: CapsAction.self, names: ["addFavorite", "rate", "pay", "filter", "logout", "open", "ログインが済んだ", "nope"]),
            ["custom.nope: names にあるが型に無い"]
        )
        XCTAssertEqual(
            JsonUIAppCapabilities.differences(full, actions: CapsAction.self, names: ["addFavorite", "rate", "pay", "filter", "open", "ログインが済んだ"]),
            ["custom.logout: 型にあるが names に無い"]
        )
        // names が空なら、宣言の名前は全部 names に無い。
        XCTAssertEqual(JsonUIAppCapabilities.differences(full, actions: CapsAction.self, names: []).count, 7)
        // 正準等価な別の綴り（NFD の「か + U+3099」）は別の名前。型の「が」（NFC）とは合わない。
        let nfd = custom { custom in
            custom["ログインが済んだ"] = nil
            custom["ログインか\u{3099}済んだ"] = .object(["params": .object([:])])
        }
        XCTAssertEqual(
            JsonUIAppCapabilities.differences(nfd, actions: CapsAction.self),
            ["custom.ログインか\u{3099}済んだ: 宣言にあるが型に無い（アプリは受けない）"]
        )
    }

    func testReportsParamsDifferences() {
        let renamed = custom { custom in
            custom["addFavorite"] = .object(["params": .object(["productId": .object(["type": .string("string"), "required": .bool(true)])])])
        }
        XCTAssertEqual(JsonUIAppCapabilities.differences(renamed, actions: CapsAction.self), [
            "custom.addFavorite.params.id: 型にあるが宣言に無い",
            "custom.addFavorite.params.productId: 宣言にあるが型に無い",
        ])
        let typed = custom { custom in
            var rate = self.params("rate", self.full)
            rate["stars"] = .object(["type": .string("number"), "required": .bool(true)])
            rate["comment"] = .object(["type": .string("any"), "required": .bool(true)])
            custom["rate"] = .object(["params": .object(rate)])
        }
        XCTAssertEqual(JsonUIAppCapabilities.differences(typed, actions: CapsAction.self), [
            "custom.rate.params.comment: 型では省ける（宣言は必須）",
            "custom.rate.params.stars: 型は integer（宣言は number）",
        ])
        let noParams = custom { $0["logout"] = .object([:]) }
        XCTAssertEqual(JsonUIAppCapabilities.differences(noParams, actions: CapsAction.self), ["custom.logout.params: 宣言に無い（型から作ると キー無し）"])
    }

    func testStopsAtValuesItCannotMake() {
        let declared: JsonValue = .object(["custom": .object(["list": .object(["params": .object([
            "sort": .object(["type": .string("string"), "required": .bool(true)]),
            "page": .object(["type": .string("integer"), "required": .bool(true)]),
        ])])])])
        XCTAssertEqual(JsonUIAppCapabilities.differences(declared, actions: CapsSorted.self), [
            "custom.list.params: 最後まで読めない（キー sort の値を見本から作れない）",
        ])
    }

    func testUnreadableTypeAndMissingSection() {
        let raw = JsonUIAppCapabilities.differences(full, actions: CapsRaw.self)
        XCTAssertEqual(raw.count, 1)
        XCTAssertTrue(raw.first?.hasPrefix("custom: 型が読めない") == true, "\(raw)")
        XCTAssertEqual(JsonUIAppCapabilities.differences(.object([:]), routes: CapsRoute.self), ["routes: 宣言に無い"])
    }
}
