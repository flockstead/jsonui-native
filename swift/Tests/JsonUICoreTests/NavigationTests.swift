import XCTest
@testable import JsonUICore

/// `schema/samples/navigation/` の表。Kotlin 側（`NavigationTest`）と同じ表・同じ判定。
final class NavigationTests: XCTestCase {
    func testNavigationTables() throws {
        let files = try Samples.files("navigation")
        XCTAssertFalse(files.isEmpty, "navigation tables are missing")
        var total = 0
        for file in files {
            let cases = try XCTUnwrap(Samples.load(file)["cases"]?.arrayValue, file.lastPathComponent)
            XCTAssertFalse(cases.isEmpty, file.lastPathComponent)
            for c in cases {
                total += 1
                let name = "\(file.lastPathComponent): \(c["name"]?.stringValue ?? "?")"
                let document = try JsonUIDocument.parse(try XCTUnwrap(c["document"], name))
                let expected = try XCTUnwrap(c["expect"], "\(name): expect is missing")
                let collector = IssueCollector()
                let scope = JsonUIScope(values: ["state": document.state])
                let actual = document.navigation.map { Self.describe($0.resolve(in: scope, report: collector.report)) } ?? .null
                XCTAssertTrue(actual.strictlyEquals(expected), "\(name): \(actual), expected \(expected)")
                XCTAssertEqual(
                    (document.issues + collector.issues).map(\.key).sorted(),
                    (c["issues"]?.arrayValue ?? []).compactMap(\.stringValue).sorted(),
                    name
                )
            }
        }
        XCTAssertGreaterThan(total, 30)
    }

    /// 検索欄の入力: 今の文字と同じ（コードポイントの並び）なら書かない。正規等価でも並びが違えば書く。
    func testSearchEditComparesCodePoints() {
        XCTAssertNil(JsonUINavigationBar.Search.edit("カフェ ❤️", current: "カフェ ❤️"))
        XCTAssertEqual(JsonUINavigationBar.Search.edit("か\u{3099}", current: "が"), "か\u{3099}")
        XCTAssertEqual(JsonUINavigationBar.Search.edit("", current: "a"), "")
        XCTAssertNil(JsonUINavigationBar.Search.edit("", current: ""))
        XCTAssertEqual(JsonUINavigationBar.Search.text(of: .number(1.5)), "1.5")
        XCTAssertNil(JsonUINavigationBar.Search.text(of: .array([])))
    }

    /// 報告先が無くても評価でき、描き直しのたびに同じ値になる。
    func testResolvesWithoutAReporterAndIsStable() throws {
        let document = try JsonUIDocument.parse(
            #"{"state":{"n":1},"navigation":{"title":"${state.n}","actions":[{"id":"a","label":"${state.o}"}]},"body":{"type":"column"}}"#
        )
        let navigation = try XCTUnwrap(document.navigation)
        let scope = JsonUIScope(values: ["state": ["n": 1, "o": ["k": 1]]])
        let first = navigation.resolve(in: scope)
        XCTAssertEqual(first, navigation.resolve(in: scope))
        XCTAssertEqual(
            first,
            JsonUINavigationBar(title: "1", items: [JsonUINavigationBar.Item(id: "a", label: "", onTapLocation: "navigation.actions.0.onTap")])
        )
    }

    /// 同じ JSON から読んだものは等しい（Kotlin では JsonUIDocument の等しさに含まれる。両方で同じ性質にしておく）。
    func testEqualDocumentsHaveEqualNavigation() throws {
        let json = #"{"navigation":{"title":"x","actions":[{"id":"a","label":"A","icon":"share","onTap":[{"type":"back"}]}]},"body":{"type":"column"}}"#
        XCTAssertEqual(try JsonUIDocument.parse(json).navigation, try JsonUIDocument.parse(json).navigation)
    }

    static func describe(_ bar: JsonUINavigationBar) -> JsonValue {
        var fields: [String: JsonValue] = [
            "title": bar.title.map(JsonValue.string) ?? .null,
            "bar": .string(bar.bar.rawValue),
            "back": .string(bar.back.rawValue),
            "barStyle": .string(bar.barStyle.rawValue),
            "titleDisplay": .string(bar.titleDisplay.rawValue),
            "appearance": .string(bar.appearance.rawValue),
            "paintsStatusBarBand": .bool(bar.paintsStatusBarBand),
            "items": .array(bar.items.map { item in
                var fields: [String: JsonValue] = [
                    "id": .string(item.id),
                    "label": .string(item.label),
                    "icon": item.icon.map(JsonValue.string) ?? .null,
                    "onTap": .string(JsonUIDocument.outlineList(item.onTap)),
                    "onTapLocation": .string(item.onTapLocation),
                ]
                // バッジは、出すときだけ badge を足す（無い行の期待値は書かない）。
                if let badge = item.badge { fields["badge"] = .string(badge) }
                return .object(fields)
            }),
        ]
        // 検索欄は、あるときだけ search を足す（無い行の期待値は書かない）。
        if let s = bar.search {
            fields["search"] = .object([
                "bind": .string(s.bind.description),
                "text": .string(s.text),
                "placeholder": .string(s.placeholder),
                "onChange": .string(JsonUIDocument.outlineList(s.onChange)),
                "onSubmit": .string(JsonUIDocument.outlineList(s.onSubmit)),
                "onCancel": .string(JsonUIDocument.outlineList(s.onCancel)),
            ])
        }
        return .object(fields)
    }
}
