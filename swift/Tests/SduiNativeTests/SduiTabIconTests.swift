#if canImport(SwiftUI)
import CoreGraphics
import XCTest
@testable import SduiNative

/// 下のタブのアイコンの画像（仕様 18 節の `iconImage`）の取得。Kotlin の `SduiTabIconImageTest` と同じこと。
@MainActor
final class SduiTabIconTests: XCTestCase {
    /// 届いた報告（報告の関数は `@Sendable` で、テスト自身を捕まえられないので箱に入れる）。
    @MainActor
    private final class Issues {
        var values: [String] = []
    }

    private let issues = Issues()
    private var requested: [String] = []

    private func tabs() throws -> [SduiAppTab] {
        try SduiAppDocument.parse(#"""
        {"tabs":[{"id":"a","label":"A","icon":"house","route":"a","iconImage":{"url":"a","selectedUrl":"a-on"}},
                 {"id":"b","label":"B","route":"b","iconImage":{"url":"b"}}]}
        """#).resolve(in: SduiScope(values: [:]), report: { _ in })
    }

    private func picture() throws -> CGImage { try XCTUnwrap(SduiTabIconImage.placeholder) }

    /// `condition` になるまで待つ（2 秒で諦める）。
    private func wait(_ condition: () -> Bool) async throws {
        for _ in 0..<200 where !condition() { try await Task.sleep(nanoseconds: 10_000_000) }
        XCTAssertTrue(condition(), "timed out")
    }

    func testLoadsEachImageOnceAndPicksTheSelectedOne() async throws {
        let model = SduiTabIconModel()
        let tabs = try tabs()
        let picture = try picture()
        let loader: SduiTabIconLoader = { url in
            self.requested.append(url)
            return picture
        }
        XCTAssertNil(model.image(for: tabs[0], selected: true))
        model.load(tabs, selected: 0, loader: loader, report: { _ in XCTFail("no report") })
        // 取っている途中にもう一度呼んでも、同じ画像は取らない。
        model.load(tabs, selected: 0, loader: loader, report: { _ in XCTFail("no report") })
        try await wait { model.images.count == 3 }
        model.load(tabs, selected: 0, loader: loader, report: { _ in XCTFail("no report") })
        XCTAssertEqual(requested.sorted(), ["a", "a-on", "b"])
        XCTAssertNotNil(model.image(for: tabs[0], selected: true))
        XCTAssertNotNil(model.image(for: tabs[1], selected: false))
    }

    func testAFailureIsReportedOnceAndRetried() async throws {
        let model = SduiTabIconModel()
        let tabs = try tabs()
        let picture = try picture()
        var broken = true
        let loader: SduiTabIconLoader = { url in
            self.requested.append(url)
            if !broken { return picture }
            if url == "b" { return nil }
            throw CocoaError(.fileNoSuchFile)
        }
        let issues = issues
        let report: SduiIssueReporter = { issue in
            MainActor.assumeIsolated { issues.values.append("\(issue.code.rawValue)@\(issue.location)") }
        }
        model.load(tabs, selected: 0, loader: loader, report: report)
        try await wait { issues.values.count == 3 }
        XCTAssertEqual(issues.values.sorted(), ["invalidApp@tabs.0.iconImage", "invalidApp@tabs.0.iconImage", "invalidApp@tabs.1.iconImage"])
        XCTAssertNil(model.image(for: tabs[0], selected: true))
        broken = false
        model.load(tabs, selected: 0, loader: loader, report: report)
        try await wait { model.images.count == 3 }
        XCTAssertEqual(requested.count, 6)
        XCTAssertEqual(issues.values.count, 3)
    }

    /// 取っている間にタブが変わり、その後で失敗したら、次の切り替えを待たずに取り直す（Android と同じ）。
    func testAFailureAfterTheTabChangedIsRetriedAtOnce() async throws {
        let model = SduiTabIconModel()
        let tabs = [try tabs()[1]]
        let picture = try picture()
        var waiting: CheckedContinuation<CGImage?, Never>?
        let loader: SduiTabIconLoader = { url in
            self.requested.append(url)
            if self.requested.count > 1 { return picture }
            return await withCheckedContinuation { waiting = $0 }
        }
        model.load(tabs, selected: 0, loader: loader, report: nil)
        try await wait { waiting != nil }
        model.load(tabs, selected: 1, loader: loader, report: nil)
        XCTAssertEqual(requested, ["b"])
        waiting?.resume(returning: nil)
        try await wait { model.images.count == 1 }
        XCTAssertEqual(requested, ["b", "b"])
    }

    func testWithoutALoaderItIsReportedOnce() throws {
        let model = SduiTabIconModel()
        let tabs = try tabs()
        let issues = issues
        let report: SduiIssueReporter = { issue in
            MainActor.assumeIsolated { issues.values.append(issue.location) }
        }
        model.load(tabs, selected: 0, loader: nil, report: report)
        model.load(tabs, selected: 0, loader: nil, report: report)
        XCTAssertEqual(issues.values, ["tabs.0.iconImage", "tabs.0.iconImage", "tabs.1.iconImage"])
    }
}
#endif
