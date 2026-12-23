import Foundation
import XCTest
@testable import JsonUICore

/// 結合文字の長い並び（並べ替えが要る順）を持つ入力でも、長さにほぼ比例する時間で終わること（Kotlin の `CombiningRunTest` と同じ入力。#544）。
///
/// Swift の `String` はハッシュのたびに正規化し、Kotlin の `JsonKeys.canonical` は `Normalizer` で NFD にする。どちらも、
/// 基底文字の後ろに結合クラスの違う結合文字が並べ替えの要る順で続くと、並びの長さの 2 乗の時間がかかる。
/// そこで、パースは結合文字が 30 より多く続くキーを断り（仕様 7 節）、キーを引く側はそういう文字列をハッシュに通さない。
/// 時間の上限は `MarkdownTests` と同じ緩い目安（2 秒）。
final class CombiningRunTests: XCTestCase {
    /// 「a」の後ろに U+0301（結合クラス 230）と U+0316（220）を交互に、合わせて `count` 個。
    static func combiningRun(_ count: Int) -> String {
        "a" + String(repeating: "\u{0301}\u{0316}", count: count / 2)
    }

    private func seconds(_ body: () throws -> Void) rethrows -> Double {
        let started = Date()
        try body()
        return Date().timeIntervalSince(started)
    }

    /// キーが 1 つだけの、約 512KB の JSON は、すぐに断る。
    func testParseKeyWithLongCombiningRunFailsQuickly() {
        let data = Data("{\"\(Self.combiningRun(262_144))\":1}".utf8)
        var failed = false
        let elapsed = seconds {
            do { _ = try JsonValue.parse(data) } catch { failed = true }
        }
        XCTAssertTrue(failed)
        XCTAssertLessThan(elapsed, 2, "\(elapsed) s")
    }

    /// キーでない文字列の値は断らない（約 512KB の値も読む）。
    func testParseValueWithLongCombiningRunIsAccepted() throws {
        let run = Self.combiningRun(262_144)
        let value = try JsonValue.parse(Data("{\"k\":\"\(run)\"}".utf8))
        XCTAssertTrue(value.objectValue?["k"]?.stringValue?.unicodeScalars.elementsEqual(run.unicodeScalars) == true)
    }

    /// 項目が上限（1 万）の `list` の `key` に、結合文字の並び（約 4KB）。項目ごとにキーを引く。
    func testListKeyWithLongCombiningRunResolvesQuickly() {
        let count = JsonUIComponent.List.maxItems
        let props: [String: JsonValue] = [
            "items": .array((0..<count).map { ["id": .number(Double($0))] }),
            "key": .string(Self.combiningRun(2048)),
        ]
        let collector = IssueCollector()
        var component: JsonUIComponent?
        let elapsed = seconds {
            component = JsonUIComponent.resolve(type: "list", props: props, location: "props", theme: nil, report: collector.report)
        }
        guard case let .list(list)? = component else { return XCTFail("not a list") }
        XCTAssertEqual(list.entries.count, count)
        // どの項目にもそのキーは無い。
        XCTAssertEqual(collector.issues.map(\.key), ["invalidProp@props.key"])
        XCTAssertLessThan(elapsed, 2, "\(elapsed) s")
    }

    /// 結合文字の長い並びのキーも、アプリが作った値なら完全一致で引ける（ハッシュを通さずに端から比べる）。
    func testExactLookupOfLongCombiningKeyStillMatchesExactly() {
        let key = Self.combiningRun(2048)
        let fields: [String: JsonValue] = [key: 1, "b": 2]
        XCTAssertEqual(fields.exactValue(forKey: key), 1)
        XCTAssertNil(fields.exactValue(forKey: Self.combiningRun(2046)))
    }

    /// 結合文字の範囲の端（U+0300 は数え、U+02FF の前と ASCII では並びが切れる）と、上限の前後（30・31）。
    func testCombiningRunCountsFromU0300AndResetsOnAscii() {
        let grave = "\u{0300}"
        XCTAssertFalse(JsonKeyLimits.exceedsCombiningRun("a" + String(repeating: grave, count: 30)))
        XCTAssertTrue(JsonKeyLimits.exceedsCombiningRun("a" + String(repeating: grave, count: 31)))
        XCTAssertFalse(JsonKeyLimits.exceedsCombiningRun(String(repeating: grave, count: 15) + "b" + String(repeating: grave, count: 16)))
        XCTAssertFalse(JsonKeyLimits.exceedsCombiningRun(String(repeating: "\u{02FF}", count: 40)))
        XCTAssertFalse(JsonKeyLimits.exceedsCombiningRun(""))
        XCTAssertFalse(JsonKeyLimits.exceedsCombiningRun("textStyle"))
    }
}
