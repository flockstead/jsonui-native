#if canImport(SwiftUI)
@testable import JsonUI
import XCTest

/// 前に項目が入っても見ている項目の位置を保つ判定（``JsonUIKeepPosition``。仕様 14.1 節）。
final class JsonUIKeepPositionTests: XCTestCase {
    private typealias Row = JsonUIKeepPosition.Row
    private typealias Frame = JsonUIKeepPosition.Frame

    private func id(_ key: String) -> JsonUIKeepPosition.ID { Array(key.unicodeScalars) }

    /// 「か + U+3099」（NFD）・異体字セレクタ付きの絵文字のキーも、スカラーの並びで見分ける。
    private let keys = ["a", "か\u{3099}", "❤️", "d", "e"]

    private func measured(_ ids: [String], frame: Frame = Frame(height: 600)) -> JsonUIKeepPosition {
        var keeper = JsonUIKeepPosition()
        keeper.frame = frame
        _ = keeper.entries(ids.map(id))
        return keeper
    }

    func testPrependedRowsRestoreTheTopVisibleRow() {
        var keeper = measured(keys)
        keeper.row(id("か\u{3099}"), Row(minY: -20, height: 50)) // 上へ少しはみ出した、見えている先頭。
        keeper.row(id("❤️"), Row(minY: 30, height: 50))
        keeper.row(id("a"), Row(minY: -70, height: 50)) // 枠の外（下端がちょうど上端）。
        let restore = keeper.entries((["x", "y"] + keys).map(id))
        XCTAssertEqual(restore?.id, id("か\u{3099}"))
        XCTAssertEqual(restore?.anchorY ?? .nan, -20.0 / 550.0, accuracy: 1e-9)
    }

    /// `scrollTo` が測った枠と違う長さで合わせたとき（下の余白を数えないなど）、置かれた位置から長さを求めて合わせ直す。
    func testCorrectedAnchorUsesTheSpanScrollToUsed() throws {
        let frame = Frame(height: 792, top: 0, bottom: 34)
        let restore = JsonUIKeepPosition.Restore(id: id("a"), anchorY: 40.0 / 698.0, minY: 40)
        // scrollTo が下の余白を数えずに 732 の長さで合わせ、42 に置いた。
        let again = try XCTUnwrap(JsonUIKeepPosition.corrected(restore, placed: 40.0 / 698.0 * 732.0, frame: frame))
        XCTAssertEqual(again * 732.0, 40, accuracy: 1e-9)
        // 合っていれば・上端に合わせていれば合わせ直さない。
        XCTAssertNil(JsonUIKeepPosition.corrected(restore, placed: 40.3, frame: frame))
        XCTAssertNil(JsonUIKeepPosition.corrected(JsonUIKeepPosition.Restore(id: id("a"), anchorY: 0, minY: 0), placed: 5, frame: frame))
    }

    /// 払っている最中に動いた位置は、枠の長さの違いとみなさない（みなすと、-2 に動いた項目を -200 へ跳ばす）。
    func testMovementWhileScrollingIsNotCorrected() {
        let frame = Frame(height: 792, top: 0, bottom: 34)
        let header = JsonUIKeepPosition.Restore(id: id("a"), anchorY: 40.0 / 698.0, minY: 40)
        // 下の余白を数えなかったずれ（34）まで。1pt の余裕を超えたら直さない。
        XCTAssertTrue(JsonUIKeepPosition.explainsShift(header, placed: 40.0 / 698.0 * 732.0, height: 60, frame: frame))
        XCTAssertTrue(JsonUIKeepPosition.explainsShift(header, placed: 40.0 / 698.0 * 732.9, height: 60, frame: frame))
        XCTAssertFalse(JsonUIKeepPosition.explainsShift(header, placed: 40.0 / 698.0 * 733.1, height: 60, frame: frame))
        let scrolled = JsonUIKeepPosition.Restore(id: id("a"), anchorY: -20.0 / 698.0, minY: -20)
        for placed in [-10.0, -2, 2, -40, .nan] {
            XCTAssertFalse(JsonUIKeepPosition.explainsShift(scrolled, placed: placed, height: 60, frame: frame), "\(placed)")
        }
        XCTAssertFalse(JsonUIKeepPosition.explainsShift(.init(id: id("a"), anchorY: 0, minY: 0), placed: 0, height: 60, frame: frame))
    }

