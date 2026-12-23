import Foundation
import XCTest
@testable import JsonUICore

/// `list`・`grid`・`pager` の項目を、`items`・`key` の値が変わらない間使い回すこと（仕様 14.1 節）。
final class ListEntryCacheTests: XCTestCase {
    private func resolve(
        _ props: [String: JsonValue], cache: JsonUIListEntryCache, slot: String = "s", type: String = "list",
        location: String = "body.props", report: JsonUIIssueReporter? = nil
    ) -> [JsonUIListEntry] {
        switch JsonUIComponent.resolve(type: type, props: props, location: location, report: report, entrySlot: cache.slot(slot)) {
        case let .list(list): list.entries
        case let .grid(grid): grid.entries
        case let .pager(pager): pager.entries
        default: []
        }
    }

    /// 日本語・結合文字（か + U+3099）・絵文字のキーを含む項目。
    private static let items: JsonValue = [["id": "が"], ["id": "か\u{3099}"], ["id": "❤️"], ["id": 1]]

    func testSameItemsAreReusedAndIssuesReplayed() {
        let cache = JsonUIListEntryCache()
        let issues = Box()
        let props: [String: JsonValue] = ["items": [["id": 1], ["id": 1], ["name": "x"]], "key": "id"]
        let first = resolve(props, cache: cache, report: issues.reporter)
        XCTAssertEqual(first.map(\.key), ["k:1", "i:1", "i:2"])
        XCTAssertEqual(issues.keys, ["invalidProp@body.props.key", "invalidProp@body.props.key"])
        // 同じ値（作り直した配列でも）なら使い回し、同じ報告を流し直す。
        let copy: [String: JsonValue] = ["items": [["id": 1], ["id": 1], ["name": "x"]], "key": "id"]
        let second = resolve(copy, cache: cache, report: issues.reporter)
        XCTAssertEqual(second, first)
        XCTAssertEqual(issues.keys.count, 4)
        XCTAssertEqual(cache.count, 1)
    }

    func testReuseMatchesFreshResolve() {
        // 使い回した結果は、毎回作った結果と同じ（日本語・NFC と NFD・絵文字のキー）。
        let cache = JsonUIListEntryCache()
        for type in ["list", "grid", "pager"] {
            let props: [String: JsonValue] = ["items": Self.items, "key": "id"]
            let fresh: [JsonUIListEntry] = {
                switch JsonUIComponent.resolve(type: type, props: props, location: "p", report: nil) {
                case let .list(list): list.entries
                case let .grid(grid): grid.entries
                case let .pager(pager): pager.entries
                default: []
                }
            }()
            XCTAssertEqual(resolve(props, cache: cache, slot: type, type: type, location: "p"), fresh, type)
            XCTAssertEqual(resolve(props, cache: cache, slot: type, type: type, location: "p"), fresh, type)
            XCTAssertEqual(fresh.map(\.key), ["k:が", "k:か\u{3099}", "k:❤️", "k:1"], type)
        }
    }

    func testChangesAreNotReused() {
        let cache = JsonUIListEntryCache()
        _ = resolve(["items": [["id": 0.0]], "key": "id"], cache: cache)
        // -0 と 0 は別の値（項目の item が違う）。
        let negative = resolve(["items": [["id": -0.0]], "key": "id"], cache: cache)
        XCTAssertEqual(negative.first?.item["id"]?.numberValue?.sign, .minus)
        // NFC と NFD は別の値。
        _ = resolve(["items": ["が"]], cache: cache)
        XCTAssertEqual(resolve(["items": ["か\u{3099}"]], cache: cache).first?.item.stringValue?.unicodeScalars.count, 2)
        // 項目のキーが NFC と NFD で違うだけなら別の値（作り直すとキーが引けない）。
        _ = resolve(["items": [["が": 1]], "key": "が"], cache: cache)
        XCTAssertEqual(resolve(["items": [["か\u{3099}": 1]], "key": "が"], cache: cache).map(\.key), ["i:0"])
        // key が変わった・無くなった。
        _ = resolve(["items": [["id": "a", "sku": "b"]], "key": "id"], cache: cache)
        XCTAssertEqual(resolve(["items": [["id": "a", "sku": "b"]], "key": "sku"], cache: cache).map(\.key), ["k:b"])
        XCTAssertEqual(resolve(["items": [["id": "a", "sku": "b"]]], cache: cache).map(\.key), ["i:0"])
        // 報告の場所が変わったら作り直す（報告の場所が前のままにならない）。
        let issues = Box()
        _ = resolve(["items": "x"], cache: cache, location: "a.props", report: issues.reporter)
        _ = resolve(["items": "x"], cache: cache, location: "b.props", report: issues.reporter)
        XCTAssertEqual(issues.keys, ["invalidProp@a.props.items", "invalidProp@b.props.items"])
    }

    func testSlotsAreBounded() {
        let cache = JsonUIListEntryCache()
        let cap = JsonUIListEntryCache.maxSlots
        let props: [String: JsonValue] = ["items": [1, 2]]
        for i in 0..<(cap - 1) { _ = resolve(props, cache: cache, slot: "s\(i)") }
        XCTAssertEqual(cache.count, cap - 1)
        _ = resolve(props, cache: cache, slot: "s\(cap - 1)")
        XCTAssertEqual(cache.count, cap)
        // 覚えている場所を描き直しても増えない。
        _ = resolve(props, cache: cache, slot: "s0")
        XCTAssertEqual(cache.count, cap)
        // cap + 1 個目で、覚えたものを捨てる。
        _ = resolve(props, cache: cache, slot: "s\(cap)")
        XCTAssertEqual(cache.count, 1)
    }

