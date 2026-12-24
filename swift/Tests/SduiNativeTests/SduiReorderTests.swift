#if canImport(SwiftUI)
import SduiNativeCore
@testable import SduiNative
import XCTest

/// 指で動かしている間の行のずれと、離すまでの状態（``SduiReorderMove``・``SduiReorderBox``。仕様 14.1 節の `reorder`）。
/// 置く番号・速さ・書く値の判定はコアの表（`lists/reorder.json`）。指とのつなぎは見本のアプリの `ReorderTests`。
@MainActor
final class SduiReorderTests: XCTestCase {
    private func entries(_ keys: [String]) -> [SduiListEntry] {
        keys.enumerated().map { SduiListEntry(index: $0.offset, item: ["id": .string($0.element)], key: "k:\($0.element)") }
    }

    /// 高さ 50・間隔 10 の行を 4 つ描いた箱。
    private func box(commit: @escaping (Int, Int) -> Bool = { _, _ in true }) throws -> SduiReorderBox {
        let box = SduiReorderBox()
        let reorder = SduiReorder(rule: SduiListReorder(bind: JsonPath(["state", "rows"])), ready: { true }, commit: commit)
        box.show(entries(["a", "b", "c", "d"]), reorder: reorder, spacing: 10)
        for entry in box.entries { box.measured[entry.id] = Double(entry.index) * 60 ... Double(entry.index) * 60 + 50 }
        return box
    }

    private let visible = 0.0 ... 240.0

    func testRowsBetweenMakeRoom() throws {
        let box = try box()
        XCTAssertNil(box.pickUp(at: 55), "行の間はつかめない")
        XCTAssertEqual(box.pickUp(at: 65)?.from, 1)
        box.drag(top: 94, visible: visible)
        XCTAssertEqual(box.move?.to, 1, "次の行の真ん中（145）に届いていない")
        box.drag(top: 95, visible: visible)
        XCTAssertEqual(box.move?.to, 2)
        let move = try XCTUnwrap(box.move(for: box.entries))
        XCTAssertEqual((0 ..< 4).map { move.shift(of: $0) }, [0, 0, -60, 0])
        XCTAssertEqual(move.destination(box.frames), 120)
        // 上へ戻して、先頭まで。
        box.drag(top: -30, visible: visible)
        XCTAssertEqual(box.move?.to, 0)
        XCTAssertEqual(try (0 ..< 4).map { try XCTUnwrap(box.move).shift(of: $0) }, [60, 0, 0, 0])
        XCTAssertEqual(box.move?.destination(box.frames), 0)
    }

    func testDroppingWritesOnceAndHidesTheMovedRowInTheNewOrder() throws {
        var written: [[Int]] = []
        let box = try box { from, to in written.append([from, to]); return true }
        _ = box.pickUp(at: 10)
        XCTAssertEqual(box.hidden(in: box.entries), 0)
        box.drag(top: 100, visible: visible)
        XCTAssertTrue(box.drop())
        XCTAssertEqual(written, [[0, 2]])
        // 書いた値が届いた描画では、ずらさずに、置いた所の行だけを隠す。
        let next = entries(["b", "c", "a", "d"])
        XCTAssertNil(box.move(for: next))
        XCTAssertEqual(box.hidden(in: next), 2)
        box.end()
        XCTAssertNil(box.hidden(in: next))
    }

    func testDroppingAtTheSamePlaceOrFailingWritesNothing() throws {
        var calls = 0
        let box = try box { _, _ in calls += 1; return false }
        _ = box.pickUp(at: 70)
        XCTAssertFalse(box.drop())
        XCTAssertEqual(calls, 0)
        box.end()
        _ = box.pickUp(at: 70)
        box.drag(top: 200, visible: visible)
        XCTAssertFalse(box.drop())
        XCTAssertEqual(calls, 1)
        XCTAssertEqual(box.move?.to, 1, "書けなければ元の並びに戻す")
    }

    func testAnArrivedOrderStopsTheShift() throws {
        let box = try box()
        _ = box.pickUp(at: 10)
        box.drag(top: 100, visible: visible)
        let next = entries(["z"])
        XCTAssertNil(box.move(for: next))
        XCTAssertNil(box.hidden(in: next))
    }

    /// 枠は項目に付く（番号に付けると、消えた行の古い枠や、並びが替わる前の枠で違う行をつかむ）。
    func testFramesFollowTheItems() throws {
        let box = try box()
        let reorder = try XCTUnwrap(box.reorder)
        box.show(entries(["c", "a", "z"]), reorder: reorder, spacing: 10)
        XCTAssertEqual(box.row(at: 130)?.index, 0)
        XCTAssertEqual(box.row(at: 10)?.index, 1)
        XCTAssertNil(box.row(at: 70), "もう無い項目の枠はつかめない")
        XCTAssertEqual(Set(box.frames.keys), [0, 1])
    }

    /// 自分の並べ替えで届いた並びだけを見分ける（前に項目が入ったときは、見ている項目の位置を保つ）。
    func testOnlyTheOwnOrderIsMarked() throws {
        let box = try box()
        let own = entries(["b", "a", "c", "d"]).map(\.id)
        XCTAssertFalse(box.arrived(own))
        XCTAssertTrue(box.commit(1, 0))
        XCTAssertTrue(box.arrived(own))
        XCTAssertFalse(box.arrived(own), "1 回だけ")
        XCTAssertTrue(box.commit(1, 0))
        XCTAssertFalse(box.arrived(entries(["z", "a", "b"]).map(\.id)))
        let failing = try self.box { _, _ in false }
        XCTAssertFalse(failing.commit(1, 0))
        XCTAssertFalse(failing.arrived(own))
    }
}
#endif