    /// グリッドで同じ行に並ぶ項目（上端の差が 0.5pt 以内）は、枠を書き留めた順によらず、前の描画の並びのいちばん前を保つ
    /// （Compose の Lazy の並びが覚える、見えている先頭の要素と同じ。#807）。
    func testSameRowItemsKeepTheFirstInTheList() {
        for order in [["❤️", "か\u{3099}", "a"], ["a", "か\u{3099}", "❤️"], ["か\u{3099}", "❤️", "a"]] {
            var keeper = measured(keys)
            for (i, key) in order.enumerated() { keeper.row(id(key), Row(minY: -10 + Double(i) * 0.2, height: 50)) }
            keeper.row(id("d"), Row(minY: 40, height: 50))
            XCTAssertEqual(keeper.entries((["x", "y"] + keys).map(id))?.id, id("a"), "\(order)")
        }
        // 0.5pt を超えて上にあれば、並びの後ろの項目でも選ぶ。
        var keeper = measured(keys)
        keeper.row(id("a"), Row(minY: -10, height: 50))
        keeper.row(id("か\u{3099}"), Row(minY: -10.6, height: 50))
        XCTAssertEqual(keeper.entries((["x"] + keys).map(id))?.id, id("か\u{3099}"))
    }

    func testAppendedRowsKeepTheOffsetAsIs() {
        var keeper = measured(keys)
        keeper.row(id("d"), Row(minY: 10, height: 50))
        XCTAssertNil(keeper.entries((keys + ["f"]).map(id)))
    }

    func testRemovedTopRowDoesNotRestore() {
        var keeper = measured(keys)
        keeper.row(id("a"), Row(minY: 0, height: 50))
        XCTAssertNil(keeper.entries(["b", "c"].map(id)))
    }

    func testRemovedRowsBeforeAlsoRestore() {
        var keeper = measured(keys)
        keeper.row(id("d"), Row(minY: 5, height: 40))
        XCTAssertEqual(keeper.entries(["d", "e"].map(id))?.id, id("d"))
    }

    func testNothingMeasuredOrEmpty() {
        var keeper = measured(keys)
        XCTAssertNil(keeper.entries((["x"] + keys).map(id)))
        var empty = measured([])
        empty.row(id("a"), Row(minY: 0, height: 50))
        XCTAssertNil(empty.entries(["a"].map(id)))
        XCTAssertNil(empty.entries([]))
    }

    func testForgottenRowIsNotTheTop() {
        var keeper = measured(keys)
        keeper.row(id("a"), Row(minY: 0, height: 50))
        keeper.row(id("d"), Row(minY: 60, height: 50))
        keeper.row(id("a"), nil)
        XCTAssertEqual(keeper.entries((["x"] + keys).map(id))?.id, id("d"))
    }

    /// 次の判定は、前の描画の並びと比べる（同じ並びが続いたら戻さない）。
    func testComparesWithThePreviousEntriesOnly() {
        var keeper = measured(keys)
        keeper.row(id("d"), Row(minY: 0, height: 50))
        XCTAssertNotNil(keeper.entries((["x"] + keys).map(id)))
        XCTAssertNil(keeper.entries((["x"] + keys).map(id)))
    }

    /// 足したばかりの項目をもう測っていても、前の描画の並びにある項目から選ぶ。
    func testPrependedRowAlreadyMeasuredIsNotChosen() {
        var keeper = measured(keys)
        keeper.row(id("x"), Row(minY: -10, height: 50))
        keeper.row(id("a"), Row(minY: 40, height: 50))
        keeper.row(id("zero"), Row(minY: -30, height: 0)) // 高さ 0 の項目は選ばない。
        let restore = keeper.entries((["x"] + keys).map(id))
        XCTAssertEqual(restore?.id, id("a"))
    }

