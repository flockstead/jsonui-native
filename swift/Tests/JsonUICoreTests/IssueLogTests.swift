import Foundation
import XCTest
@testable import JsonUICore

/// 報告を手元に溜めるログ（#19）。Kotlin の `IssueLogTest` と同じ。
final class IssueLogTests: XCTestCase {
    private func issue(_ location: String, _ message: String = "bad", _ code: JsonUIIssue.Code = .invalidProp) -> JsonUIIssue {
        JsonUIIssue(code, at: location, message)
    }

    func testSameIssuesAreCountedOnOneLine() {
        let log = JsonUIIssueLog()
        let report = log.reporter
        report(issue("body.props.text"))
        report(issue("body.children.0.props", "色が読めない ❤️"))
        report(issue("body.props.text"))
        report(issue("body.ｔｅｘｔ😀❤️"))
        report(issue("body.props.text"))
        report(issue("body.ｔｅｘｔ😀❤️"))
        XCTAssertEqual(log.lines, [
            "invalidProp@body.props.text: bad (×3)",
            "invalidProp@body.children.0.props: 色が読めない ❤️",
            "invalidProp@body.ｔｅｘｔ😀❤️: bad (×2)",
        ])
        // code・location・message のどれかが違えば別の行。
        report(issue("body.props.text", "other"))
        report(issue("body.props.text", "bad", .invalidNode))
        XCTAssertEqual(log.entries.map(\.count), [3, 1, 2, 1, 1])
    }

    func testNormalizationIsNotApplied() {
        // NFC と NFD の場所・説明は別の行（文字列は正規化しない）。
        let log = JsonUIIssueLog()
        log.reporter(issue("body.が"))
        log.reporter(issue("body.か\u{3099}"))
        log.reporter(issue("body.x", "が"))
        log.reporter(issue("body.x", "か\u{3099}"))
        XCTAssertEqual(log.entries.map(\.count), [1, 1, 1, 1])
    }

    func testCapacityDropsOldestLines() {
        let log = JsonUIIssueLog(capacity: 3)
        for i in 0..<2 { log.reporter(issue("p\(i)")) }
        XCTAssertEqual(log.entries.count, 2) // cap - 1
        log.reporter(issue("p2"))
        XCTAssertEqual(log.entries.map(\.issue.location), ["p0", "p1", "p2"]) // cap
        XCTAssertEqual(log.droppedCount, 0)
        log.reporter(issue("p3"))
        XCTAssertEqual(log.entries.map(\.issue.location), ["p1", "p2", "p3"]) // cap + 1
        XCTAssertEqual(log.droppedCount, 1)
        // 捨てた行がもう一度来たら、新しい行として数え直す。残っている行は数を足す。
        log.reporter(issue("p2"))
        log.reporter(issue("p0"))
        XCTAssertEqual(log.entries.map(\.issue.location), ["p2", "p3", "p0"])
        XCTAssertEqual(log.entries.map(\.count), [2, 1, 1])
        XCTAssertEqual(log.droppedCount, 2)
    }

    func testCapacityIsAtLeastOne() {
        XCTAssertEqual(JsonUIIssueLog(capacity: 0).capacity, 1)
        XCTAssertEqual(JsonUIIssueLog(capacity: -5).capacity, 1)
        XCTAssertEqual(JsonUIIssueLog().capacity, JsonUIIssueLog.defaultCapacity)
        let log = JsonUIIssueLog(capacity: 1)
        log.reporter(issue("a"))
        log.reporter(issue("b"))
        XCTAssertEqual(log.lines, ["invalidProp@b: bad"])
    }

    func testClearAndForwarding() {
        let forwarded = IssueCollector()
        let log = JsonUIIssueLog(capacity: 1, forwardingTo: forwarded.report)
        log.reporter(issue("a"))
        log.reporter(issue("b"))
        log.reporter(issue("b"))
        // 次の報告先には、まとめずにそのまま渡す。
        XCTAssertEqual(forwarded.issues.map(\.key), ["invalidProp@a", "invalidProp@b", "invalidProp@b"])
        log.clear()
        XCTAssertEqual(log.entries, [])
        XCTAssertEqual(log.droppedCount, 0)
        XCTAssertEqual(log.lines, [])
        // 空のログ。
        XCTAssertEqual(JsonUIIssueLog().lines, [])
    }

