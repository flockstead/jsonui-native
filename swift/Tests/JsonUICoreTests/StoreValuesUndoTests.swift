import XCTest
@testable import JsonUICore

/// `JsonUIStore.values(at:)` の約束「今の値を最初に流し、その後は値が変わったときだけ流します」（#458）。
/// 購読者が次の値を受け取る前に値を変えて元に戻す（まとめていない 2 回の書き込み）と、購読者が持っている値と同じ値が
/// もう一度流れていた（Kotlin の `values` は流さない。Kotlin の `StoreValuesUndoTest` と同じ約束）。
final class StoreValuesUndoTests: XCTestCase {
    /// 変えて元に戻した値は、流れない（時間切れで待つのをやめると流れも終わるので、その後の変化は別のテストで見る）。
    @MainActor
    func testAChangeUndoneBeforeTheSubscriberRunsIsNotDelivered() async throws {
        let store = JsonUIStore(state: ["a": 1])
        let path = JsonPath(["state", "a"])
        let probe = StreamProbe(store.values(at: path))
        let first = await probe.next()
        XCTAssertEqual(first, 1)
        try store.set(2, at: path)
        try store.set(1, at: path)
        let undone = await probe.next(timeout: 0.5)
        XCTAssertNil(undone, "values(at:) delivered the value the subscriber already has")
    }

    /// 変えて元に戻した後の、本当の変化は流れる（捨てるのは、受け取った値と同じものだけ）。
    @MainActor
    func testAChangeAfterAnUndoneChangeIsDelivered() async throws {
        let store = JsonUIStore(state: ["a": 1])
        let path = JsonPath(["state", "a"])
        let probe = StreamProbe(store.values(at: path))
        let first = await probe.next()
        XCTAssertEqual(first, 1)
        try store.set(2, at: path)
        try store.set(1, at: path)
        try store.set(3, at: path)
        let changed = await probe.next()
        XCTAssertEqual(changed, 3)
    }

    /// 日本語・結合文字・絵文字の文字列でも同じ（比べ方は式の `==`）。
    @MainActor
    func testAnUndoneChangeOfATextIsNotDelivered() async throws {
        let text: JsonValue = "か\u{3099}❤️👨‍👩‍👧"
        let store = JsonUIStore(state: ["s": text])
        let path = JsonPath(["state", "s"])
        let probe = StreamProbe(store.values(at: path))
        let first = await probe.next()
        XCTAssertEqual(first, text)
        try store.set("が", at: path)
        try store.set(text, at: path)
        let undone = await probe.next(timeout: 0.5)
        XCTAssertNil(undone, "values(at:) delivered the value the subscriber already has")
    }
}
