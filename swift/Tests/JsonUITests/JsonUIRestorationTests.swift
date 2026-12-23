#if canImport(SwiftUI)
import Foundation
import SwiftUI
import XCTest
@testable import JsonUI

/// `restorationID` で保存した state を戻す（仕様 2.1 節、#78）。SceneStorage はテストで作り直せないので、判定と戻す処理を見る。
@MainActor
final class JsonUIRestorationTests: XCTestCase {
    private typealias Host = JsonUIRestorationHost<EmptyView>

    /// 別のプロセスで保存したものだけを戻す。印の無いもの・空のものは戻さない。JSON の中の改行は、最初の改行より後ろに残す。
    func testRestorableOnlyFromAnotherProcess() {
        XCTAssertNil(Host.restorable("", token: "B"))
        XCTAssertNil(Host.restorable("{\"initial\":{}}", token: "B"))
        XCTAssertNil(Host.restorable("B\n{}", token: "B"))
        XCTAssertNil(Host.restorable("B\n", token: "B"))
        XCTAssertEqual(Host.restorable("A\n{}", token: "B"), "{}")
        XCTAssertEqual(Host.restorable("A\n", token: "B"), "")
        XCTAssertEqual(Host.restorable("A\n{\"s\":\"x\ny\"}", token: "B"), "{\"s\":\"x\ny\"}")
        // 印の一部が同じでも別のプロセス。
        XCTAssertEqual(Host.restorable("AB\n{}", token: "A"), "{}")
    }

    /// 戻すのは画面ごとに 1 回だけ。読めない値は報告して初めの値のまま。文書が変わっていれば報告せずに初めの値。
    func testRestoreOnce() throws {
        let document = try JsonUIDocument.parse(#"{"state":{"n":0},"body":{"type":"text"}}"#)
        let state = JsonPath(["state", "n"])

        let model = JsonUIScreenModel(document: document, env: .object([:]))
        XCTAssertFalse(model.restoreChecked)
        model.restore(from: #"{"initial":{"n":0},"state":{"n":2}}"#, report: nil)
        XCTAssertTrue(model.restoreChecked)
        XCTAssertEqual(model.store.value(at: state), .number(2))
        model.restore(from: #"{"initial":{"n":0},"state":{"n":5}}"#, report: nil)
        XCTAssertEqual(model.store.value(at: state), .number(2))

        let issues = RestoreIssues()
        let broken = JsonUIScreenModel(document: document, env: .object([:]))
        broken.restore(from: "{", report: { issues.append($0) })
        XCTAssertEqual(broken.store.value(at: state), .number(0))
        XCTAssertEqual(issues.keys, ["invalidState@state"])

        let changed = JsonUIScreenModel(document: document, env: .object([:]))
        changed.restore(from: #"{"initial":{"n":1},"state":{"n":2}}"#, report: { issues.append($0) })
        XCTAssertEqual(changed.store.value(at: state), .number(0))
        XCTAssertEqual(issues.keys, ["invalidState@state"])

        let nothing = JsonUIScreenModel(document: document, env: .object([:]))
        nothing.restore(from: nil, report: nil)
        XCTAssertTrue(nothing.restoreChecked)
        XCTAssertEqual(nothing.store.value(at: state), .number(0))
    }
}

private final class RestoreIssues: @unchecked Sendable {
    // 不変条件: `issues` は `lock` を持っている間だけ読み書きする。
    private let lock = NSLock()
    private var issues: [JsonUIIssue] = []

    func append(_ issue: JsonUIIssue) {
        lock.lock()
        issues.append(issue)
        lock.unlock()
    }

    var keys: [String] {
        lock.lock()
        defer { lock.unlock() }
        return issues.map(\.key)
    }
}
#endif