    /// 前に足したばかりの項目は、並びを受け取る前でも後でも、伝えるのを止める。初めの並びの前は止めない。
    func testHoldsOnlyRowsMissingFromTheSettledEntries() {
        var keeper = JsonUIKeepPosition()
        XCTAssertFalse(keeper.holds(id("a")))
        _ = keeper.entries(keys.map(id))
        XCTAssertFalse(keeper.holds(id("❤️")))
        XCTAssertTrue(keeper.holds(id("x"))) // 足した項目の onAppear が、並びの onChange より先に来た。
        XCTAssertTrue(keeper.holds(id("か"))) // NFD のキーとは別の項目。
        _ = keeper.entries((["x"] + keys).map(id))
        XCTAssertFalse(keeper.holds(id("x")))
        _ = keeper.entries([])
        XCTAssertFalse(keeper.holds(id("y")))
    }

    /// 並べ直す前（``JsonUIKeepPosition/willDraw(_:)``）に書き留めた位置を、並びの onChange の頃にずれて測り直した枠より優先する。
    /// 同じ並びで何度呼んでも初めの書き留めを保ち、違う並びの書き留めは使わない。
    func testNotedTopBeforeRedrawWinsOverShiftedRows() {
        var keeper = measured(keys)
        keeper.row(id("d"), Row(minY: 10, height: 50))
        let next = (["x", "y"] + keys).map(id)
        keeper.willDraw(next)
        keeper.row(id("d"), Row(minY: 110, height: 50)) // 前に足した 2 個のぶん下へずれた。
        keeper.willDraw(next) // 2 回目は書き留め直さない。
        let restore = keeper.entries(next)
        XCTAssertEqual(restore?.id, id("d"))
        XCTAssertEqual(restore?.anchorY ?? .nan, 10.0 / 550.0, accuracy: 1e-9)

        // 書き留めた並びと違う並びが来たら、いまの枠から選ぶ。
        var other = measured(keys)
        other.row(id("d"), Row(minY: 10, height: 50))
        other.willDraw((["x"] + keys).map(id))
        other.row(id("d"), Row(minY: 60, height: 50))
        let restored = other.entries((["z"] + keys).map(id))
        XCTAssertEqual(restored?.anchorY ?? .nan, 60.0 / 550.0, accuracy: 1e-9)

        // 並びが変わらないなら書き留めない。
        var same = measured(keys)
        same.row(id("d"), Row(minY: 10, height: 50))
        same.willDraw(keys.map(id))
        XCTAssertNil(same.entries(keys.map(id)))
    }

