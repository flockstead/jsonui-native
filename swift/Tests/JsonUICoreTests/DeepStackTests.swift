import Foundation
import XCTest
@testable import JsonUICore

/// 上限の内側の深い入れ子を、スタックの小さいスレッド（iOS・macOS のメイン以外の既定、512 KB）で読んでも落ちない（#449）。
///
/// XCTest のメインスレッドはスタックが大きい（8 MB）ので、ここでは 512 KB のスレッドを作って読む。落ちるとテストの
/// プロセスごと止まる（SIGSEGV）ので、直す前の実装では赤になる。
final class DeepStackTests: XCTestCase {
    /// `column` を 254 段入れ子にした画面（JSON の入れ子は 510 段で、上限 512 の内側）。
    func testDeepDocumentParsesOnSmallStack() throws {
        var inner = #"{"type":"text","text":"深い"}"#
        for _ in 0 ..< 254 {
            inner = #"{"type":"column","children":["# + inner + "]}"
        }
        let json = #"{"version":1,"body":"# + inner + "}"
        let parsed = onSmallStack { (try? JsonUIDocument.parse(json)) != nil }
        XCTAssertEqual(parsed, true)
    }

    /// 上限ちょうど（512 段）の配列の JSON は読め、513 段は誤りになる。
    func testDeepJSONParsesOnSmallStack() throws {
        let ok = String(repeating: "[", count: 512) + String(repeating: "]", count: 512)
        let over = String(repeating: "[", count: 513) + String(repeating: "]", count: 513)
        XCTAssertEqual(onSmallStack { (try? JsonValue.parse(ok)) != nil }, true)
        XCTAssertEqual(onSmallStack { (try? JsonValue.parse(over)) != nil }, false)
    }

    /// 括弧 255 段の式（`limits.json` で読めるとされる深さ）。
    func testDeepExpressionParsesOnSmallStack() throws {
        let source = String(repeating: "(", count: 255) + "1" + String(repeating: ")", count: 255)
        let value = onSmallStack { (try? JsonUIExpression(parsing: source))?.evaluate(in: JsonUIScope(values: [:])) }
        XCTAssertEqual(value, .number(1))
    }

    /// `a` の後に `?` を 999 個重ねたパターン（長さ 1000 は上限ちょうど）。
    func testLongPatternMatchesOnSmallStack() throws {
        let pattern = "a" + String(repeating: "?", count: 999)
        let scope = JsonUIScope(values: ["p": .string(pattern)])
        let value = onSmallStack { (try? JsonUIExpression(parsing: "matches('a', p)"))?.evaluate(in: scope) }
        XCTAssertEqual(value, .bool(true))
    }

    /// 浅い入力は、呼んだスレッドで読む（スレッドを作らない）。結果は深さによらず同じ。
    func testRunStaysOnThisThreadWhenShallow() throws {
        let caller = Thread.current
        let same = JsonUIDeepStack.run(deep: false) { Thread.current == caller }
        XCTAssertTrue(same)
        let other = JsonUIDeepStack.run(deep: true) { Thread.current == caller }
        XCTAssertFalse(other)
        XCTAssertThrowsError(try JsonUIDeepStack.runThrowing(deep: true) { () throws -> Int in throw JsonValueParseError(description: "x") })
    }

    /// 文字列の中の括弧は入れ子に数えない。
    func testJSONDepthIgnoresBracketsInStrings() {
        XCTAssertEqual(JsonUIDeepStack.jsonDepth(Array(#"{"a":"[[[\"{{"}"#.utf8)), 1)
        XCTAssertEqual(JsonUIDeepStack.jsonDepth(Array("[[1],[[2]]]".utf8)), 3)
        XCTAssertEqual(JsonUIDeepStack.jsonDepth([]), 0)
    }

    /// `body` を 512 KB のスタックのスレッドで走らせ、結果を返す（時間切れは 60 秒で `nil`）。
    private func onSmallStack<T: Sendable>(_ body: @escaping @Sendable () -> T) -> T? {
        let box = Box<T>()
        let done = DispatchSemaphore(value: 0)
        let thread = Thread {
            box.set(body())
            done.signal()
        }
        thread.stackSize = 512 * 1024
        thread.start()
        guard done.wait(timeout: .now() + 60) == .success else {
            XCTFail("512 KB のスレッドで 60 秒たっても終わらない")
            return nil
        }
        return box.get()
    }
}

/// 別のスレッドの結果を受け取る箱。
private final class Box<T>: @unchecked Sendable {
    private let lock = NSLock()
    private var value: T?

    func set(_ v: T) {
        lock.lock()
        value = v
        lock.unlock()
    }

    func get() -> T? {
        lock.lock()
        defer { lock.unlock() }
        return value
    }
}