    func testReporterOutlivingLogStillForwards() {
        let forwarded = IssueCollector()
        var log: JsonUIIssueLog? = JsonUIIssueLog(forwardingTo: forwarded.report)
        let report = log?.reporter
        log = nil
        report?(issue("a"))
        XCTAssertEqual(forwarded.issues.map(\.key), ["invalidProp@a"])
    }

    func testReportsFromManyThreads() {
        // 少ない種類（上限以下）を多くのスレッドから送ると、数の合計は送った数と同じ。
        let small = JsonUIIssueLog(capacity: 10)
        let smallReport = small.reporter
        DispatchQueue.concurrentPerform(iterations: 1000) { i in smallReport(JsonUIIssue(.invalidProp, at: "p\(i % 5)", "bad")) }
        XCTAssertEqual(small.entries.count, 5)
        XCTAssertEqual(small.entries.map(\.count).reduce(0, +), 1000)
        XCTAssertEqual(small.droppedCount, 0)
        // 上限をまたぐ種類を送っても、行は上限まで、重ならず、捨てた行を数え漏らさない。
        let big = JsonUIIssueLog(capacity: 50)
        let bigReport = big.reporter
        DispatchQueue.concurrentPerform(iterations: 4000) { i in
            bigReport(JsonUIIssue(.invalidProp, at: "shared", "bad"))
            bigReport(JsonUIIssue(.invalidProp, at: "p\(i)", "bad"))
        }
        let entries = big.entries
        XCTAssertEqual(entries.count, 50)
        XCTAssertEqual(Set(entries.map(\.issue.location)).count, 50)
        XCTAssertGreaterThanOrEqual(big.droppedCount, 4001 - 50)
        XCTAssertLessThanOrEqual(entries.map(\.count).reduce(0, +), 8000)
    }

    func testSubscriptionEndsWhenStoppedOrLogIsGone() async throws {
        let log = JsonUIIssueLog()
        let first = try await withTimeout {
            let stream = log.updates()
            let subscribed = log.subscriberCount
            for await entries in stream { return [subscribed, entries.count] }
            return []
        }
        XCTAssertEqual(first, [1, 0])
        // 読み手が列を手放したら外れる。
        XCTAssertEqual(log.subscriberCount, 0)

        // ログが捨てられたら、列は終わる。
        var owned: JsonUIIssueLog? = JsonUIIssueLog()
        let orphan = owned?.updates()
        owned = nil
        let count = try await withTimeout {
            var n = 0
            if let orphan { for await _ in orphan { n += 1 } }
            return n
        }
        XCTAssertEqual(count, 1)
    }

    func testUpdatesStreamCurrentAndChanges() async throws {
        let log = JsonUIIssueLog()
        log.reporter(issue("a"))
        let stream = log.updates()
        let again = issue("a")
        let lines = try await withTimeout {
            var seen: [[String]] = []
            for await entries in stream {
                seen.append(entries.map(\.line))
                if seen.count == 1 { log.reporter(again) }
                if seen.count == 2 { log.clear() }
                if seen.count == 3 { break }
            }
            return seen
        }
        XCTAssertEqual(lines, [["invalidProp@a: bad"], ["invalidProp@a: bad (×2)"], []])
    }

    /// 2 秒で打ち切る（待ち続けるテストにしない）。
    private func withTimeout<T: Sendable>(_ body: @escaping @Sendable () async -> T) async throws -> T {
        try await withThrowingTaskGroup(of: T?.self) { group in
            group.addTask { await body() }
            group.addTask {
                try await Task.sleep(nanoseconds: 2_000_000_000)
                return nil
            }
            defer { group.cancelAll() }
            guard let result = try await group.next() ?? nil else {
                XCTFail("timed out")
                throw CancellationError()
            }
            return result
        }
    }
}
