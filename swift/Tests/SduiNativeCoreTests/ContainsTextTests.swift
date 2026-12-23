import Foundation
import XCTest
@testable import SduiNativeCore

/// `contains(文字列, 文字列)` が長い文字列でもすぐ戻ること（#444。始点ごとに比べ直すと長さの積の時間かかった）。
final class ContainsTextTests: XCTestCase {
    func testLongNearMissReturnsQuickly() throws {
        let haystack = String(repeating: "a", count: 300_000)
        let needle = String(repeating: "a", count: 150_000) + "b"
        let h = Array(haystack.unicodeScalars)
        let n = Array(needle.unicodeScalars)
        let done = DispatchSemaphore(value: 0)
        let box = ResultBox()
        // 時間切れを付ける（止まらない実装で、テストが待ち続けずに赤くなるように）。
        let thread = Thread {
            box.set(SduiBuiltinFunctions.containsScalars(h, n))
            done.signal()
        }
        thread.start()
        XCTAssertEqual(done.wait(timeout: .now() + 5), .success, "contains が 5 秒で戻らない")
        XCTAssertEqual(box.get(), false)
    }
}

/// 別のスレッドの結果を受け取る箱。
private final class ResultBox: @unchecked Sendable {
    private let lock = NSLock()
    private var value: Bool?

    func set(_ v: Bool) {
        lock.lock()
        value = v
        lock.unlock()
    }

    func get() -> Bool? {
        lock.lock()
        defer { lock.unlock() }
        return value
    }
}