    func testTotalEntriesAreBounded() {
        let cache = JsonUIListEntryCache()
        let max = JsonUIComponent.List.maxItems
        let full: [String: JsonValue] = ["items": .array((0..<max).map { .number(Double($0)) })]
        let one: [String: JsonValue] = ["items": [1]]
        // cap - 1: 最大の list 9 個と、1 つ少ない list。
        for i in 0..<9 { _ = resolve(full, cache: cache, slot: "f\(i)") }
        _ = resolve(["items": .array((0..<(max - 1)).map { .number(Double($0)) })], cache: cache, slot: "less")
        XCTAssertEqual(cache.totalEntries, JsonUIListEntryCache.maxEntries - 1)
        // cap ちょうどは覚えたまま。
        _ = resolve(one, cache: cache, slot: "a")
        XCTAssertEqual(cache.totalEntries, JsonUIListEntryCache.maxEntries)
        XCTAssertEqual(cache.count, 11)
        // 同じ場所を別の値で描き直しても、前の分を引いて数える。
        _ = resolve(["items": [2]], cache: cache, slot: "a")
        XCTAssertEqual(cache.totalEntries, JsonUIListEntryCache.maxEntries)
        // cap + 1 で、覚えたものを捨てる（今の分だけが残る）。
        _ = resolve(one, cache: cache, slot: "b")
        XCTAssertEqual(cache.count, 1)
        XCTAssertEqual(cache.totalEntries, 1)
        // 捨てた後も、作り直した正しい結果を返す。
        XCTAssertEqual(resolve(full, cache: cache, slot: "f0").map(\.key), (0..<max).map { "i:\($0)" })
    }

    func testTruncatedItemsAreReplayedExactly() {
        let cache = JsonUIListEntryCache()
        let max = JsonUIComponent.List.maxItems
        let items = JsonValue.array((0...max).map { .number(Double($0)) })
        // 初めは報告先が無くても、報告は覚えておき、後で報告先が付いたら流し直す。
        let first = resolve(["items": items], cache: cache)
        XCTAssertEqual(first.count, max)
        let issues = IssueList()
        let second = resolve(["items": items], cache: cache, report: issues.reporter)
        XCTAssertEqual(second, first)
        let fresh = IssueList()
        _ = JsonUIComponent.resolve(type: "list", props: ["items": items], location: "body.props", report: fresh.reporter)
        XCTAssertEqual(issues.all, fresh.all)
        XCTAssertEqual(issues.all.map(\.key), ["invalidProp@body.props.items"])
    }

    func testSlotsAreOnlyForListTypes() {
        let cache = JsonUIListEntryCache()
        for type in ["list", "grid", "pager"] { XCTAssertNotNil(cache.slot(type: type, location: "p", itemKeys: ["k:が"]), type) }
        for type in ["text", "column", "List", "list "] { XCTAssertNil(cache.slot(type: type, location: "p", itemKeys: []), type) }
    }

    func testEmptyAndMissingItems() {
        let cache = JsonUIListEntryCache()
        XCTAssertEqual(resolve([:], cache: cache), [])
        XCTAssertEqual(resolve(["items": []], cache: cache), [])
        XCTAssertEqual(resolve(["items": .null], cache: cache), [])
        XCTAssertEqual(cache.count, 1)
    }

    func testIdenticalComparison() {
        XCTAssertTrue(JsonValue.array([1, "が"]).isIdentical(to: [1, "が"]))
        XCTAssertFalse(JsonValue.number(0).isIdentical(to: .number(-0.0)))
        XCTAssertFalse(JsonValue.string("が").isIdentical(to: .string("か\u{3099}")))
        XCTAssertFalse(JsonValue.object(["a": 1]).isIdentical(to: ["a": 1, "b": 2]))
        XCTAssertFalse(JsonValue.object(["a": 1]).isIdentical(to: ["b": 1]))
        XCTAssertFalse(JsonValue.bool(true).isIdentical(to: .number(1)))
        XCTAssertFalse(JsonValue.object(["が": 1]).isIdentical(to: ["か\u{3099}": 1]))
        XCTAssertTrue(JsonValue.null.isIdentical(to: .null))
        XCTAssertTrue(JsonValue.array([]).isIdentical(to: .array([])))
    }
}

/// 報告の `code@location` を集める。
private final class Box: @unchecked Sendable {
    private let lock = NSLock()
    private var collected: [String] = []
    var keys: [String] { lock.withLock { collected } }
    var reporter: JsonUIIssueReporter { { [self] issue in lock.withLock { collected.append(issue.key) } } }
}

/// 報告をそのまま集める。
private final class IssueList: @unchecked Sendable {
    private let lock = NSLock()
    private var collected: [JsonUIIssue] = []
    var all: [JsonUIIssue] { lock.withLock { collected } }
    var reporter: JsonUIIssueReporter { { [self] issue in lock.withLock { collected.append(issue) } } }
}
