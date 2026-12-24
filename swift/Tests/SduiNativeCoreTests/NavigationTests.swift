import XCTest
@testable import SduiNativeCore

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
                let document = try SduiDocument.parse(try XCTUnwrap(c["document"], name))
                let expected = try XCTUnwrap(c["expect"], "\(name): expect is missing")
                let collector = IssueCollector()
                let scope = SduiScope(values: ["state": document.state])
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
        XCTAssertNil(SduiNavigationBar.Search.edit("カフェ ❤️", current: "カフェ ❤️"))
        XCTAssertEqual(SduiNavigationBar.Search.edit("か\u{3099}", current: "が"), "か\u{3099}")
        XCTAssertEqual(SduiNavigationBar.Search.edit("", current: "a"), "")
        XCTAssertNil(SduiNavigationBar.Search.edit("", current: ""))
        XCTAssertEqual(SduiNavigationBar.Search.text(of: .number(1.5)), "1.5")
        XCTAssertNil(SduiNavigationBar.Search.text(of: .array([])))
    }

    /// 報告先が無くても評価でき、描き直しのたびに同じ値になる。
    func testResolvesWithoutAReporterAndIsStable() throws {
        let document = try SduiDocument.parse(
            #"{"state":{"n":1},"navigation":{"title":"${state.n}","actions":[{"id":"a","label":"${state.o}"}]},"body":{"type":"column"}}"#
        )
        let navigation = try XCTUnwrap(document.navigation)
        let scope = SduiScope(values: ["state": ["n": 1, "o": ["k": 1]]])
        let first = navigation.resolve(in: scope)
        XCTAssertEqual(first, navigation.resolve(in: scope))
        XCTAssertEqual(
            first,
            SduiNavigationBar(title: "1", items: [SduiNavigationBar.Item(id: "a", label: "", onTapLocation: "navigation.actions.0.onTap")])
        )
    }

    /// 同じ JSON から読んだものは等しい（Kotlin では SduiDocument の等しさに含まれる。両方で同じ性質にしておく）。
    func testEqualDocumentsHaveEqualNavigation() throws {
        let json = #"{"navigation":{"title":"x","actions":[{"id":"a","label":"A","icon":"share","onTap":[{"type":"back"}]}]},"body":{"type":"column"}}"#
        XCTAssertEqual(try SduiDocument.parse(json).navigation, try SduiDocument.parse(json).navigation)
    }

    static func describe(_ bar: SduiNavigationBar) -> JsonValue {
        var fields: [String: JsonValue] = [
            "title": bar.title.map(JsonValue.string) ?? .null,
            "bar": .string(bar.bar.rawValue),
            "back": .string(bar.back.rawValue),
            "barStyle": .string(bar.barStyle.rawValue),
            "titleDisplay": .string(bar.titleDisplay.rawValue),
            "appearance": .string(bar.appearance.rawValue),
            "paintsStatusBarBand": .bool(bar.paintsStatusBarBand),
            "items": .array(bar.items.map(describe)),
        ]
        // 左のボタン・題の画像も、あるときだけ足す。
        if !bar.leadingItems.isEmpty { fields["leadingItems"] = .array(bar.leadingItems.map(describe)) }
        if let image = bar.titleImage {
            fields["titleImage"] = .object(["url": .string(image.url), "aspectRatio": .number(image.aspectRatio)])
        }
        if bar.centersTitle { fields["centersTitle"] = .bool(true) }
        // 検索欄は、あるときだけ search を足す（無い行の期待値は書かない）。
        if let s = bar.search {
            fields["search"] = .object([
                "bind": .string(s.bind.description),
                "text": .string(s.text),
                "placeholder": .string(s.placeholder),
                "onChange": .string(SduiDocument.outlineList(s.onChange)),
                "onSubmit": .string(SduiDocument.outlineList(s.onSubmit)),
                "onCancel": .string(SduiDocument.outlineList(s.onCancel)),
            ])
        }
        return .object(fields)
    }

    private static func describe(_ item: SduiNavigationBar.Item) -> JsonValue {
        var fields: [String: JsonValue] = [
            "id": .string(item.id),
            "label": .string(item.label),
            "icon": item.icon.map(JsonValue.string) ?? .null,
            "onTap": .string(SduiDocument.outlineList(item.onTap)),
            "onTapLocation": .string(item.onTapLocation),
        ]
        // バッジは、出すときだけ badge を足す（無い行の期待値は書かない）。
        if let badge = item.badge { fields["badge"] = .string(badge) }
        return .object(fields)
    }
}