    /// Lean の模型（`formal/layout` の `KeepPosition.lean`）が期待値を決めた表（`schema/samples/layout/keep-position.json`）。
    /// 場面ごとに、並びを受け取り・枠を測り・書き留め・測り直してから次の並びを受け取り、戻す先と伝えない項目を比べる。
    func testModelTable() throws {
        let url = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("schema/samples/layout/keep-position.json")
        let table = try JsonValue.parse(Data(contentsOf: url))
        let cases = try XCTUnwrap(table["cases"]?.arrayValue)
        XCTAssertGreaterThanOrEqual(cases.count, 500)
        func ids(_ value: JsonValue?) -> [JsonUIKeepPosition.ID] { (value?.arrayValue ?? []).compactMap { $0.stringValue.map(id) } }
        func frame(_ value: JsonValue?) -> Frame {
            let v = (value?.arrayValue ?? []).compactMap(\.numberValue)
            XCTAssertEqual(v.count, 3, "frame の形")
            return Frame(height: v.count > 0 ? v[0] : 0, top: v.count > 1 ? v[1] : 0, bottom: v.count > 2 ? v[2] : 0)
        }
        func measure(_ keeper: inout JsonUIKeepPosition, _ value: JsonValue?) {
            for r in value?.arrayValue ?? [] {
                let v = r.arrayValue ?? []
                guard let key = v.first?.stringValue else {
                    XCTFail("行のキーが文字列でない: \(r)")
                    continue
                }
                if v.count == 3, let minY = v[1].numberValue, let height = v[2].numberValue {
                    keeper.row(id(key), Row(minY: minY, height: height))
                } else if v.count == 2, v[1] == .null {
                    keeper.row(id(key), nil)
                } else {
                    XCTFail("行の形が違う: \(r)")
                }
            }
        }
        for (i, c) in cases.enumerated() {
            var keeper = JsonUIKeepPosition()
            keeper.frame = frame(c["frame"])
            _ = keeper.entries(ids(c["entries"]))
            measure(&keeper, c["rows"])
            let next = ids(c["next"])
            if c["willDraw"] == .bool(true) { keeper.willDraw(next) }
            measure(&keeper, c["after"])
            let restore = keeper.entries(next)
            let expect = c["expect"]?["restore"]
            if let expect, expect != .null {
                XCTAssertEqual(restore?.id, expect["id"]?.stringValue.map(id), "case \(i): id")
                XCTAssertEqual(restore?.anchorY ?? .nan, expect["anchorY"]?.numberValue ?? .nan, accuracy: 1e-9, "case \(i): anchorY")
                XCTAssertEqual(restore?.minY, expect["minY"]?.numberValue, "case \(i): minY")
            } else {
                XCTAssertNil(restore, "case \(i)")
            }
            var probe: [JsonUIKeepPosition.ID] = []
            for key in ids(c["entries"]) + next + [id("a100")] where !probe.contains(key) { probe.append(key) }
            XCTAssertEqual(probe.filter { keeper.holds($0) }, ids(c["expect"]?["holds"]), "case \(i): holds")
        }
        let corrected = try XCTUnwrap(table["corrected"]?.arrayValue)
        XCTAssertFalse(corrected.isEmpty)
        for (i, c) in corrected.enumerated() {
            let restore = JsonUIKeepPosition.Restore(
                id: id("a"), anchorY: c["restore"]?["anchorY"]?.numberValue ?? .nan, minY: c["restore"]?["minY"]?.numberValue ?? .nan
            )
            let got = JsonUIKeepPosition.corrected(restore, placed: c["placed"]?.numberValue ?? .nan, frame: frame(c["frame"]))
            if let expect = c["expect"]?.numberValue {
                XCTAssertEqual(got ?? .nan, expect, accuracy: 1e-9, "corrected \(i)")
            } else {
                XCTAssertNil(got, "corrected \(i)")
            }
        }
    }

    func testAnchorAccountsForInsetsAndDegenerateHeights() {
        let frame = Frame(height: 700, top: 50, bottom: 50)
        // 余白の内側の上端に置くなら 0、内側の下端に下端を合わせるなら 1。
        XCTAssertEqual(JsonUIKeepPosition.anchorY(minY: 50, height: 100, frame: frame), 0, accuracy: 1e-9)
        XCTAssertEqual(JsonUIKeepPosition.anchorY(minY: 550, height: 100, frame: frame), 1, accuracy: 1e-9)
        // 内側と同じ高さ（cap）・その前後。
        XCTAssertEqual(JsonUIKeepPosition.anchorY(minY: 10, height: 600, frame: frame), 0)
        XCTAssertEqual(JsonUIKeepPosition.anchorY(minY: 10, height: 599, frame: frame), -40, accuracy: 1e-9)
        XCTAssertEqual(JsonUIKeepPosition.anchorY(minY: 10, height: 601, frame: frame), 40, accuracy: 1e-9)
        XCTAssertEqual(JsonUIKeepPosition.anchorY(minY: .nan, height: 10, frame: frame), 0)
        // 枠をまだ測っていない。
        XCTAssertEqual(JsonUIKeepPosition.anchorY(minY: 10, height: 50, frame: Frame(height: 0)), 0)
    }
}
#endif
